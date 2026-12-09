// Tests for the upload queue, using a fake server. Run with: npm test
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addTopic, deleteNote, PocketDB, saveRecording } from "./db";
import { backoffMs, singleFlight, syncOnce, type Remote, type RemoteNote, type RemoteTopic } from "./sync";

// A pretend server that keeps everything in memory. `failUploads` makes audio uploads fail.
class FakeServer implements Remote {
  files = new Map<string, number>(); notes = new Map<string, RemoteNote>(); topics = new Map<string, RemoteTopic>();
  failUploads: false | "network" | "refused" = false; failNoteSave = false; uploadCalls = 0;
  async uploadAudio(path: string, blob: Blob) {
    this.uploadCalls++;
    if (this.failUploads === "network") throw new TypeError("Load failed");
    if (this.failUploads === "refused") throw new Error("new row violates row-level security policy");
    this.files.set(path, blob.size);
  }
  async upsertNotes(rows: RemoteNote[]) { if (this.failNoteSave) throw new Error("server error"); rows.forEach(r => this.notes.set(r.id, r)) }
  async upsertTopics(rows: RemoteTopic[]) { rows.forEach(r => this.topics.set(r.id, r)) }
  async deleteNotes(items: { id: string; path?: string }[]) { items.forEach(i => { this.notes.delete(i.id); if (i.path) this.files.delete(i.path) }) }
  async listNotes() { return [...this.notes.values()] }
  async listTopics() { return [...this.topics.values()] }
}

let d: PocketDB, server: FakeServer, n = 0;
beforeEach(() => { d = new PocketDB("sync-" + n++); server = new FakeServer() });
afterEach(async () => { await d.delete() });
const record = (t = 1000, topicId: string | null = null) => saveRecording(d, { blob: new Blob(["voice"], { type: "audio/mp4" }), mime: "audio/mp4", startedAt: t, durationMs: 2000, topicId });

describe("uploading", () => {
  it("uploads audio and details, marks the note uploaded, and keeps the audio on the phone", async () => {
    const note = await record();
    const r = await syncOnce(d, server, "user1");
    expect(r).toMatchObject({ uploaded: 1, failed: 0 });
    expect(server.files.get(`user1/${note.id}.m4a`)).toBe(5);
    expect(server.notes.get(note.id)).toMatchObject({ audio_path: `user1/${note.id}.m4a`, duration_ms: 2000 });
    expect(await d.notes.get(note.id)).toMatchObject({ status: "uploaded", remotePath: `user1/${note.id}.m4a` });
    expect(await d.audio.get(note.id)).toBeTruthy(); // never deleted
  });

  it("only marks uploaded when the server has BOTH audio and details", async () => {
    const note = await record();
    server.failNoteSave = true;
    await syncOnce(d, server, "u");
    expect((await d.notes.get(note.id))!.status).toBe("local");
  });

  it("a failed upload stays queued with a reason and a retry time; nothing is lost", async () => {
    const note = await record();
    server.failUploads = "refused";
    const r = await syncOnce(d, server, "u", { now: 0 });
    expect(r).toMatchObject({ uploaded: 0, failed: 1 });
    expect(await d.notes.get(note.id)).toMatchObject({ status: "local", attempts: 1, nextTryAt: 30_000, syncError: expect.stringMatching(/security/) });
    expect(await d.audio.get(note.id)).toBeTruthy();
  });

  it("waits before retrying, unless you tap Sync now", async () => {
    await record(); server.failUploads = "refused";
    await syncOnce(d, server, "u", { now: 0 });
    server.failUploads = false;
    expect(await syncOnce(d, server, "u", { now: 10_000 })).toMatchObject({ uploaded: 0, skipped: 1 }); // too soon
    expect(await syncOnce(d, server, "u", { now: 10_000, force: true })).toMatchObject({ uploaded: 1 }); // Sync now
  });

  it("retries after the wait and clears the error", async () => {
    const note = await record(); server.failUploads = "refused";
    await syncOnce(d, server, "u", { now: 0 });
    server.failUploads = false;
    await syncOnce(d, server, "u", { now: 31_000 });
    const after = await d.notes.get(note.id);
    expect(after).toMatchObject({ status: "uploaded" });
    expect(after!.syncError).toBeUndefined();
    expect(after!.attempts).toBeUndefined();
  });

  it("stops trying the rest of the queue when there's no signal", async () => {
    await record(1); await record(2); await record(3);
    server.failUploads = "network";
    const r = await syncOnce(d, server, "u", { now: 0 });
    expect(server.uploadCalls).toBe(1);
    expect(r.failed).toBe(1);
    expect(await d.notes.where("status").equals("local").count()).toBe(3);
  });

  it("is safe to repeat: re-uploading after a crash doesn't duplicate anything", async () => {
    const note = await record();
    await syncOnce(d, server, "u");
    await d.notes.update(note.id, { status: "local" }); // as if the phone died before marking it
    await syncOnce(d, server, "u");
    expect(server.notes.size).toBe(1);
    expect(server.files.size).toBe(1);
  });

  it("waits longer after each failure, up to an hour", () => {
    expect([1, 2, 3, 4].map(backoffMs)).toEqual([30_000, 60_000, 120_000, 240_000]);
    expect(backoffMs(50)).toBe(3_600_000);
  });

  it("uploads topics too", async () => {
    const t = await addTopic(d, "Music"); await record(1, t.id);
    await syncOnce(d, server, "u");
    expect(server.topics.get(t.id)?.name).toBe("Music");
    expect([...server.notes.values()][0].topic_id).toBe(t.id);
  });
});

