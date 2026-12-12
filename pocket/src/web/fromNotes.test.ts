// The Cosmic Web built from real ideas: one dot per idea, a few strong lines each, knots become constellations.
import { describe, expect, it } from "vitest";
import type { Link, Note } from "../db";
import { echoGroups, pairKey } from "../recurrence";
import { buildWeb, MAX_LINES_PER_IDEA } from "./fromNotes";

const note = (id: string, t: number, p: Partial<Note> = {}): Note => ({ id, createdAt: t, durationMs: 0, mime: "", size: 0, topicId: null, status: "transcribed", title: "Idea " + id, transcript: "coffee stand at the market " + id, ...p } as Note);
const link = (a: string, b: string, sim: number): Link => ({ key: pairKey(a, b), a: a < b ? a : b, b: a < b ? b : a, sim });

describe("real web", () => {
  it("draws living ideas once each, with topics, and lines from fingerprints", () => {
    const notes = [note("a", 1, { topicId: "t1" }), note("b", 2), note("a2", 3, { topicId: "t1" }), note("k", 4, { decision: "kill" }), note("r", 5, { replyTo: "a" })];
    const links = [link("a", "a2", 0.9), link("a", "b", 0.62), link("b", "k", 0.9)];
    const w = buildWeb(notes, [{ id: "t1", name: "Business", createdAt: 1 }], links, echoGroups(notes, links, 0.68));
    expect(w.ideas.map(i => i.id).sort()).toEqual(["a2", "b"]); // a and a2 are one idea; dropped ones and add-ons left out
    expect(w.topics.map(t => t.name)).toEqual(["Business"]); // ideas with no topic float; they have no star
    expect(w.ideas.find(i => i.id === "b")?.topicId).toBe("_float");
    expect(w.ideas.find(i => i.id === "a2")).toMatchObject({ said: 2, addOns: [{ kind: "voice", text: "coffee stand at the market r" }] });
    expect(w.links).toHaveLength(1);
    expect(w.links[0]).toMatchObject({ cross: true, strength: 2, sim: 0.62 });
    expect(w.links[0].reason).toMatch(/^Both mention .*(coffee|stand|market)/);
  });
  it("keeps the web readable and finds knots", () => {
    const notes = Array.from({ length: 8 }, (_, i) => note("n" + i, i));
    const links: Link[] = [];
    for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) links.push(link("n" + i, "n" + j, 0.62));
    const w = buildWeb(notes, [], links, new Map());
    const deg = new Map<string, number>();
    for (const l of w.links) { deg.set(l.a, (deg.get(l.a) || 0) + 1); deg.set(l.b, (deg.get(l.b) || 0) + 1) }
    expect(Math.max(...deg.values())).toBeLessThanOrEqual(MAX_LINES_PER_IDEA);
    expect(w.constellations.length).toBeGreaterThan(0);
    expect(w.constellations[0].ideaIds.length).toBeGreaterThanOrEqual(3);
  });
});

describe("subtopics in the web", () => {
  it("brings in the main topic of a subtopic, and a link inside one family isn't 'across'", () => {
    const topics = [{ id: "m", name: "Music", createdAt: 1 }, { id: "s", name: "Lyrics", createdAt: 2, parentId: "m" }, { id: "f", name: "Food", createdAt: 3 }];
    const notes = [note("a", 1, { topicId: "s" }), note("b", 2, { topicId: "m" }), note("c", 3, { topicId: "f" })];
    const w = buildWeb(notes, topics, [link("a", "b", 0.7), link("a", "c", 0.7)], new Map());
    expect(w.topics.find(t => t.id === "s")?.parentId).toBe("m");
    expect(w.links.find(l => l.id.includes("b"))?.cross).toBe(false);
    expect(w.links.find(l => l.id.includes("c"))?.cross).toBe(true);
    expect(w.topics.find(t => t.id === "s")?.color).not.toBe(w.topics.find(t => t.id === "m")?.color); // a lighter shade
  });
});

describe("recordings with no words", () => {
  it("still appear in the web, named by their date", () => {
    const w = buildWeb([note("a", Date.UTC(2026, 0, 5), { title: undefined, transcript: undefined, status: "local" })], [], [], new Map());
    expect(w.ideas).toHaveLength(1);
    expect(w.ideas[0].title).toMatch(/^Voice note, /);
  });
});
