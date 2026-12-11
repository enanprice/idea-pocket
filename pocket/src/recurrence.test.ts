// Tests for spotting repeats: grouping, the cut-offs, "not the same idea", and what Twiceover says.
import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { PocketDB, type Link, type Note } from "./db";
import { cosine, echoGroups, echoLine, linkNew, oncePerEcho, pairKey, SENSITIVITY, separate, wordPrint, wordsScale } from "./recurrence";

const DAY = 86400e3;
const note = (id: string, day: number, p: Partial<Note> = {}): Note => ({ id, createdAt: Date.UTC(2026, 0, day), durationMs: 0, mime: "", size: 0, topicId: null, status: "transcribed", ...p } as Note);
const link = (a: string, b: string, sim: number, p: Partial<Link> = {}): Link => ({ key: pairKey(a, b), a: a < b ? a : b, b: a < b ? b : a, sim, ...p });

describe("echo groups", () => {
  it("joins chains of the same idea, oldest first, and ignores weak links", () => {
    const notes = [note("a", 1), note("b", 5), note("c", 9), note("d", 10)];
    const g = echoGroups(notes, [link("a", "b", 0.8), link("b", "c", 0.7), link("c", "d", 0.55)], 0.68);
    expect(g.get("c")!.map(n => n.id)).toEqual(["a", "b", "c"]);
    expect(g.has("d")).toBe(false);
  });
  it("stricter or looser changes what counts", () => {
    const notes = [note("a", 1), note("b", 2)], links = [link("a", "b", 0.7)];
    expect(echoGroups(notes, links, 0.75).size).toBe(0);
    expect(echoGroups(notes, links, 0.6).size).toBe(2);
  });
  it("leaves out replies, deleted ideas and matches you said were wrong", () => {
    const notes = [note("a", 1), note("r", 2, { replyTo: "a" }), note("b", 3)];
    expect(echoGroups(notes, [link("a", "r", 0.9), link("a", "gone", 0.9), link("a", "b", 0.9, { rejected: 1 })], 0.68).size).toBe(0);
  });
});

describe("comparing on the phone", () => {
  it("cosine: same direction = 1, unrelated = 0", () => {
    expect(cosine([1, 2, 3], [2, 4, 6])).toBeCloseTo(1);
    expect(cosine([1, 0], [0, 1])).toBe(0);
    expect(cosine([0, 0], [1, 1])).toBe(0);
  });
  it("compares only new fingerprints, and 'not the same idea' sticks", async () => {
    const d = new PocketDB("rec-" + Math.random());
    await d.vectors.bulkPut([{ id: "a", v: [1, 0], linked: 0 }, { id: "b", v: [1, 0.1], linked: 0 }, { id: "c", v: [0, 1], linked: 0 }]);
    expect(await linkNew(d, { yieldEvery: 1 })).toBe(1); // a–b only
    expect(await linkNew(d)).toBe(0);
    await separate(d, "a", ["b"]);
    await d.vectors.put({ id: "a", v: [1, 0], linked: 0 }); // compared again (e.g. re-fingerprinted)
    await linkNew(d);
    expect((await d.links.get(pairKey("a", "b")))!.rejected).toBe(1);
    await d.delete();
  });
});

describe("what it says", () => {
  const g = (n: number, p: Partial<Note> = {}) => Array.from({ length: n }, (_, i) => note("n" + i, 1 + i * 3, i === 0 ? p : {}));
  it("changes with how often it's come back", () => {
    expect(echoLine(g(2)[1], g(2))).toMatch(/^You've said this before, on /);
    expect(echoLine(g(3)[2], g(3))).toBe("Third time this one's come up. It's knocking.");
    expect(echoLine(g(5)[4], g(5))).toMatch(/^5 times since .*Not a passing thought any more\.$/);
    expect(echoLine(g(7)[6], g(7))).toBe("7 times. At this point it's a pattern, not an idea.");
  });
  it("remembers what you decided before you said it again", () => {
    expect(echoLine(g(2)[1], g(2, { decision: "kill", decidedAt: Date.UTC(2026, 0, 2) }))).toMatch(/killed this on .*came back anyway/);
    expect(echoLine(g(2)[1], g(2, { decision: "park", decidedAt: 1 }))).toMatch(/didn't stay parked/);
    expect(echoLine(g(2)[1], g(2, { decision: "do", decidedAt: 1 }))).toMatch(/already doing this one/);
    expect(echoLine(g(2)[1], g(2, { decision: "do", decidedAt: 1, doneAt: DAY }))).toMatch(/round two/);
  });
  it("doesn't claim it came back when you decided them all at once", () => {
    const late = Date.UTC(2026, 5, 1), grp = g(3).map(n => ({ ...n, decision: "kill" as const, decidedAt: late }));
    expect(echoLine(grp[2], grp)).toBe("Third time this one's come up. It's knocking.");
  });
});

describe("once per echo", () => {
  it("keeps the newest mention, in the place of the first", () => {
    const a = note("a", 1), b = note("b", 2), c = note("c", 3), x = note("x", 4);
    const groups = echoGroups([a, b, c, x], [link("a", "c", 0.9)], 0.68);
    expect(oncePerEcho([a, b, c, x], groups).map(n => n.id)).toEqual(["c", "b", "x"]);
    expect(oncePerEcho([b, x], groups).map(n => n.id)).toEqual(["b", "x"]);
  });
});

describe("the free fingerprint (words, no AI)", () => {
  const same = (a: string, b: string) => wordsScale(cosine(wordPrint(a), wordPrint(b)));
  it("calls the same idea in mostly the same words a repeat", () => {
    expect(same("I should sell the van and buy a boat", "honestly I keep thinking, sell the van, get a boat")).toBeGreaterThanOrEqual(SENSITIVITY.normal);
    expect(same("Podcast about local history walks", "a podcast about history walks around town")).toBeGreaterThanOrEqual(SENSITIVITY.normal);
  });
  it("doesn't call it a repeat when only one word matches, or none", () => {
    expect(same("buy milk", "buy a boat")).toBeLessThan(SENSITIVITY.normal);
    expect(same("coffee stand at the market", "market research for my app")).toBeLessThan(SENSITIVITY.normal);
    expect(same("plant a herb garden", "learn the guitar")).toBeLessThan(0.5);
  });
  it("ignores filler words and simple word endings", () => {
    expect(cosine(wordPrint("the boats and the vans"), wordPrint("boat van"))).toBeCloseTo(1);
  });
});
