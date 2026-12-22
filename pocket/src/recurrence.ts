// Step 6: spotting ideas you keep coming back to ("echoes").
//
// Each written-out idea gets a fingerprint of its meaning (from OpenAI, via the server). Two ideas whose fingerprints
// point the same way are about the same thing, even in different words. Twiceover compares them here, on the phone:
//  - RELATED (similar enough to draw a line in the Cosmic Web)
//  - SAME (the same idea said again: an echo). Ideas joined by SAME links form one echo group: "said N times".
// The cut-offs are educated guesses for this model; Settings lets you make echoes stricter or looser, and
// "Not the same idea" breaks a wrong match for good.
import type { Link, Note, PocketDB } from "./db";

export const RELATED = 0.5;
export const SENSITIVITY = { strict: 0.75, normal: 0.68, loose: 0.6 } as const;
export type Sensitivity = keyof typeof SENSITIVITY;
export const sameCutoff = (): number => SENSITIVITY[(globalThis.localStorage?.getItem("pocket-echo") as Sensitivity) || "normal"] ?? SENSITIVITY.normal;

export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function cosine(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i] }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

// Compare each idea that hasn't been compared yet with every other one, and keep the pairs that are alike.
// Pauses now and then so the screen stays smooth while it works through a big backlog.
export async function linkNew(d: PocketDB, opts: { yieldEvery?: number } = {}): Promise<number> {
  const all = await d.vectors.toArray();
  const fresh = all.filter(x => x.linked !== 1);
  if (!fresh.length) return 0;
  const vecs = all.map(x => ({ id: x.id, v: Float32Array.from(x.v), words: x.src === "words" }));
  const byId = new Map(vecs.map(x => [x.id, x]));
  const freshIds = new Set(fresh.map(f => f.id));
  const rejected = new Set((await d.links.filter(l => !!l.rejected).toArray()).map(l => l.key));
  const found: Link[] = [];
  let n = 0;
  for (const f of fresh) {
    const fv = byId.get(f.id)!;
    for (const o of vecs) {
      if (o.id === f.id || (freshIds.has(o.id) && o.id < f.id)) continue; // each fresh pair once
      if (o.words !== fv.words) continue; // the two kinds of fingerprint can't be compared with each other
      const sim = fv.words ? wordsScale(cosine(fv.v, o.v)) : cosine(fv.v, o.v);
      const key = pairKey(f.id, o.id);
      if (sim >= RELATED && !rejected.has(key)) found.push({ key, a: f.id < o.id ? f.id : o.id, b: f.id < o.id ? o.id : f.id, sim: Math.round(sim * 1000) / 1000 });
    }
    if (++n % (opts.yieldEvery ?? 25) === 0) await new Promise(r => setTimeout(r, 0));
  }
  await d.transaction("rw", d.links, d.vectors, async () => {
    if (found.length) await d.links.bulkPut(found);
    await d.vectors.where("id").anyOf([...freshIds]).modify({ linked: 1 });
  });
  return found.length;
}

// ---- The free fingerprint, made on the phone from the words themselves (no AI). ----
// It counts the meaningful words (not "the", "and"...), folded into 512 slots. Two ideas that use the same words point the
// same way. It catches "sell the van, get a boat" said twice; it misses the same idea in completely different words.
const STOP = new Set(("the and for that this with have just like what when then them they there their about would could should " +
  "really maybe think thing things something going want need know also because been being from into your you yeah okay right " +
  "get got make made some more very much will can one two its it's i'm i've don't dont actually basically kind sort lot").split(" "));