describe("bringing notes down", () => {
  it("adds notes the server has and this phone doesn't, without downloading audio yet", async () => {
    server.notes.set("r1", { id: "r1", created_at: "2026-12-01T10:00:00.000Z", duration_ms: 5000, mime: "audio/mp4", size: 9, topic_id: null, audio_path: "u/r1.m4a", recovered: false, transcript: null, title: null });
    server.topics.set("t9", { id: "t9", name: "Travel", created_at: "2026-12-01T10:00:00.000Z" });
    const r = await syncOnce(d, server, "u");
    expect(r.pulled).toBe(1);
    expect(await d.notes.get("r1")).toMatchObject({ status: "uploaded", noLocalAudio: true, createdAt: Date.parse("2026-12-01T10:00:00.000Z") });
    expect((await d.topics.get("t9"))?.name).toBe("Travel");
    expect(await syncOnce(d, server, "u")).toMatchObject({ pulled: 0 }); // not twice
  });
});

describe("deleting", () => {
  it("a note deleted after upload is deleted on the server too, and doesn't come back", async () => {
    const note = await record();
    await syncOnce(d, server, "u");
    await deleteNote(d, note.id);
    const r = await syncOnce(d, server, "u");
    expect(r.deleted).toBe(1);
    expect(server.notes.has(note.id)).toBe(false);
    expect(server.files.size).toBe(0);
    expect(await d.notes.get(note.id)).toBeUndefined();
  });

  it("a note deleted before upload never reaches the server", async () => {
    const note = await record();
    await deleteNote(d, note.id);
    await syncOnce(d, server, "u");
    expect(server.notes.size).toBe(0);
    expect(await d.deletions.count()).toBe(0);
  });
});

describe("one sync at a time", () => {
  it("asking again while a sync runs joins it instead of starting another", async () => {
    let runs = 0;
    const run = singleFlight(async () => { runs++; await new Promise(r => setTimeout(r, 20)); return runs });
    const [a, b] = await Promise.all([run(), run()]);
    expect([a, b, runs]).toEqual([1, 1, 1]);
    expect(await run()).toBe(2); // a new one can start after
  });
});
