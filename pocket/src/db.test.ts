// Tests for the parts that must never lose a recording. Run with: npm test
import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addTopic, addWritten, deleteNote, deleteTopic, editTopic, emptyBin, PocketDB, recoverDrafts, saveRecording, topicPath } from "./db";

let d: PocketDB, n = 0;
beforeEach(() => { d = new PocketDB("test-" + n++) });
afterEach(async () => { await d.delete() });

const audio = (text: string, type = "audio/mp4") => new Blob([text], { type });

describe("saving a recording", () => {
  it("stores the note and its audio together, marked as only on this phone", async () => {
    const note = await saveRecording(d, { blob: audio("hello"), mime: "audio/mp4", startedAt: 1000, durationMs: 4200, topicId: null });
    expect(note.status).toBe("local");
    expect(note.size).toBe(5);
    expect(await d.notes.get(note.id)).toMatchObject({ durationMs: 4200, topicId: null });
    expect((await d.audio.get(note.id))?.blob.size).toBe(5);
  });

  it("clears that recording's draft pieces in the same step", async () => {
    await d.drafts.bulkAdd([1, 2].map(() => ({ draftId: "D", startedAt: 1, mime: "audio/mp4", topicId: null, blob: audio("x") })));
    await d.drafts.add({ draftId: "OTHER", startedAt: 1, mime: "audio/mp4", topicId: null, blob: audio("y") });
    await saveRecording(d, { blob: audio("xx"), mime: "audio/mp4", startedAt: 1, durationMs: 2000, topicId: null, draftId: "D" });
    expect(await d.drafts.where("draftId").equals("D").count()).toBe(0);
    expect(await d.drafts.where("draftId").equals("OTHER").count()).toBe(1); // other recordings untouched
  });

  it("deleting for good removes both the note and the audio", async () => {
    const note = await saveRecording(d, { blob: audio("hi"), mime: "audio/mp4", startedAt: 1, durationMs: 1, topicId: null });
    await deleteNote(d, note.id);
    expect(await d.notes.count()).toBe(0);
    await emptyBin(d, [note.id]);
    expect(await d.audio.count()).toBe(0);
  });
});

describe("rescuing a recording that was cut off", () => {
  it("stitches leftover pieces into one note, in order, and marks it recovered", async () => {
    for (const part of ["a", "b", "c"]) await d.drafts.add({ draftId: "crash", startedAt: 5000, mime: "audio/webm", topicId: "t1", blob: audio(part, "audio/webm") });
    const [note, ...rest] = await recoverDrafts(d);
    expect(rest).toHaveLength(0);
    expect(note).toMatchObject({ recovered: true, createdAt: 5000, topicId: "t1", durationMs: 3000, size: 3, status: "local" });
    expect(await (await d.audio.get(note.id))!.blob.text()).toBe("abc");
    expect(await d.drafts.count()).toBe(0);
  });

  it("leaves the recording that's happening right now alone", async () => {
    await d.drafts.add({ draftId: "live", startedAt: 1, mime: "audio/mp4", topicId: null, blob: audio("z") });
    expect(await recoverDrafts(d, "live")).toHaveLength(0);
    expect(await d.drafts.count()).toBe(1);
  });

  it("does nothing when there's nothing to rescue", async () => {
    expect(await recoverDrafts(d)).toEqual([]);
    expect(await d.notes.count()).toBe(0);
  });
});

describe("topics", () => {
  it("doesn't make a duplicate when the name differs only by capitals", async () => {
    const a = await addTopic(d, "Business"), b = await addTopic(d, "  business ");
    expect(b.id).toBe(a.id);
    expect(await d.topics.count()).toBe(1);
  });
});

