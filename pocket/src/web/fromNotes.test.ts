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
    const w = buildWeb(notes, [{ id: "t1", name: "Business" }], links, echoGroups(notes, links, 0.68));
    expect(w.ideas.map(i => i.id).sort()).toEqual(["a2", "b"]); // a and a2 are one idea; killed and replies left out
    expect(w.topics.map(t => t.name).sort()).toEqual(["Business", "Unsorted"]);
    expect(w.links).toHaveLength(1);
    expect(w.links[0]).toMatchObject({ cross: true, strength: 2 });
    expect(w.links[0].reason).toMatch(/coffee|stand|market/);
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