const stem = (w: string) => { w = w.replace(/'s$/, ""); return w.replace(/(ing|ed|es|s)$/, m => (w.length - m.length >= 3 && !w.endsWith("ss") ? "" : m)) };
// The words that carry the meaning, with their endings trimmed ("recorded" and "recording" are both "record").
export const keyWords = (text: string) => (text.toLowerCase().match(/[a-z0-9']+/g) || []).filter(w => w.length >= 3 && !STOP.has(w)).map(stem);
export const WORD_DIM = 512;
export function wordPrint(text: string): number[] {
  const v = new Array<number>(WORD_DIM).fill(0);
  for (const w of keyWords(text)) {
    let h = 2166136261; for (let i = 0; i < w.length; i++) h = Math.imul(h ^ w.charCodeAt(i), 16777619); // FNV-1a hash
    v[(h >>> 0) % WORD_DIM] += 1;
  }
  return v.map(Math.sqrt); // a word said five times shouldn't count five times as much
}
// Word overlap runs lower than AI similarity, so it's put on the same scale before the cut-offs apply:
// sharing about half your words counts as "the same idea" (0.68); about a third as "related" (0.5).
export const wordsScale = (s: number) => Math.min(1, 0.5 + (s - 0.3) * 0.72);

// Give every written-out idea without a fingerprint the free one, so repeats work with no AI at all.
export async function printLocally(d: PocketDB): Promise<number> {
  const have = new Set((await d.vectors.toCollection().primaryKeys()) as string[]);
  const rows = (await d.notes.filter(n => !n.replyTo && !!(n.transcript || "").trim() && !have.has(n.id)).toArray())
    .map(n => ({ id: n.id, v: wordPrint(`${n.title || ""} ${n.transcript}`), linked: 0 as const, src: "words" as const }));
  if (rows.length) await d.vectors.bulkPut(rows);
  return rows.length;
}

// Fingerprint and compare everything on the phone. Runs after each recording and when Twiceover opens, signed in or not.
export async function compareLocally(d: PocketDB) { await printLocally(d); return linkNew(d) }

// Swap in AI fingerprints: the old matches for these ideas go (except "not the same idea", which sticks) and are redone.
export async function replacePrints(d: PocketDB, rows: { id: string; v: number[] }[]) {
  if (!rows.length) return;
  const ids = rows.map(r => r.id);
  await d.transaction("rw", d.vectors, d.links, async () => {
    await d.links.where("a").anyOf(ids).filter(l => !l.rejected).delete();
    await d.links.where("b").anyOf(ids).filter(l => !l.rejected).delete();
    await d.vectors.bulkPut(rows.map(r => ({ id: r.id, v: r.v, linked: 0 as const })));
  });
}

// Group ideas that are the same idea said again. Only ideas (not voice replies) that still exist count.
export function echoGroups(notes: Note[], links: Link[], cutoff = sameCutoff()): Map<string, Note[]> {
  const byId = new Map(notes.filter(n => !n.replyTo).map(n => [n.id, n]));
  const parent = new Map<string, string>();
  const find = (x: string): string => { let r = x; while (parent.get(r) !== r) r = parent.get(r)!; parent.set(x, r); return r };
  for (const id of byId.keys()) parent.set(id, id);
  for (const l of links) if (!l.rejected && l.sim >= cutoff && byId.has(l.a) && byId.has(l.b)) parent.set(find(l.a), find(l.b));
  const groups = new Map<string, Note[]>();
  for (const id of byId.keys()) { const r = find(id); groups.set(r, [...(groups.get(r) || []), byId.get(id)!]) }
  const out = new Map<string, Note[]>(); // idea id -> its whole group (oldest first), only for groups of 2+
  for (const g of groups.values()) if (g.length > 1) { g.sort((a, b) => a.createdAt - b.createdAt); for (const n of g) out.set(n.id, g) }
  return out;
}

// "Not the same idea": break every link between this idea and the others in its group, for good.
export async function separate(d: PocketDB, id: string, others: string[]) {
  const keys = others.map(o => pairKey(id, o));
  await d.links.where("key").anyOf(keys).modify({ rejected: 1 });
}

const short = (t: number) => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" });

// What Twiceover says about an echo. Deliberately not the app's usual plain voice: this is the one place it's a bit
// of a friend who's noticed something. `note` is the one you're looking at; `group` is every time you've said it.
export function echoLine(note: Note, group: Note[]): string {
  const others = group.filter(n => n.id !== note.id);
  const n = group.length, first = group[0];
  // Only a verdict given BEFORE this mention was said counts: it "came back" after you'd decided.
  const before = (d: string) => others.find(o => o.decision === d && (o.decidedAt ?? Infinity) < note.createdAt);
  const killed = before("kill"), parked = before("park"), doing = before("do");
  if (killed) return `You dropped this on ${short(killed.decidedAt ?? killed.createdAt)}. It came back anyway.`;
  if (doing?.doneAt) return `You already took the first step on this one. Saying it again sounds like round two.`;
  if (doing) return `You've already started this one. Saying it again counts as enthusiasm.`;
  if (parked) return `You saved this for later on ${short(parked.decidedAt ?? parked.createdAt)}. It didn't wait.`;
  if (n === 2) return `You've said this before, on ${short(first.createdAt)}.`;
  if (n === 3) return `Third time this one's come up. It's knocking.`;
  if (n <= 5) return `${n} times since ${short(first.createdAt)}. Not a passing thought any more.`;
  return `${n} times. At this point it's a pattern, not an idea.`;
}

// One entry per idea: mentions of the same echo collapse into the newest (freshest wording), kept at the place of the
// first one in `list`. So Review asks once about an idea you said three times, and the badge counts it once.
export function oncePerEcho(list: Note[], groups: Map<string, Note[]>): Note[] {
  const pick = new Map<string, Note>(), key = (n: Note) => groups.get(n.id)?.[0].id ?? n.id;
  for (const n of list) { const k = key(n), p = pick.get(k); if (!p || n.createdAt > p.createdAt) pick.set(k, n) }
  const out: Note[] = [], done = new Set<string>();
  for (const n of list) { const k = key(n); if (!done.has(k)) { done.add(k); out.push(pick.get(k)!) } }
  return out;
}
