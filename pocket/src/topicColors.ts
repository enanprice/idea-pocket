// Topic colours. Every topic gets one from a fixed palette (chosen to stay readable on the dark background):
//  - you can pick one yourself (Library › a topic › Colour);
//  - or, with "Colour topics by meaning" on in Settings, the AI picks by what the topic is about (gold for money,
//    violet for music…). With no AI key on the server yet, Twiceover guesses from the name with a small word list instead;
//  - otherwise each new topic takes the next unused colour.
// A subtopic is a lighter shade of its topic, so you can see which family it belongs to.
import { useEffect } from "react";
import { db, editTopic, type Topic } from "./db";
import { colourTopics } from "./cloud";
import { RemoteError } from "./sync";

export const PALETTE: Record<string, string> = {
  mint: "#5fd39a", violet: "#b48cff", coral: "#ff7a59", sky: "#4cc3ff", rose: "#ff5c8a", gold: "#f2c94c",
  teal: "#7be0d6", orchid: "#e59cff", blue: "#7d9bff", amber: "#ffa94d", sand: "#d8c3a5", slate: "#9fb3c8"
};
const ORDER = ["mint", "violet", "coral", "sky", "rose", "gold", "teal", "orchid", "blue", "amber", "sand", "slate"];
export const FLOATING = "#9fb0a8"; // ideas with no topic

// Mix a colour towards white (for subtopics).
export function lighten(hex: string, by = 0.35): string {
  const n = parseInt(hex.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255].map(v => Math.round(v + (255 - v) * by));
  return "#" + c.map(v => v.toString(16).padStart(2, "0")).join("");
}

// The colour of every topic, worked out once for a list of topics.
export function topicColours(topics: Topic[]): Map<string, string> {
  const out = new Map<string, string>();
  const mains = topics.filter(t => !t.parentId || !topics.some(p => p.id === t.parentId)).sort((a, b) => a.createdAt - b.createdAt);
  const used = new Set(mains.map(t => t.color).filter(Boolean));
  let next = 0;
  for (const t of mains) {
    if (t.color) { out.set(t.id, t.color); continue }
    let name = ORDER[next++ % ORDER.length];
    for (let k = 0; k < ORDER.length && used.has(PALETTE[name]); k++) name = ORDER[next++ % ORDER.length];
    used.add(PALETTE[name]); out.set(t.id, PALETTE[name]);
  }
  for (const t of topics) if (!out.has(t.id)) out.set(t.id, t.color || lighten(out.get(t.parentId!) || FLOATING));
  return out;
}

// The free guess, used when the AI is off: common words for common kinds of topic.
const WORDS: [string, RegExp][] = [
  ["gold", /money|business|financ|invest|startup|side ?hustle|sell|shop|work|career|job|price|budget/i],
  ["violet", /music|song|band|lyric|beat|album|guitar|piano|sing|dj|podcast/i],
  ["coral", /fit|gym|run|sport|health|train|workout|yoga|cycl|swim/i],
  ["sky", /travel|trip|holiday|journey|explor|abroad|flight|city|cities/i],
  ["amber", /food|cook|recipe|bak|kitchen|restaurant|café|cafe|coffee|eat/i],
  ["rose", /love|relationship|family|friend|dating|kids|parent|wedding|youtube|video|film|vlog|content/i],
  ["mint", /nature|garden|plant|outdoor|environment|climate|eco|green|farm/i],
  ["blue", /tech|app|code|software|\bai\b|web|game|gaming|product|robot/i],
  ["orchid", /art|design|draw|paint|photo|fashion|style|craft/i],
  ["sand", /writ|book|story|novel|poem|blog|journal|home|house|diy/i],
  ["teal", /learn|school|study|teach|course|uni|class|language|science/i]
];
export function guessColour(name: string): string | null {
  for (const [c, re] of WORDS) if (re.test(name)) return PALETTE[c];
  return null;
}

// Settings switch.
const KEY = "pocket-ai-colours";
export const COLOUR_EVENT = "pocket-colours-change";
export const aiColoursOn = () => localStorage.getItem(KEY) === "1";
export function setAiColours(on: boolean) { on ? localStorage.setItem(KEY, "1") : localStorage.removeItem(KEY); dispatchEvent(new Event(COLOUR_EVENT)) }

// Colour every main topic that you haven't coloured yourself. `all`: redo ones already coloured by meaning too.
// Returns how it was done: "ai", "guess" (AI is off or unreachable), or "none" (nothing to do).
export async function colourByMeaning(all = false): Promise<"ai" | "guess" | "none"> {
  const topics = await db.topics.toArray();
  const mains = topics.filter(t => !t.parentId && t.colorBy !== "you" && (all || !t.color));
  if (!mains.length) return "none";
  try {
    const got = await colourTopics(mains.map(t => ({ id: t.id, name: t.name, subs: topics.filter(s => s.parentId === t.id).map(s => s.name) })));
    for (const t of mains) if (got[t.id]) await editTopic(db, t.id, { color: got[t.id].color, colorBy: "ai" });
    return "ai";
  } catch (e) {
    if (!(e instanceof RemoteError) || (e.code !== "off" && e.status !== 0 && e.status !== 429 && e.status < 500)) throw e;
    for (const t of mains) { const c = guessColour(t.name); if (c) await editTopic(db, t.id, { color: c, colorBy: "guess" }) }
    return "guess";
  }
}

// While the switch is on, new topics get coloured by meaning shortly after they're made.
export function useAutoColours(topics: Topic[] | undefined) {
  const waiting = (topics || []).filter(t => !t.parentId && !t.color).map(t => t.id).join();
  useEffect(() => {
    if (!waiting || !aiColoursOn()) return;
    const t = setTimeout(() => { colourByMeaning().catch(() => {}) }, 1500);
    return () => clearTimeout(t);
  }, [waiting]);
}
