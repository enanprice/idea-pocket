// Builds the Cosmic Web from your real ideas (step 6): topics are the clusters, lines join ideas whose meaning
// fingerprints are alike, and a tight knot of 3+ related ideas becomes a constellation ("maybe one bigger idea").
import { displayTitle, type Link as Pair, type Note } from "../db";
import { RELATED } from "../recurrence";
import type { WebData } from "./types";

export const MAX_IDEAS = 150, MAX_LINES_PER_IDEA = 3;
const COLORS = ["#5fd39a", "#b48cff", "#ff7a59", "#4cc3ff", "#ff5c8a", "#f2c94c", "#7be0d6", "#e59cff"];
const STOP = new Set("about after again also because been before being could doing don't from going have just like maybe more really should something that their them then there these thing things think this those want what when where which while with would your actually basically".split(" "));
const words = (t: string) => new Set((t.toLowerCase().match(/[a-z']{4,}/g) || []).filter(w => !STOP.has(w)));

export function buildWeb(notes: Note[], topics: { id: string; name: string }[], pairs: Pair[], groups: Map<string, Note[]>): WebData {
  // Living ideas only (killed ones stay in the Library), one dot per idea even if you said it five times.
  const seen = new Set<string>();
  const ideas = notes.filter(n => !n.replyTo && n.decision !== "kill" && (n.title || n.transcript)).sort((a, b) => b.createdAt - a.createdAt)
    .filter(n => { const k = groups.get(n.id)?.[0].id ?? n.id; if (seen.has(k)) return false; seen.add(k); return true })
    .slice(0, MAX_IDEAS);
  const rep = new Map<string, string>(); // any mention -> the dot that stands for it
  for (const n of ideas) for (const m of groups.get(n.id) || [n]) rep.set(m.id, n.id);
  const known = new Map(topics.map(t => [t.id, t.name]));
  const topicOf = (n: Note) => (n.topicId && known.has(n.topicId) ? n.topicId : "_unsorted");
  const used = [...new Set(ideas.map(topicOf))];
  const text = (n: Note) => (n.transcript || n.idea || "").replace(/\s+/g, " ").trim();
  const byId = new Map(ideas.map(n => [n.id, n]));

  // Strongest lines first; each dot keeps at most a few so the web stays readable.
  const degree = new Map<string, number>(), lines = new Map<string, { a: string; b: string; sim: number }>();
  for (const p of [...pairs].sort((x, y) => y.sim - x.sim)) {
    if (p.rejected || p.sim < RELATED) continue;
    const a = rep.get(p.a), b = rep.get(p.b);
    if (!a || !b || a === b) continue;
    const id = a < b ? `${a}~${b}` : `${b}~${a}`;
    if (lines.has(id) || (degree.get(a) || 0) >= MAX_LINES_PER_IDEA || (degree.get(b) || 0) >= MAX_LINES_PER_IDEA) continue;
    lines.set(id, { a, b, sim: p.sim }); degree.set(a, (degree.get(a) || 0) + 1); degree.set(b, (degree.get(b) || 0) + 1);
  }
  const links = [...lines].map(([id, l]) => {
    const A = byId.get(l.a)!, B = byId.get(l.b)!, cross = topicOf(A) !== topicOf(B);
    const wb = words(displayTitle(B) + " " + text(B)), shared = [...words(displayTitle(A) + " " + text(A))].filter(w => wb.has(w)).slice(0, 3);
    return {
      id, a: l.a, b: l.b, cross, strength: l.sim >= 0.68 ? 3 : l.sim >= 0.58 ? 2 : 1,
      reason: shared.length ? `“${displayTitle(A)}” and “${displayTitle(B)}” both come back to ${shared.join(", ")}.` : `“${displayTitle(A)}” and “${displayTitle(B)}” are about similar things, in different words.`,
      person: cross ? "Different topics, same thread. What you keep circling says more about you than either idea does." : undefined
    };
  });

  // Constellations: groups of 3+ dots joined by fairly strong lines.
  const parent = new Map(ideas.map(n => [n.id, n.id]));
  const find = (x: string): string => (parent.get(x) === x ? x : find(parent.get(x)!));
  for (const l of lines.values()) if (l.sim >= 0.6) parent.set(find(l.a), find(l.b));
  const clusters = new Map<string, string[]>();
  for (const n of ideas) { const r = find(n.id); clusters.set(r, [...(clusters.get(r) || []), n.id]) }
  const constellations = [...clusters.values()].filter(c => c.length >= 3).slice(0, 5).map(ids => ({
    id: "c-" + ids.slice().sort()[0], ideaIds: ids, title: `${ids.length} ideas pulling together`,
    text: `${ids.map(i => `“${displayTitle(byId.get(i)!)}”`).join(", ")} keep landing near each other. Maybe they're one bigger idea.`,
    step: "Pick the one you'd start this week, and let the others feed into it."
  }));

  return {
    topics: used.map((id, i) => ({ id, name: id === "_unsorted" ? "Unsorted" : known.get(id)!, color: id === "_unsorted" ? "#9fb0a8" : COLORS[i % COLORS.length] })),
    ideas: ideas.map(n => ({ id: n.id, topicId: topicOf(n), title: displayTitle(n), idea: text(n).slice(0, 160) + (text(n).length > 160 ? "…" : ""), why: n.why, step: n.nextStep })),
    links, constellations
  };
}
