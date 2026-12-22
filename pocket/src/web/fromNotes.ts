// Builds the Cosmic Web from your real ideas: topics and subtopics are the stars, ideas circle them (or float free
// if they have no topic), lines join ideas whose meaning fingerprints are alike, and a tight knot of 3+ linked ideas
// becomes a cluster. Everything shown comes from your own notes: dates, times said, verdicts, what you added later.
import { displayTitle, isWritten, type Link as Pair, type Note, type Topic as DbTopic } from "../db";
import { RELATED } from "../recurrence";
import { topicColours } from "../topicColors";
import { FLOAT, rootOf, type AddOn, type WebData } from "./types";

export const MAX_IDEAS = 150, MAX_LINES_PER_IDEA = 3;
const STOP = new Set("about after again also because been before being could doing don't from going have just like maybe more really should something that their them then there these thing things think this those want what when where which while with would your actually basically kind sort pretty people make made into than very much some even well".split(" "));
const words = (t: string) => new Set((t.toLowerCase().match(/[a-z']{4,}/g) || []).filter(w => !STOP.has(w)));
const list = (ws: string[]) => (ws.length < 2 ? ws.join("") : ws.slice(0, -1).join(", ") + " and " + ws[ws.length - 1]);

// A recording with no words yet gets its date, so ten of them aren't all just "Voice note".
const webTitle = (n: Note) => (n.title || n.transcript ? displayTitle(n) : `Voice note, ${new Date(n.createdAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`);

export function buildWeb(notes: Note[], topics: DbTopic[], pairs: Pair[], groups: Map<string, Note[]>): WebData {
  // Living ideas only (dropped ones stay in the Library), one dot per idea even if you said it five times.
  // Recordings that were never written out still count: with no AI and no phone writing-out, that's every idea.
  const seen = new Set<string>();
  const living = notes.filter(n => !n.replyTo && n.decision !== "kill").sort((a, b) => b.createdAt - a.createdAt)
    .filter(n => { const k = groups.get(n.id)?.[0].id ?? n.id; if (seen.has(k)) return false; seen.add(k); return true });
  const ideas = living.slice(0, MAX_IDEAS);
  const rep = new Map<string, string>(); // any mention -> the dot that stands for it
  for (const n of ideas) for (const m of groups.get(n.id) || [n]) rep.set(m.id, n.id);
  const known = new Set(topics.map(t => t.id));
  const topicOf = (n: Note) => (n.topicId && known.has(n.topicId) ? n.topicId : FLOAT);
  const colours = topicColours(topics);
  // Topics with ideas in them, plus the main topic of any subtopic that has some.
  const used = new Set(ideas.map(topicOf).filter(t => t !== FLOAT));
  for (const id of [...used]) { const p = topics.find(t => t.id === id)?.parentId; if (p && known.has(p)) used.add(p) }
  const webTopics = topics.filter(t => used.has(t.id)).map(t => ({ id: t.id, name: t.name, color: colours.get(t.id)!, parentId: t.parentId && known.has(t.parentId) ? t.parentId : null }));
  const text = (n: Note) => (n.transcript || n.idea || "").replace(/\s+/g, " ").trim();
  const byId = new Map(ideas.map(n => [n.id, n]));

  // What was added to each idea later (to any of the times you said it), oldest first.
  const addOns = new Map<string, AddOn[]>();
  for (const n of notes) {
    if (!n.replyTo || !rep.has(n.replyTo)) continue;
    const k = rep.get(n.replyTo)!;
    addOns.set(k, [...(addOns.get(k) || []), { kind: isWritten(n) ? "text" as const : "voice" as const, text: (n.transcript || "").trim(), at: n.createdAt }]);
  }
  for (const a of addOns.values()) a.sort((x, y) => x.at - y.at);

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
  const root = (n: Note) => { const t = topicOf(n); return t === FLOAT ? FLOAT + n.id : rootOf(webTopics, t) };
  const wordsOf = (n: Note) => words(displayTitle(n) + " " + text(n) + " " + (addOns.get(n.id) || []).map(a => a.text).join(" "));
  const links = [...lines].map(([id, l]) => {
    const A = byId.get(l.a)!, B = byId.get(l.b)!, wb = wordsOf(B), shared = [...wordsOf(A)].filter(w => wb.has(w)).slice(0, 3);
    return {
      id, a: l.a, b: l.b, cross: root(A) !== root(B), sim: Math.round(l.sim * 100) / 100, shared,
      strength: l.sim >= 0.68 ? 3 : l.sim >= 0.58 ? 2 : 1,
      reason: shared.length ? `Both mention ${list(shared)}.` : "Alike in meaning, though they use different words."
    };
  });

  // Clusters: groups of 3+ dots joined by fairly strong lines.
  const parent = new Map(ideas.map(n => [n.id, n.id]));
  const find = (x: string): string => (parent.get(x) === x ? x : find(parent.get(x)!));
  for (const l of lines.values()) if (l.sim >= 0.6) parent.set(find(l.a), find(l.b));
  const clusters = new Map<string, string[]>();
  for (const n of ideas) { const r = find(n.id); clusters.set(r, [...(clusters.get(r) || []), n.id]) }
  const constellations = [...clusters.values()].filter(c => c.length >= 3).slice(0, 5).map(ids => {
    const count = new Map<string, number>();
    for (const i of ids) for (const w of wordsOf(byId.get(i)!)) count.set(w, (count.get(w) || 0) + 1);
    const common = [...count].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([w]) => w);
    const nTopics = new Set(ids.map(i => root(byId.get(i)!))).size;
    return {
      id: "c-" + ids.slice().sort()[0], ideaIds: ids,
      title: common.length ? common.map(w => w[0].toUpperCase() + w.slice(1)).join(" · ") : `${ids.length} ideas close together`,
      text: `${ids.length} ideas${nTopics > 1 ? ` from ${nTopics} topics` : ""} sit close together in meaning${common.length ? `. Words they share: ${list(common)}` : ""}.`
    };
  });

  return {
    topics: webTopics,
    ideas: ideas.map(n => ({
      id: n.id, topicId: topicOf(n), title: webTitle(n), idea: text(n).slice(0, 220) + (text(n).length > 220 ? "…" : ""),
      createdAt: n.createdAt, lengthMs: n.noAudio ? 0 : n.durationMs, said: groups.get(n.id)?.length || 1, verdict: n.decision, step: n.nextStep, why: n.why,
      addOns: addOns.get(n.id) || []
    })),
    links, constellations, ...(living.length > ideas.length ? { hidden: living.length - ideas.length } : {})
  };
}
