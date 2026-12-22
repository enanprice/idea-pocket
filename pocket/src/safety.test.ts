import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { countWaiting, deleteNote, emptyBin, PocketDB, recoverDrafts, saveRecording } from "./db";
import { ideasAsText } from "./exportIdeas";
import { answered, getQuestions, makePlan, savedExpansion, setAnswer } from "./expand";
import { search } from "./search";

let d: PocketDB, i = 0;
const fresh = () => (d = new PocketDB("safety" + i++));
afterEach(() => d?.delete());
const save = (extra = {}) => saveRecording(d, { blob: new Blob(["x"]), mime: "audio/mp4", startedAt: 1, durationMs: 1000, topicId: null, words: "car soup", ...extra });

describe("undoing a delete", () => {
  it("puts back the idea, its audio and what was added to it, and the server is never told", async () => {
    fresh();
    const n = await save(), add = await save({ replyTo: n.id });
    await d.notes.update(n.id, { status: "transcribed" });
    const undo = await deleteNote(d, n.id, 9000);
    expect(await d.notes.count()).toBe(0);
    expect((await d.deletions.get(n.id))!.after).toBeGreaterThan(Date.now());
    await undo();
    expect((await d.notes.toCollection().primaryKeys()).sort()).toEqual([n.id, add.id].sort());
    expect(await d.audio.count()).toBe(2);
    expect(await d.deletions.count()).toBe(0);
  });
});

describe("rescuing a cut-off recording", () => {
  it("leaves one alone that is still being recorded in another tab", async () => {
    fresh();
    await d.drafts.add({ draftId: "a", startedAt: Date.now() - 1000, mime: "audio/mp4", topicId: null, blob: new Blob(["x"]) });
    expect(await recoverDrafts(d, undefined, 8000)).toHaveLength(0);
    expect(await recoverDrafts(d)).toHaveLength(1);
  });
});

it("answers are kept under the idea even if the plan fails, change with it, and go for good with it", async () => {
  fresh();
  const n = await save(), P = { what: "w", steps: ["s"], sink: "", check: "" };
  await getQuestions(d, n.id, async () => ["Hot or cold?", "Who drives?"]);
  await setAnswer(d, n.id, 1, "Me"); await expect(makePlan(d, n, async () => { throw new Error("off") })).rejects.toThrow("off");
  const adds = () => d.notes.filter(x => x.replyTo === n.id).toArray();
  expect((await adds()).map(a => a.transcript)).toEqual(["Who drives?\nMe"]);
  await setAnswer(d, n.id, 0, "Hot"); await makePlan(d, n, async () => P);
  expect((await adds()).map(a => a.transcript)).toEqual(["Hot or cold?\nHot\n\nWho drives?\nMe"]);
  const e = (await savedExpansion(d, n.id))!; expect(e.plan).toEqual(P); expect(answered(e)).toHaveLength(2);
  await deleteNote(d, n.id); expect(await d.research.count()).toBe(1);
  await emptyBin(d, [n.id]); expect(await d.research.count()).toBe(0);
});

it("counts unsent edits and deletions as waiting, not just new ideas", async () => {
  fresh();
  const n = await save();
  await d.notes.update(n.id, { status: "transcribed", dirty: 5 });
  expect(await countWaiting(d)).toBe(1);
  await d.notes.update(n.id, { dirty: undefined }); await d.deletions.put({ id: "z" });
  expect(await countWaiting(d)).toBe(1);
});

it("a saved copy keeps the words and the why of ideas from the old app", () => {
  const n = { id: "o", createdAt: 1, durationMs: 0, mime: "", size: 0, topicId: null, status: "transcribed" as const, title: "Boat", idea: "Sell the van, get a boat", why: "Freedom" };
  const t = ideasAsText([n], []);
  expect(t).toContain("Sell the van, get a boat"); expect(t).toContain("Why: Freedom"); expect(t).not.toContain("not written out yet");
});

it("search puts ideas that only match by topic last", () => {
  const n = (id: string, createdAt: number, topicId: string | null, transcript: string) => ({ id, createdAt, durationMs: 1, mime: "", size: 1, topicId, status: "transcribed" as const, title: id, transcript });
  const hits = search([n("tools", 9, "b", "a shed"), n("album", 1, null, "on the night bus")], "bus", id => (id ? "Business" : ""));
  expect(hits.map(h => h.note.id)).toEqual(["album", "tools"]);
});
