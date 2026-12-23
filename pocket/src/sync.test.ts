// Tests for the upload queue, using a fake server. Run with: npm test
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addTopic, addWritten, decide, BIN_DAYS, deleteNote, emptyBin, restoreNote, dropNote, deleteTopic, editNote, editTopic, isDue, PocketDB, saveRecording } from "./db";
import { echoGroups, echoLine } from "./recurrence";
import { playableAudio } from "./audio";
import { backoffMs, EMBED_BATCH, MAX_TRANSCRIBE_PER_SYNC, RemoteError, singleFlight, syncOnce, type Remote, type RemoteNote, type RemoteTopic } from "./sync";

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
  noDownload = false;
  async downloadAudio(path: string) { if (this.noDownload) throw new TypeError("Load failed"); if (!this.files.has(path)) throw new Error("Object not found"); return new Blob(["voice"]) }
  async listNotes() { return [...this.notes.values()] }
  async listTopics() { return [...this.topics.values()] }
  async deleteTopics(ids: string[]) { ids.forEach(id => this.topics.delete(id)) }
  async transcribe(id: string, opts?: { title?: boolean }) {
    this.tCalls++; this.tOpts.push(opts);
    if (this.tFail === "network") throw new RemoteError("Couldn't reach the server", 0);
    if ((this.tFail as string) === "off") throw new RemoteError("AI writing-out is switched off (no OpenAI key yet).", 503, undefined, undefined, "off");
    if (this.tFail === "limit") throw new RemoteError("Today's limit of 30 transcriptions is used up.", 429, 86_400_000);
    if (this.tFail === "too-long") throw new RemoteError("Too long to write out", 413, undefined, true);
    if (this.tFail === "broken") throw new RemoteError("Transcription failed: OpenAI 500", 502);
    const n = this.notes.get(id)!;
    n.transcript = this.said.shift() ?? "I should build a pocket for ideas"; n.title = "Idea pocket";
    return { transcript: n.transcript, title: n.title };
  }
  said: string[] = []; // what the next recordings "said", in order
  // fingerprints: a crude stand-in for OpenAI's, one number per word in WORDS, so shared words = alike.
  eFail: false | "network" | "limit" = false; eCalls: string[][] = [];
  async embed(ids: string[]) {
    this.eCalls.push(ids);
    if (this.eFail === "network") throw new RemoteError("Couldn't reach the server", 0);
    if ((this.eFail as string) === "off") throw new RemoteError("AI writing-out is switched off (no OpenAI key yet).", 503, undefined, undefined, "off");
    if (this.eFail === "limit") throw new RemoteError("Today's limit for spotting repeats is used up.", 429, 86_400_000);
    const out: Record<string, number[]> = {};
    for (const id of ids) { const t = this.notes.get(id)?.transcript; if (t) out[id] = WORDS.map(w => (t.toLowerCase().includes(w) ? 1 : 0)) }
    return out;
  }
}
const aiPrints = () => d.vectors.filter(v => v.src !== "words").count();
const WORDS = ["boat", "van", "sell", "coffee", "market", "app", "pocket", "ideas", "build", "garden"];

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

  it("a topic renamed, moved or recoloured on one phone reaches the other, and the other doesn't put it back", async () => {
    const other = new PocketDB("sync-other-" + n++);
    const music = await addTopic(d, "Music"), work = await addTopic(d, "Work");
    await syncOnce(d, server, "u"); await syncOnce(other, server, "u");
    expect((await other.topics.get(music.id))?.name).toBe("Music");
    await editTopic(d, music.id, { name: "Songs", color: "#a993d6", parentId: work.id });
    await syncOnce(d, server, "u");
    await syncOnce(other, server, "u"); // used to send its stale "Music" back up here
    expect(server.topics.get(music.id)).toMatchObject({ name: "Songs", color: "#a993d6", parent_id: work.id });
    expect(await other.topics.get(music.id)).toMatchObject({ name: "Songs", color: "#a993d6", parentId: work.id });
    await syncOnce(d, server, "u");
    expect((await d.topics.get(music.id))?.name).toBe("Songs");
    await other.delete();
  });

  it("only sends topics that changed, and a change made on this phone isn't overwritten by the server's older copy", async () => {
    const t = await addTopic(d, "Music");
    await syncOnce(d, server, "u");
    expect((await d.topics.get(t.id))?.dirty).toBeUndefined();
    server.topics.set(t.id, { ...server.topics.get(t.id)!, name: "From the other phone" });
    await editTopic(d, t.id, { name: "Mine, newer" });
    await syncOnce(d, server, "u");
    expect((await d.topics.get(t.id))?.name).toBe("Mine, newer");
    expect(server.topics.get(t.id)?.name).toBe("Mine, newer");
  });

  it("a topic deleted on one phone goes from the other too, and its ideas move the same way on both", async () => {
    const other = new PocketDB("sync-other-" + n++);
    const music = await addTopic(d, "Music"), lyrics = await addTopic(d, "Lyrics", music.id), demos = await addTopic(d, "Demos", lyrics.id);
    const travel = await addTopic(d, "Travel");
    const inLyrics = await record(1, lyrics.id), inTravel = await record(2, travel.id);
    await syncOnce(d, server, "u"); await syncOnce(other, server, "u");
    expect(await other.topics.count()).toBe(4);
    await deleteTopic(d, lyrics.id); // a subtopic: its ideas go up into Music
    await deleteTopic(d, travel.id); // a main topic: its ideas float
    await syncOnce(d, server, "u");
    const r = await syncOnce(other, server, "u");
    expect(r.topicsGone).toBe(2);
    expect(await other.topics.get(lyrics.id)).toBeUndefined();
    expect(await other.topics.get(travel.id)).toBeUndefined();
    expect((await other.notes.get(inLyrics.id))?.topicId).toBe(music.id);
    expect((await other.notes.get(inTravel.id))?.topicId).toBeNull();
    expect(await other.topics.get(demos.id)).toBeDefined(); // nothing else touched
    expect(server.topics.has(lyrics.id) || server.topics.has(travel.id)).toBe(false); // and the other phone didn't bring them back
    expect(server.notes.get(inLyrics.id)?.topic_id).toBe(music.id);
    await other.delete();
  });

  it("never removes a topic only because a different account's server hasn't got it", async () => {
    const t = await addTopic(d, "Music");
    await syncOnce(d, server, "u");
    const elsewhere = new FakeServer();
    await syncOnce(d, elsewhere, "someone-else");
    expect(await d.topics.get(t.id)).toBeDefined();
  });

  it("a topic made on this phone and not sent yet isn't mistaken for one deleted elsewhere", async () => {
    await syncOnce(d, server, "u");
    const t = await addTopic(d, "New");
    await syncOnce(d, server, "u");
    expect(await d.topics.get(t.id)).toBeDefined();
    expect(server.topics.get(t.id)?.name).toBe("New");
  });

  it("old bright topic colours coming from the server are moved to the softer ones", async () => {
    server.topics.set("t1", { id: "t1", name: "Money", created_at: "2026-12-01T10:00:00.000Z", color: "#f2c94c" });
    await syncOnce(d, server, "u");
    expect((await d.topics.get("t1"))?.color).toBe("#d4b264");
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

  it("Recently deleted gives an idea back after the server has forgotten it, with its add-ons and recording", async () => {
    const note = await record(), add = await saveRecording(d, { blob: new Blob(["more"]), mime: "audio/mp4", startedAt: 2, durationMs: 9, topicId: null, replyTo: note.id });
    await syncOnce(d, server, "u"); await syncOnce(d, server, "u"); await deleteNote(d, note.id); await syncOnce(d, server, "u");
    expect(server.notes.size).toBe(0);
    await restoreNote(d, note.id);
    expect(await d.notes.get(note.id)).toMatchObject({ status: "local", title: "Idea pocket" });
    await syncOnce(d, server, "u");
    expect([...server.notes.keys()].sort()).toEqual([note.id, add.id].sort()); expect(server.files.size).toBe(2);
    expect(await d.notes.count()).toBe(2); expect(await d.bin.count()).toBe(0);
  });

  it("a recording only the server had is brought down before it's deleted there, or not deleted yet", async () => {
    const note = await record(); await syncOnce(d, server, "u");
    await d.audio.clear(); await d.notes.update(note.id, { noLocalAudio: true }); // as on a second phone
    await deleteNote(d, note.id); server.noDownload = true;
    await syncOnce(d, server, "u");
    expect(server.files.size).toBe(1); expect(await d.notes.count()).toBe(0);
    server.noDownload = false; await syncOnce(d, server, "u");
    expect(server.files.size).toBe(0);
    await restoreNote(d, note.id); await syncOnce(d, server, "u");
    expect(server.files.size).toBe(1); expect((await d.notes.get(note.id))!.noLocalAudio).toBeUndefined();
  });

  it("after 30 days it's gone for good, recording and all", async () => {
    const old = await record(), recent = await record(); await deleteNote(d, old.id); await deleteNote(d, recent.id);
    await d.bin.update(old.id, { at: Date.now() - (BIN_DAYS * 86400e3 + 1000) }); await emptyBin(d);
    expect(await d.bin.toCollection().primaryKeys()).toEqual([recent.id]); expect(await d.audio.toCollection().primaryKeys()).toEqual([recent.id]);
    await emptyBin(d, [recent.id]); expect(await d.audio.count()).toBe(0);
  });

  it("an add-on put back after its idea and topic have gone becomes an idea with no topic", async () => {
    const t = await addTopic(d, "Music"), note = await record(1, t.id), add = await saveRecording(d, { blob: new Blob(["m"]), mime: "audio/mp4", startedAt: 2, durationMs: 9, topicId: t.id, replyTo: note.id });
    await deleteNote(d, add.id); await deleteNote(d, note.id); await deleteTopic(d, t.id); await restoreNote(d, add.id);
    const back = (await d.notes.get(add.id))!; expect(back.replyTo).toBeUndefined(); expect(back.topicId).toBeNull();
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

  it("what's due: undecided ideas once they've rested a day, and parked ones whose time is up, never replies", async () => {
    const a = await record(1), b = await record(2), c = await record(3);
    const reply = await saveRecording(d, { blob: new Blob(["r"]), mime: "audio/mp4", startedAt: 4, durationMs: 1, topicId: null, replyTo: a.id });
    for (const n of [a, b, c, reply]) await d.notes.update(n.id, { createdAt: 0 });
    await decide(d, b.id, "park", { parkDays: 7, now: 0 }); await decide(d, c.id, "kill");
    const due = (now: number) => d.notes.filter(n => isDue(n, now)).toArray().then(x => x.map(n => n.id));
    expect(await due(3600e3)).toEqual([]); // said an hour ago: still resting
    expect(await due(86400e3)).toEqual([a.id]);
    expect((await due(8 * 86400e3)).sort()).toEqual([a.id, b.id].sort());
    expect(await due(9 * 86400e3)).not.toContain(reply.id);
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

  it("an idea's importance goes both ways, and one chosen before the server had room for it isn't lost", async () => {
    const note = await record(); await editNote(d, note.id, { importance: 2 }); await syncOnce(d, server, "u");
    expect(server.notes.get(note.id)?.importance).toBe(2);
    server.notes.get(note.id)!.importance = 1; await syncOnce(d, server, "u"); // changed on another phone
    expect((await d.notes.get(note.id))!.importance).toBe(1);
    delete server.notes.get(note.id)!.importance; await syncOnce(d, server, "u"); // the column isn't there yet
    expect((await d.notes.get(note.id))!.importance).toBe(1);
    server.notes.get(note.id)!.importance = null; await syncOnce(d, server, "u"); await syncOnce(d, server, "u"); // it's just been added, empty
    const n = (await d.notes.get(note.id))!; expect(n.importance).toBe(1); expect(n.dirty).toBeUndefined(); expect(server.notes.get(note.id)?.importance).toBe(1);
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

describe("spotting repeats (step 6)", () => {
  const say = async (...texts: string[]) => { server.said.push(...texts); const out = []; for (const [i] of texts.entries()) out.push(await record(1000 + i)); return out };

  it("fingerprints written-out ideas, not replies, and links the ones that are alike", async () => {
    const [a, b, c] = await say("sell the van, buy a boat", "honestly I should sell the van and get a boat", "plant a garden");
    const reply = await saveRecording(d, { blob: new Blob(["v"], { type: "audio/mp4" }), mime: "audio/mp4", startedAt: 5000, durationMs: 1000, topicId: null, replyTo: a.id });
    const r = await syncOnce(d, server, "u");
    expect(r.embedded).toBe(3);
    expect(server.eCalls.flat()).not.toContain(reply.id);
    expect(await aiPrints()).toBe(3);
    const groups = echoGroups(await d.notes.toArray(), await d.links.toArray());
    expect(groups.get(b.id)!.map(n => n.id)).toEqual([a.id, b.id]);
    expect(groups.has(c.id)).toBe(false);
    // nothing new: no more calls, nothing re-compared
    server.eCalls = [];
    expect((await syncOnce(d, server, "u")).linked).toBe(0);
    expect(server.eCalls).toEqual([]);
  });

  it("a new idea is compared with the old ones", async () => {
    const [a] = await say("sell the van, buy a boat");
    await syncOnce(d, server, "u");
    server.said.push("boat. van. sell. now.");
    const b = await record(9000);
    await syncOnce(d, server, "u");
    expect(echoGroups(await d.notes.toArray(), await d.links.toArray()).get(a.id)!.map(n => n.id)).toEqual([a.id, b.id]);
  });

  it("asks in batches of 50, at most two per sync", async () => {
    for (let i = 0; i < 120; i++) await d.notes.put({ id: "x" + i, createdAt: i, durationMs: 0, mime: "", size: 0, topicId: null, status: "transcribed", transcript: "coffee market", noAudio: true } as never);
    for (let i = 0; i < 120; i++) server.notes.set("x" + i, { id: "x" + i, transcript: "coffee market" } as RemoteNote);
    await syncOnce(d, server, "u");
    expect(server.eCalls.map(c => c.length)).toEqual([EMBED_BATCH, EMBED_BATCH]);
    await syncOnce(d, server, "u");
    expect(await aiPrints()).toBe(120);
  });

  it("waits for tomorrow when the daily limit is used up, and just tries again later with no signal", async () => {
    await say("sell the van");
    server.eFail = "limit";
    const r = await syncOnce(d, server, "u", { now: 1000 });
    expect(r.eError).toMatch(/limit/);
    expect((await d.notes.toArray())[0].eNextTryAt).toBe(86_400_000);
    server.eFail = false; server.eCalls = [];
    await syncOnce(d, server, "u", { now: 2000 });
    expect(server.eCalls).toEqual([]); // still waiting
    server.eFail = "network";
    await syncOnce(d, server, "u", { force: true });
    expect(await aiPrints()).toBe(0);
    server.eFail = false;
    await syncOnce(d, server, "u", { force: true });
    expect(await aiPrints()).toBe(1);
  });

  it("deleting an idea forgets its fingerprint and links", async () => {
    const [a] = await say("sell the van, buy a boat", "sell the van and get a boat");
    await syncOnce(d, server, "u");
    expect(await d.links.count()).toBeGreaterThan(0);
    await deleteNote(d, a.id);
    expect(await d.vectors.get(a.id)).toBeUndefined();
    expect(await d.links.where("a").equals(a.id).or("b").equals(a.id).count()).toBe(0);
  });

  it("says something about it", async () => {
    const [a, b] = await say("sell the van, buy a boat", "sell the van and get a boat");
    await syncOnce(d, server, "u");
    await decide(d, a.id, "kill", { now: a.createdAt }); // killed before the second time it was said
    const group = echoGroups(await d.notes.toArray(), await d.links.toArray()).get(b.id)!;
    expect(echoLine(group[1], group)).toMatch(/You dropped this on .*It came back anyway/);
  });
});

describe("free mode (no AI keys on the server yet)", () => {
  it("keeps words the phone heard, never asks the server to write those out, and spots repeats for free", async () => {
    server.tFail = "off" as never; server.eFail = "off" as never;
    const a = await saveRecording(d, { blob: new Blob(["v"], { type: "audio/mp4" }), mime: "audio/mp4", startedAt: 1000, durationMs: 2000, topicId: null, words: "I should sell the van and buy a boat" });
    const b = await saveRecording(d, { blob: new Blob(["v"], { type: "audio/mp4" }), mime: "audio/mp4", startedAt: 2000, durationMs: 2000, topicId: null, words: "honestly the boat idea again, sell the van, buy a boat" });
    expect(a).toMatchObject({ title: "I should sell the van and…", wordsBy: "phone" });
    const r = await syncOnce(d, server, "u", { now: 5000 });
    expect(server.tCalls).toBe(0); // it already has words
    expect(server.notes.get(a.id)).toMatchObject({ transcript: "I should sell the van and buy a boat" });
    expect(r.aiOff).toBe(true);    // fingerprints: the server said AI is off
    expect(echoGroups(await d.notes.toArray(), await d.links.toArray()).get(b.id)!.map(n => n.id)).toEqual([a.id, b.id]);
  });
  it("audio-only notes wait quietly instead of erroring", async () => {
    server.tFail = "off" as never;
    const n1 = await record(1000);
    const r = await syncOnce(d, server, "u", { now: 5000 });
    expect(r).toMatchObject({ aiOff: true, tFailed: 0 });
    expect(r.tError).toBeUndefined();
    expect(await d.notes.get(n1.id)).toMatchObject({ status: "uploaded", tError: "AI writing-out is off", tNextTryAt: 5000 + 12 * 3600e3 });
    await syncOnce(d, server, "u", { now: 6000 });
    expect(server.tCalls).toBe(1); // didn't ask again
  });
  it("swaps the free fingerprint for the AI one when AI is switched on", async () => {
    server.eFail = "off" as never;
    await saveRecording(d, { blob: new Blob(["v"], { type: "audio/mp4" }), mime: "audio/mp4", startedAt: 1000, durationMs: 2000, topicId: null, words: "plant a herb garden" });
    await syncOnce(d, server, "u", { now: 5000 });
    expect((await d.vectors.toArray())[0].src).toBe("words");
    server.eFail = false;
    await syncOnce(d, server, "u", { now: 5000 + 13 * 3600e3 });
    expect((await d.vectors.toArray())[0].src).toBeUndefined();
  });
});

describe("subtopics, colours and written add-ons", () => {
  it("sends subtopics after their topic, with colour, and brings them down on a new phone", async () => {
    const music = await addTopic(d, "Music"), lyrics = await addTopic(d, "Lyrics", music.id);
    await d.topics.update(music.id, { color: "#a993d6" });
    await syncOnce(d, server, "u");
    expect(server.topics.get(lyrics.id)).toMatchObject({ parent_id: music.id });
    expect(server.topics.get(music.id)).toMatchObject({ color: "#a993d6", parent_id: null });
    const other = new PocketDB("sync-other-" + n++);
    await syncOnce(other, server, "u");
    expect(await other.topics.get(lyrics.id)).toMatchObject({ parentId: music.id });
    expect(await other.topics.get(music.id)).toMatchObject({ color: "#a993d6" });
    await other.delete();
  });

  it("deletes a topic on the server too, and doesn't bring it back", async () => {
    const t = await addTopic(d, "Old");
    await syncOnce(d, server, "u");
    await deleteTopic(d, t.id);
    await syncOnce(d, server, "u");
    expect(server.topics.has(t.id)).toBe(false);
    expect(await d.topics.get(t.id)).toBeUndefined();
    expect(await d.deletions.count()).toBe(0);
  });

  it("backs up a written add-on with no audio and never asks to write it out", async () => {
    const idea = await record();
    await addWritten(d, idea, "Try it at the Saturday market");
    await syncOnce(d, server, "u");
    const w = [...server.notes.values()].find(r => r.reply_to === idea.id)!;
    expect(w).toMatchObject({ audio_path: "", transcript: "Try it at the Saturday market", mime: "text/plain" });
    expect(server.tCalls).toBe(1); // only the idea itself
  });
});

describe("ideas changed or deleted on another phone", () => {
  const twoPhones = async () => {
    const other = new PocketDB("sync-other-" + n++);
    const music = await addTopic(d, "Music");
    const a = await record(1), b = await record(2);
    await syncOnce(d, server, "u"); await syncOnce(other, server, "u");
    return { other, music, a, b };
  };

  it("a new title, topic and verdict reach the other phone", async () => {
    const { other, music, a } = await twoPhones();
    await editNote(d, a.id, { title: "Boat café", topicId: music.id });
    await decide(d, a.id, "park", { parkDays: 7, now: 5000 });
    await syncOnce(d, server, "u");
    const r = await syncOnce(other, server, "u");
    expect(r.changedElsewhere).toBe(1);
    expect(await other.notes.get(a.id)).toMatchObject({ title: "Boat café", topicId: music.id, decision: "park", decidedAt: 5000, parkUntil: 5000 + 7 * 86400e3 });
    await decide(other, a.id, undefined); // undone on the other phone
    await syncOnce(other, server, "u"); await syncOnce(d, server, "u");
    expect((await d.notes.get(a.id))?.decision).toBeUndefined();
    await other.delete();
  });

  it("a change made here and not sent yet isn't overwritten by the server's older copy", async () => {
    const { other, a } = await twoPhones();
    await editNote(d, a.id, { title: "From phone one" }); await syncOnce(d, server, "u");
    await editNote(other, a.id, { title: "From phone two" });
    server.failNoteSave = true; await syncOnce(other, server, "u"); server.failNoteSave = false;
    expect((await other.notes.get(a.id))?.title).toBe("From phone two");
    await syncOnce(other, server, "u");
    expect(server.notes.get(a.id)?.title).toBe("From phone two");
    await other.delete();
  });

  it("an idea deleted on one phone goes from the other, add-ons and all", async () => {
    const { other, a, b } = await twoPhones();
    const addOn = await addWritten(d, await d.notes.get(a.id) as never, "with a sail");
    await syncOnce(d, server, "u"); await syncOnce(other, server, "u");
    expect(await other.notes.get(addOn.id)).toBeDefined();
    await deleteNote(d, a.id);
    await syncOnce(d, server, "u");
    const r = await syncOnce(other, server, "u");
    expect(r.notesGone).toBe(2);
    expect(await other.notes.get(a.id)).toBeUndefined();
    expect(await other.notes.get(addOn.id)).toBeUndefined();
    expect(await other.notes.get(b.id)).toBeDefined();
    expect(await other.deletions.count()).toBe(0); // nothing to tell the server, it already knows
    await other.delete();
  });

  it("keeps ideas that aren't uploaded yet, belong to another account, or when the server answers with nothing", async () => {
    const a = await record(1);
    await syncOnce(d, server, "u");
    const waiting = await record(2);
    const empty = new FakeServer(); empty.failUploads = "network";
    await syncOnce(d, empty, "u"); // empty answer: never "everything was deleted"
    const elsewhere = new FakeServer(); elsewhere.notes.set("x", { ...server.notes.get(a.id)!, id: "x" });
    await syncOnce(d, elsewhere, "someone-else");
    expect(await d.notes.get(a.id)).toBeDefined();
    expect(await d.notes.get(waiting.id)).toBeDefined();
  });

  it("doesn't wipe a verdict while the server can't hold verdicts yet", async () => {
    const a = await record(1);
    await syncOnce(d, server, "u");
    server.oldSchema = true;
    await decide(d, a.id, "do");
    await syncOnce(d, server, "u");
    expect((await d.notes.get(a.id))?.decision).toBe("do");
  });

  it("dropNote removes an idea here without telling the server", async () => {
    const a = await record(1);
    await syncOnce(d, server, "u");
    await dropNote(d, a.id);
    expect(await d.notes.get(a.id)).toBeUndefined();
    expect(await d.deletions.count()).toBe(0);
  });
});
