// Tests for the upload queue, using a fake server. Run with: npm test
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addTopic, decide, deleteNote, editNote, isDue, PocketDB, saveRecording } from "./db";
import { playableAudio } from "./audio";
import { backoffMs, MAX_TRANSCRIBE_PER_SYNC, RemoteError, singleFlight, syncOnce, type Remote, type RemoteNote, type RemoteTopic } from "./sync";

// A pretend server that keeps everything in memory. `failUploads` makes audio uploads fail.
class FakeServer implements Remote {
  files = new Map<string, number>(); notes = new Map<string, RemoteNote>(); topics = new Map<string, RemoteTopic>();
  failUploads: false | "network" | "refused" = false; failNoteSave = false; uploadCalls = 0;
  // transcription: what the server function does. `tFail` makes it fail in one of the ways the real one can.
  tFail: false | "network" | "limit" | "too-long" | "broken" = false; tCalls = 0; tOpts: unknown[] = [];
  oldSchema = false; // pretend the server's tables are from before step 5
  async uploadAudio(path: string, blob: Blob) {
    this.uploadCalls++;
    if (this.failUploads === "network") throw new TypeError("Load failed");
    if (this.failUploads === "refused") throw new Error("new row violates row-level security policy");
    this.files.set(path, blob.size);
  }
  async upsertNotes(rows: RemoteNote[]) {
    if (this.failNoteSave) throw new Error("server error");
    if (this.oldSchema) { rows.forEach(r => { const { decision, decided_at, park_until, next_step, done_at, reply_to, ...base } = r; void [decision, decided_at, park_until, next_step, done_at, reply_to]; this.notes.set(r.id, base) }); return { partial: true as const } }
    rows.forEach(r => this.notes.set(r.id, r));
  }
  async upsertTopics(rows: RemoteTopic[]) { rows.forEach(r => this.topics.set(r.id, r)) }
  async deleteNotes(items: { id: string; path?: string }[]) { items.forEach(i => { this.notes.delete(i.id); if (i.path) this.files.delete(i.path) }) }
  async listNotes() { return [...this.notes.values()] }
  async listTopics() { return [...this.topics.values()] }
  async transcribe(id: string, opts?: { title?: boolean }) {
    this.tCalls++; this.tOpts.push(opts);
    if (this.tFail === "network") throw new RemoteError("Couldn't reach the server", 0);
    if (this.tFail === "limit") throw new RemoteError("Today's limit of 30 transcriptions is used up.", 429, 86_400_000);
    if (this.tFail === "too-long") throw new RemoteError("Too long to write out", 413, undefined, true);
    if (this.tFail === "broken") throw new RemoteError("Transcription failed: OpenAI 500", 502);
    const n = this.notes.get(id)!;
    n.transcript = "I should build a pocket for ideas"; n.title = "Idea pocket";
    return { transcript: n.transcript, title: n.title };
  }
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
    // "transcribed" because the same sync then has the server write it out (see below)
    expect(await d.notes.get(note.id)).toMatchObject({ status: "transcribed", remotePath: `user1/${note.id}.m4a` });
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
    expect(after!.status).not.toBe("local");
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
    server.tFail = "broken"; // keep this test about pulling, not writing out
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

describe("writing it out (transcription)", () => {
  it("after uploading, the server writes the note out and the phone keeps the transcript and title", async () => {
    const note = await record();
    const r = await syncOnce(d, server, "u");
    expect(r).toMatchObject({ uploaded: 1, transcribed: 1 });
    expect(await d.notes.get(note.id)).toMatchObject({ status: "transcribed", transcript: "I should build a pocket for ideas", title: "Idea pocket" });
    await syncOnce(d, server, "u");
    expect(server.tCalls).toBe(1); // never asks twice
  });

  it("a failure waits and retries, and the note stays backed up meanwhile", async () => {
    const note = await record(); server.tFail = "broken";
    await syncOnce(d, server, "u", { now: 0 });
    expect(await d.notes.get(note.id)).toMatchObject({ status: "uploaded", tAttempts: 1, tNextTryAt: 30_000, tError: expect.stringMatching(/OpenAI 500/) });
    server.tFail = false;
    expect(await syncOnce(d, server, "u", { now: 10_000 })).toMatchObject({ transcribed: 0 }); // too soon
    expect(await syncOnce(d, server, "u", { now: 31_000 })).toMatchObject({ transcribed: 1 });
    expect((await d.notes.get(note.id))!.tError).toBeUndefined();
  });

  it("hitting the daily limit holds every waiting note until it resets, after one try", async () => {
    await record(1); await record(2); await record(3); server.tFail = "limit";
    const r = await syncOnce(d, server, "u", { now: 0 });
    expect(server.tCalls).toBe(1);
    expect(r.limitUntil).toBe(86_400_000);
    expect((await d.notes.toArray()).every(n => n.status === "uploaded" && n.tNextTryAt === 86_400_000)).toBe(true);
    await syncOnce(d, server, "u", { now: 1000 });
    expect(server.tCalls).toBe(1); // didn't keep knocking
  });

  it("a note the server can never write out (too long) isn't retried by itself", async () => {
    const note = await record(); server.tFail = "too-long";
    await syncOnce(d, server, "u", { now: 0 });
    server.tFail = false;
    await syncOnce(d, server, "u", { now: 7 * 86400e3 });
    expect((await d.notes.get(note.id))!.status).toBe("uploaded");
    await syncOnce(d, server, "u", { now: 7 * 86400e3, force: true }); // Sync now still tries
    expect((await d.notes.get(note.id))!.status).toBe("transcribed");
  });

  it("no signal stops the transcription queue too", async () => {
    await record(1); await record(2);
    await syncOnce(d, server, "u"); // uploads + transcribes both
    await d.notes.toCollection().modify({ status: "uploaded", transcript: undefined, title: undefined });
    for (const n of server.notes.values()) { n.transcript = null; n.title = null }
    server.tFail = "network"; server.tCalls = 0;
    await syncOnce(d, server, "u");
    expect(server.tCalls).toBe(1);
  });

  it("does at most a handful per sync so one sync never runs for ages", async () => {
    for (let i = 0; i < MAX_TRANSCRIBE_PER_SYNC + 3; i++) await record(i);
    expect(await syncOnce(d, server, "u")).toMatchObject({ transcribed: MAX_TRANSCRIBE_PER_SYNC });
    expect(await syncOnce(d, server, "u")).toMatchObject({ transcribed: 3 });
  });

  it("picks up transcripts done elsewhere instead of paying for them again", async () => {
    const note = await record();
    server.tFail = "broken"; await syncOnce(d, server, "u", { now: 0 });
    server.notes.get(note.id)!.transcript = "from the other phone"; server.notes.get(note.id)!.title = "Other phone";
    server.tFail = false; server.tCalls = 0;
    await syncOnce(d, server, "u", { now: 0 });
    expect(server.tCalls).toBe(0);
    expect(await d.notes.get(note.id)).toMatchObject({ status: "transcribed", title: "Other phone" });
  });
});

describe("edits", () => {
  it("renaming or moving a backed-up note sends the change on the next sync, once", async () => {
    const note = await record(); const t = await addTopic(d, "Travel");
    await syncOnce(d, server, "u");
    await editNote(d, note.id, { title: "  My   better title ", topicId: t.id });
    expect((await d.notes.get(note.id))!.dirty).toBeTruthy();
    const r = await syncOnce(d, server, "u");
    expect(r.edited).toBe(1);
    expect(server.notes.get(note.id)).toMatchObject({ title: "My better title", topic_id: t.id, transcript: "I should build a pocket for ideas" });
    expect((await d.notes.get(note.id))!.dirty).toBeUndefined();
    expect((await syncOnce(d, server, "u")).edited).toBeUndefined();
  });

  it("editing a note that isn't uploaded yet just goes up with it", async () => {
    const note = await record();
    await editNote(d, note.id, { title: "Early title" });
    expect((await d.notes.get(note.id))!.dirty).toBeUndefined();
    server.tFail = "broken"; await syncOnce(d, server, "u");
    expect(server.notes.get(note.id)?.title).toBe("Early title");
  });

  it("an empty rename keeps the old title", async () => {
    const note = await record(); await editNote(d, note.id, { title: "Keep" }); await editNote(d, note.id, { title: "   " });
    expect((await d.notes.get(note.id))!.title).toBe("Keep");
  });
});

describe("playing notes from the server", () => {
  it("fetches the recording once, then keeps it on the phone", async () => {
    server.notes.set("r1", { id: "r1", created_at: "2026-12-01T10:00:00.000Z", duration_ms: 5000, mime: "audio/mp4", size: 9, topic_id: null, audio_path: "u/r1.m4a", recovered: false, transcript: "hi", title: "Hi" });
    await syncOnce(d, server, "u");
    let downloads = 0;
    const dl = async () => { downloads++; return new Blob(["remote"]) };
    const n = (await d.notes.get("r1"))!;
    expect((await playableAudio(n, dl, d)).size).toBe(6);
    expect((await playableAudio(n, dl, d)).size).toBe(6);
    expect(downloads).toBe(1);
    expect((await d.notes.get("r1"))!.noLocalAudio).toBeUndefined();
  });
});

describe("decisions and replies (step 5)", () => {
  it("a decision made offline goes up with the note, and a later change goes up as an edit", async () => {
    const note = await record();
    await decide(d, note.id, "park", { parkDays: 7, now: 1000 });
    await syncOnce(d, server, "u");
    expect(server.notes.get(note.id)).toMatchObject({ decision: "park", park_until: new Date(1000 + 7 * 86400e3).toISOString() });
    await decide(d, note.id, "do", { now: 2000 }); await editNote(d, note.id, { nextStep: "Call Sam" });
    await syncOnce(d, server, "u");
    expect(server.notes.get(note.id)).toMatchObject({ decision: "do", park_until: null, next_step: "Call Sam" });
  });

  it("what's due: undecided ideas, and parked ones whose time is up, never replies", async () => {
    const a = await record(1), b = await record(2), c = await record(3);
    const reply = await saveRecording(d, { blob: new Blob(["r"]), mime: "audio/mp4", startedAt: 4, durationMs: 1, topicId: null, replyTo: a.id });
    await decide(d, b.id, "park", { parkDays: 7, now: 0 }); await decide(d, c.id, "kill");
    const due = (now: number) => d.notes.filter(n => isDue(n, now)).toArray().then(x => x.map(n => n.id));
    expect(await due(86400e3)).toEqual([a.id]);
    expect((await due(8 * 86400e3)).sort()).toEqual([a.id, b.id].sort());
    expect(await due(0)).not.toContain(reply.id);
  });

  it("replies back up, link to their idea, are written out without a title, and go when the idea is deleted", async () => {
    const idea = await record(1);
    const reply = await saveRecording(d, { blob: new Blob(["r"]), mime: "audio/mp4", startedAt: 5, durationMs: 1, topicId: null, replyTo: idea.id });
    await syncOnce(d, server, "u");
    expect(server.notes.get(reply.id)?.reply_to).toBe(idea.id);
    expect(server.tOpts).toEqual([undefined, { title: false }]);
    await deleteNote(d, idea.id);
    await syncOnce(d, server, "u");
    expect(server.notes.size).toBe(0);
    expect(await d.notes.count()).toBe(0);
  });

  it("if the server hasn't been updated for step 5, notes still back up and decisions wait on the phone", async () => {
    server.oldSchema = true;
    const note = await record(); await decide(d, note.id, "do");
    const r = await syncOnce(d, server, "u");
    expect(r.schemaOld).toBe(true);
    expect(server.notes.get(note.id)?.decision).toBeUndefined();
    expect(await d.notes.get(note.id)).toMatchObject({ decision: "do", dirty: expect.any(Number) });
    server.oldSchema = false; // schema.sql run
    await syncOnce(d, server, "u");
    expect(server.notes.get(note.id)?.decision).toBe("do");
    expect((await d.notes.get(note.id))!.dirty).toBeUndefined();
  });

  it("undoing a decision clears it", async () => {
    const note = await record(); await decide(d, note.id, "kill"); await decide(d, note.id, undefined);
    const n = (await d.notes.get(note.id))!;
    expect(n.decision).toBeUndefined(); expect(n.decidedAt).toBeUndefined();
  });

  it("decisions made on another phone come down with new notes", async () => {
    server.notes.set("r2", { id: "r2", created_at: "2026-12-01T10:00:00.000Z", duration_ms: 5000, mime: "audio/mp4", size: 9, topic_id: null, audio_path: "u/r2.m4a", recovered: false, transcript: "x", title: "X", decision: "do", next_step: "Call Sam", decided_at: "2026-12-02T10:00:00.000Z" });
    await syncOnce(d, server, "u");
    expect(await d.notes.get("r2")).toMatchObject({ decision: "do", nextStep: "Call Sam", decidedAt: Date.parse("2026-12-02T10:00:00.000Z") });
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
