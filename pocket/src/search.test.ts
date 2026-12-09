// Tests for offline search. Run with: npm test
import { describe, expect, it } from "vitest";
import type { Note } from "./db";
import { highlight, search, snippet, terms } from "./search";

let t = 0;
const note = (p: Partial<Note>): Note => ({ id: String(++t), createdAt: t, durationMs: 1000, mime: "audio/mp4", size: 1, topicId: null, status: "transcribed", ...p });
const topics: Record<string, string> = { m: "Music", b: "Business" };
const name = (id: string | null) => (id && topics[id]) || "Unsorted";

const notes = [
  note({ title: "Cold brew stand", transcript: "A stall at the market selling coffee in glass bottles", topicId: "b" }),
  note({ title: "Song about trains", transcript: "Chorus idea: the 6:15 never waits", topicId: "m" }),
  note({ title: "Café loyalty card", transcript: "Stamp card but for brewing at home", topicId: "b" }),
  note({ transcript: "Start a podcast about gardening" }),
  note({ status: "local" })
];
const ids = (q: string) => search(notes, q, name).map(h => h.note.title || h.note.transcript || "(none)");

describe("search", () => {
  it("an empty search shows everything", () => { expect(search(notes, "  ", name)).toHaveLength(5) });
  it("finds words anywhere: title, what you said, topic", () => {
    expect(ids("bottles")).toEqual(["Cold brew stand"]);
    expect(ids("music")).toEqual(["Song about trains"]);
  });
  it("every word must match", () => { expect(ids("brew market")).toEqual(["Cold brew stand"]); expect(ids("brew trains")).toEqual([]) });
  it("matches word starts, not the middle of words", () => {
    expect(ids("brew")).toEqual(["Cold brew stand", "Café loyalty card"]); // title hit ranks above a "brewing" in the transcript
    expect(ids("art")).toEqual([]); // not "start"
  });
  it("ignores case and accents", () => { expect(ids("CAFE")).toEqual(["Café loyalty card"]) });
  it("searches notes with no title by what you said", () => { expect(ids("podcast")).toEqual(["Start a podcast about gardening"]) });
  it("shows a short piece of the transcript around the match, not all of it", () => {
    const long = "word ".repeat(80) + "the secret plan " + "more ".repeat(80);
    const s = snippet(long, terms("secret"))!;
    expect(s).toContain("secret plan"); expect(s.length).toBeLessThan(200); expect(s.startsWith("…")).toBe(true);
  });
  it("highlights matched word starts", () => {
    expect(highlight("Cold brew stand", terms("brew")).filter(p => p.hit).map(p => p.text)).toEqual(["brew"]);
    expect(highlight("restart", terms("start")).some(p => p.hit)).toBe(false);
  });
});
