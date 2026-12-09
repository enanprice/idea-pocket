// Tests for the parts that must never lose a recording. Run with: npm test
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addTopic, deleteNote, PocketDB, recoverDrafts, saveRecording } from "./db";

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

  it("undo removes both the note and the audio", async () => {
    const note = await saveRecording(d, { blob: audio("hi"), mime: "audio/mp4", startedAt: 1, durationMs: 1, topicId: null });
    await deleteNote(d, note.id);
    expect(await d.notes.count()).toBe(0);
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
