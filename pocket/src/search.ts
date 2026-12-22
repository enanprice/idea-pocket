// Offline search over your notes. Everything is on the phone, so it's plain text matching, instantly, with no signal.
//
// How it matches: every word you type must appear somewhere in the note (its title, what you said, its topic, or the
// old app's summary, the first step, or your voice replies). Word starts count ("brew" finds "brewing"), case and accents don't matter ("cafe" finds "café").
// Title hits rank above hits buried in the transcript; newer notes win ties.
import { displayTitle, type Note } from "./db";

export const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
export const terms = (q: string) => fold(q).split(/[^\p{L}\p{N}']+/u).map(t => t.replace(/^'+|'+$/g, "")).filter(Boolean);

export type Hit = { note: Note; score: number; snippet?: string };

// Matches at the start of a word only, so "art" doesn't find "start".
const wordStart = (hay: string, t: string) => {
  let i = hay.indexOf(t);
  while (i !== -1) { if (i === 0 || !/[\p{L}\p{N}]/u.test(hay[i - 1])) return i; i = hay.indexOf(t, i + 1) }
  return -1;
};

// A short piece of what you said around the first match, so you can see why it came up without the whole transcript.
export function snippet(text: string, ts: string[], radius = 60): string | undefined {
  const f = fold(text);
  let at = -1;
  for (const t of ts) { const i = wordStart(f, t); if (i !== -1 && (at === -1 || i < at)) at = i }
  if (at === -1) return undefined;
  // fold() can change length for a few characters; it's close enough to cut a preview
  let start = Math.max(0, at - radius), end = Math.min(text.length, at + radius * 1.6);
  if (start > 0) start = text.indexOf(" ", start) + 1 || start;
  if (end < text.length) end = text.lastIndexOf(" ", end) > at ? text.lastIndexOf(" ", end) : end;
  return (start > 0 ? "…" : "") + text.slice(start, end).trim() + (end < text.length ? "…" : "");
}

export function search(notes: Note[], q: string, topicName: (id: string | null) => string, extra: (n: Note) => string = () => ""): Hit[] {
  const ts = terms(q);
  if (!ts.length) return notes.map(note => ({ note, score: 0 }));
  const hits: Hit[] = [];
  for (const note of notes) {
    const title = fold(displayTitle(note)), said = fold(note.transcript || ""), topic = fold(topicName(note.topicId));
    const more = fold([note.idea, note.why, note.nextStep, extra(note)].filter(Boolean).join(" ")); // old summary, first step, replies
    let score = 0, inSaid = false, ok = true;
    for (const t of ts) {
      if (wordStart(title, t) !== -1) score += 3;
      else if (wordStart(said, t) !== -1) { score += 1; inSaid = true }
      else if (wordStart(more, t) !== -1) score += 1;
      else if (wordStart(topic, t) !== -1) score += 0.5; // only its topic matches: last ("bus" shouldn't lead with everything in Business)
      else { ok = false; break }
    }
    if (ok) hits.push({ note, score, snippet: inSaid && note.transcript ? snippet(note.transcript, ts) : undefined });
  }
  return hits.sort((a, b) => b.score - a.score || b.note.createdAt - a.note.createdAt);
}

// Wraps matched word-starts in <mark>, for highlighting. Returns pieces so React can render them safely.
export function highlight(text: string, ts: string[]): { text: string; hit: boolean }[] {
  if (!ts.length) return [{ text, hit: false }];
  const f = fold(text);
  if (f.length !== text.length) return [{ text, hit: false }]; // rare characters that change length: skip highlighting
  const marks = new Array(text.length).fill(false);
  for (const t of ts) {
    for (let i = f.indexOf(t); i !== -1; i = f.indexOf(t, i + 1))
      if (i === 0 || !/[\p{L}\p{N}]/u.test(f[i - 1])) for (let k = i; k < i + t.length; k++) marks[k] = true;
  }
  const out: { text: string; hit: boolean }[] = [];
  for (let i = 0; i < text.length; i++) {
    const last = out[out.length - 1];
    if (last && last.hit === marks[i]) last.text += text[i]; else out.push({ text: text[i], hit: marks[i] });
  }
  return out;
}