describe("topics and subtopics", () => {
  it("makes a subtopic under a topic, and never three levels deep", async () => {
    const music = await addTopic(d, "Music"), lyrics = await addTopic(d, "Lyrics", music.id);
    expect(lyrics.parentId).toBe(music.id);
    const deeper = await addTopic(d, "Choruses", lyrics.id); // asked to go under a subtopic: lands under the main topic
    expect(deeper.parentId).toBe(music.id);
    expect(topicPath(await d.topics.toArray(), lyrics.id)).toBe("Music › Lyrics");
    expect(topicPath(await d.topics.toArray(), null)).toBe("No topic");
  });

  it("the same name can live under two different topics", async () => {
    const a = await addTopic(d, "Music"), b = await addTopic(d, "YouTube");
    const x = await addTopic(d, "Ideas", a.id), y = await addTopic(d, "ideas", b.id);
    expect(x.id).not.toBe(y.id);
    expect((await addTopic(d, "IDEAS", a.id)).id).toBe(x.id);
  });

  it("won't put a topic that has subtopics under another topic", async () => {
    const a = await addTopic(d, "Music"), b = await addTopic(d, "Work");
    await addTopic(d, "Lyrics", a.id);
    await editTopic(d, a.id, { parentId: b.id });
    expect((await d.topics.get(a.id))?.parentId).toBeNull();
  });

  it("deleting a topic lets its ideas float and lifts its subtopics up", async () => {
    const a = await addTopic(d, "Music"), sub = await addTopic(d, "Lyrics", a.id);
    const note = await saveRecording(d, { blob: audio("x"), mime: "audio/mp4", startedAt: 1, durationMs: 1000, topicId: a.id });
    await deleteTopic(d, a.id);
    expect((await d.notes.get(note.id))?.topicId).toBeNull();
    expect((await d.topics.get(sub.id))?.parentId).toBeNull();
    expect(await d.deletions.get(a.id)).toMatchObject({ kind: "topic" });
  });

  it("deleting a subtopic moves its ideas up into the main topic", async () => {
    const a = await addTopic(d, "Music"), sub = await addTopic(d, "Lyrics", a.id);
    const note = await saveRecording(d, { blob: audio("x"), mime: "audio/mp4", startedAt: 1, durationMs: 1000, topicId: sub.id });
    await deleteTopic(d, sub.id);
    expect((await d.notes.get(note.id))?.topicId).toBe(a.id);
  });
});

describe("written add-ons", () => {
  it("are stored under the idea, as text with no recording", async () => {
    const idea = await saveRecording(d, { blob: audio("x"), mime: "audio/mp4", startedAt: 1, durationMs: 1000, topicId: null });
    const w = await addWritten(d, idea, "  Could  sell it at markets  ");
    expect(w).toMatchObject({ replyTo: idea.id, noAudio: true, transcript: "Could sell it at markets", mime: "text/plain", status: "local" });
    expect(await d.audio.get(w.id)).toBeUndefined();
    await deleteNote(d, idea.id); // deleting the idea takes its add-ons with it
    expect(await d.notes.get(w.id)).toBeUndefined();
  });
});

describe("updating the app", () => {
  it("moves old bright topic colours to the softer ones and marks every topic to send once", async () => {
    const name = "upgrade-" + Math.random();
    const old = new Dexie(name);
    old.version(4).stores({ notes: "id, createdAt, topicId, status", audio: "id", topics: "id, name", drafts: "++seq, draftId", deletions: "id", vectors: "id", links: "key, a, b", research: "id" });
    await old.table("topics").bulkAdd([{ id: "a", name: "Money", createdAt: 1, color: "#f2c94c" }, { id: "b", name: "Mine", createdAt: 2, color: "#123456", colorBy: "you" }]);
    old.close();
    const now = new PocketDB(name);
    expect(await now.topics.get("a")).toMatchObject({ color: "#d4b264", dirty: 1 });
    expect(await now.topics.get("b")).toMatchObject({ color: "#123456", dirty: 1 }); // a colour you picked that isn't from the old set stays
    await now.delete();
  });
});

describe("a typed idea", () => {
  it("is an idea of its own with no topic yet, ready to back up like a recording", async () => {
    const d = new PocketDB("typed-" + Math.random());
    const n = await addWritten(d, null, "  Sell   spare veg by the gate  ");
    expect(n).toMatchObject({ transcript: "Sell spare veg by the gate", topicId: null, status: "local", noAudio: true, mime: "text/plain" });
    expect(n.replyTo).toBeUndefined();
    await d.delete();
  });
});
