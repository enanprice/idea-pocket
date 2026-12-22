import "fake-indexeddb/auto";
import { afterEach, expect, it } from "vitest";
import { type Note, PocketDB } from "./db";
import { packEverything } from "./exportIdeas";
import { Zip } from "./zip";

let d: PocketDB;
afterEach(() => d?.delete());
const at = new Date(2026, 11, 1, 9, 30).getTime();
const note = (p: Partial<Note>): Note => ({ id: "x", createdAt: at, durationMs: 1000, mime: "audio/mp4", size: 1, topicId: null, status: "transcribed", ...p });

// Reads the .zip the way other programs do: from the index at the end, then each file from where the index says it is.
const read = async (f: File): Promise<Record<string, string>> => {
  const b = new Uint8Array(await f.arrayBuffer()), v = new DataView(b.buffer), text = (at: number, n: number) => new TextDecoder().decode(b.subarray(at, at + n)), out: Record<string, string> = {};
  const end = b.length - 22; expect(v.getUint32(end, true)).toBe(0x06054b50);
  let p = v.getUint32(end + 16, true);
  for (let i = v.getUint16(end + 10, true); i > 0; i--) {
    const at = v.getUint32(p + 42, true), name = v.getUint16(p + 28, true), size = v.getUint32(p + 24, true);
    expect([v.getUint32(p, true), v.getUint32(at, true)]).toEqual([0x02014b50, 0x04034b50]);
    expect(b.slice(at + 4, at + 30)).toEqual(b.slice(p + 6, p + 32)); // both say the same about the file
    out[text(p + 46, name)] = text(at + 30 + name, size); p += 46 + name;
  }
  expect(p).toBe(end); return out;
};

it("writes the standard checksum", async () => {
  const z = new Zip(); z.add("a", new TextEncoder().encode("123456789"), at);
  expect(new DataView(await z.done().arrayBuffer()).getUint32(14, true)).toBe(0xcbf43926);
});

it("packs every idea and recording, fetches the ones only in the backup, and owns up to gaps", async () => {
  d = new PocketDB("zip");
  await d.notes.bulkPut([
    note({ id: "a", title: "Soup: hot/cold?", transcript: "soup" }), note({ id: "b", title: "soup hot cold", createdAt: at + 1 }),
    note({ id: "c", title: "Café in a van ☕", createdAt: at + 2, remotePath: "u/c.webm" }), note({ id: "gone", title: "Lost one", createdAt: at + 3, remotePath: "u/gone" }),
    note({ id: "r", replyTo: "a", transcript: "with bread", createdAt: at + 4 }), note({ id: "w", title: "Typed", transcript: "typed", noAudio: true })
  ]);
  await d.audio.bulkPut(["a", "b", "r"].map(id => ({ id, blob: new Blob(["sound " + id], { type: "audio/mp4" }) })));
  const steps: number[] = [];
  const got = (await packEverything(async p => { if (p === "u/gone") throw new Error("404"); return new Blob(["sound c"], { type: "audio/webm" }) }, i => steps.push(i), undefined, d, at))!;
  expect([got.recordings, got.missing, steps.length, got.file.name]).toEqual([4, 1, 5, "Twiceover 2026-12-01.zip"]);
  const z = await read(got.file), R = "Recordings/2026-12-01 ";
  expect(Object.keys(z).sort()).toEqual([R + "Soup hot cold.m4a", R + "soup hot cold 2.m4a", R + "Café in a van ☕.webm", R + "Soup hot cold (added).m4a", "Ideas.md"].sort());
  expect(z[R + "Soup hot cold.m4a"]).toBe("sound a"); expect(z[R + "Café in a van ☕.webm"]).toBe("sound c");
  expect(z["Ideas.md"]).toContain(`Recording: ${R}Soup hot cold.m4a`);
  expect(z["Ideas.md"]).toMatch(/### Lost one\n.*\n\nRecording not in this copy/);
  expect(await d.audio.count()).toBe(3); // fetched for the file, not kept on the phone
});

it("can be stopped, and works with nothing in it", async () => {
  d = new PocketDB("zip2");
  expect(Object.keys(await read((await packEverything(async () => new Blob(), undefined, undefined, d, at))!.file))).toEqual(["Ideas.md"]);
  await d.notes.put(note({ id: "a" }));
  expect(await packEverything(async () => new Blob(), undefined, () => true, d)).toBeNull();
});
