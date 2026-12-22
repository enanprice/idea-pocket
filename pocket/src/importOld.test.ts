// Tests for bringing notes across from the old Idea Pocket. Run with: npm test
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PocketDB } from "./db";
import { importOldNotes, openOld } from "./importOld";
import { syncOnce } from "./sync";

// Make a database exactly like the old app's: notes, audio (keyed by note id) and meta (topic list).
function makeOld(name: string, notes: object[], audio: Record<string, Blob>, folders: string[]) {
  return new Promise<void>((res, rej) => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => { const d = r.result; d.createObjectStore("notes", { keyPath: "id" }); d.createObjectStore("audio"); d.createObjectStore("meta") };
    r.onsuccess = () => {
      const t = r.result.transaction(["notes", "audio", "meta"], "readwrite");
      notes.forEach(n => t.objectStore("notes").put(n));
      Object.entries(audio).forEach(([k, b]) => t.objectStore("audio").put(b, k));
      t.objectStore("meta").put(folders, "folders");
      t.oncomplete = () => { r.result.close(); res() }; t.onerror = () => rej(t.error);
    };
  });
}

let d: PocketDB, n = 0, oldName = "";
beforeEach(() => { d = new PocketDB("imp-" + n); oldName = "old-" + n++ });
afterEach(async () => { await d.delete() });

describe("importing from the old Idea Pocket", () => {
  it("does nothing, and creates nothing, when there's no old app data", async () => {
    expect(await importOldNotes(d, () => openOld("nope-" + n))).toEqual({ found: false, added: 0, skipped: 0 });
    const names = (await indexedDB.databases()).map(x => x.name);
    expect(names).not.toContain("nope-" + n);
  });

  it("brings notes, recordings, words, titles and topics across, once", async () => {
    await makeOld(oldName, [
      { id: "a", topic: "Business", raw: "sell bread by subscription", created: 1700000000000, hasAudio: true, dur: 12, title: "Bread subscription", idea: "Weekly loaf", next: "Ask 5 neighbours" },
      { id: "b", topic: "Unsorted", raw: "", created: 1700000100000, hasAudio: true, dur: 4, title: "" },
      { id: "c", topic: "Music", raw: "a chorus about trains", created: 1700000200000, hasAudio: false, title: "" },
      { id: "d", topic: "Music", raw: "", created: 1, hasAudio: false }
    ], { a: new Blob(["aaaa"], { type: "audio/mp4" }), b: new Blob(["bb"], { type: "audio/webm" }) }, ["Unsorted", "Business", "Music", "Empty topic"]);
    const r = await importOldNotes(d, () => openOld(oldName));
    expect(r).toEqual({ found: true, added: 3, skipped: 1 }); // "d" had nothing in it
    const a = await d.notes.get("old-a");
    expect(a).toMatchObject({ transcript: "sell bread by subscription", title: "Bread subscription", nextStep: "Ask 5 neighbours", durationMs: 12000, mime: "audio/mp4", size: 4, status: "local", importedFrom: "old" });
    expect((await d.topics.get(a!.topicId!))?.name).toBe("Business");
    expect((await d.audio.get("old-a"))?.blob.size).toBe(4);
    expect(await d.notes.get("old-b")).toMatchObject({ topicId: null, mime: "audio/webm" });
    expect((await d.notes.get("old-b"))!.transcript).toBeUndefined(); // never written out: will be transcribed
    expect(await d.notes.get("old-c")).toMatchObject({ noAudio: true, transcript: "a chorus about trains" });
    expect((await d.topics.toArray()).map(t => t.name).sort()).toEqual(["Business", "Empty topic", "Music"]);
    expect(await importOldNotes(d, () => openOld(oldName))).toMatchObject({ added: 0, skipped: 4 }); // no duplicates
  });

  it("imported notes back up; ones with words already aren't paid for again", async () => {
    await makeOld(oldName, [
      { id: "a", topic: "Unsorted", raw: "already written", created: 1, hasAudio: true, dur: 2 },
      { id: "c", topic: "Unsorted", raw: "text only", created: 2, hasAudio: false }
    ], { a: new Blob(["aa"], { type: "audio/mp4" }) }, []);
    await importOldNotes(d, () => openOld(oldName));
    const saved: Record<string, unknown>[] = []; let uploads = 0, transcribes = 0;
    await syncOnce(d, {
      downloadAudio: async () => new Blob(),
      uploadAudio: async () => { uploads++ }, upsertNotes: async rows => { saved.push(...rows) }, upsertTopics: async () => {},
      deleteNotes: async () => {}, deleteTopics: async () => {}, listNotes: async () => [], listTopics: async () => [], transcribe: async () => { transcribes++; return { transcript: "", title: "" } }, embed: async () => ({})
    }, "u");
    expect(uploads).toBe(1); // the text-only one has no recording to upload
    expect(transcribes).toBe(0);
    expect(saved.find(r => r.id === "old-c")).toMatchObject({ audio_path: "", transcript: "text only" });
    expect((await d.notes.toArray()).every(x => x.status === "transcribed")).toBe(true);
  });
});
