// What the "transcribe" server function decides, kept apart from Supabase, OpenAI and Claude so it can be tested.
// index.ts plugs the real services in; src/transcribeServer.test.ts plugs in fakes.
//
// Order of checks: who you are → is it your note → is it already done → is it too long → have you hit today's limit
// → turn speech into text → make a title → save both on the note.
// Nothing here logs what you said.

export const MAX_MS = 180_000;        // the app stops recording at 3 minutes
export const GRACE_MS = 10_000;       // phones report lengths a little loosely
export const MAX_BYTES = 8_000_000;   // 3 minutes of phone audio is ~1-3 MB; this stops someone sending a long file

export type ServerNote = { id: string; duration_ms: number; size: number; mime: string; audio_path: string; transcript: string | null; title: string | null };
import type { Payload, Sub } from "./remind.ts";
export type Kind = "transcribe" | "ai" | "embed" | "push" | "research";

export type Deps = {
  userId: string | null;                                   // from the sign-in token; null = not signed in
  features: { openai: boolean; claude: boolean };          // which AI keys are set; without them Twiceover runs free (see OFF)
  limits: Record<Kind, number>;                            // per person, per day (UTC)
  getNote(id: string): Promise<ServerNote | null>;         // only finds your own notes (row-level security)
  takeQuota(kind: Kind, limit: number): Promise<boolean>;  // counts one use; false = today's limit is used up
  refundQuota(kind: Kind): Promise<void>;                  // gives one back when the AI service failed
  downloadAudio(path: string): Promise<Blob>;
  transcribe(audio: Blob, filename: string): Promise<string>;
  makeTitle(transcript: string): Promise<string | null>;
  getTexts(ids: string[]): Promise<{ id: string; title: string | null; transcript: string | null }[]>; // your own notes only
  embed(texts: string[]): Promise<number[][]>;             // step 6: a "meaning fingerprint" per text
  getReplies(id: string): Promise<string[]>;               // words of the idea's voice replies (step 5), oldest first
  makeNextStep(idea: Idea): Promise<string | null>;
  askQuestions(idea: Idea, not: string[]): Promise<unknown>; // not: questions already asked
  makePlan(idea: Idea, answers: Answer[]): Promise<unknown>;
  save(id: string, transcript: string, title: string): Promise<void>;
  // the redesign: "Dig deeper" (Claude searches the web and reads sources) and topic colours chosen by meaning
  research(input: ResearchInput): Promise<unknown>;        // returns the report before cleanReport() checks it
  pickColours(topics: { id: string; name: string; subs: string[] }[]): Promise<{ id: string; colour: string; why: string }[]>;
  // step 7: notifications
  pushPublicKey(): Promise<string>;                        // the public half of the server's notification key
  mySubs(): Promise<Sub[]>;                                // phones you've turned reminders on for
  sendPush(sub: Sub, p: Payload): Promise<"ok" | "gone">;
  dropSub(endpoint: string): Promise<void>;
  deleteAccount(): Promise<void>;                          // your recordings, then your account (every table empties with it)
};

export type Reply = { status: number; body: Record<string, unknown> };

export const extFor = (mime: string) => (mime.includes("mp4") ? "m4a" : mime.includes("webm") ? "webm" : mime.includes("ogg") ? "ogg" : mime.includes("wav") ? "wav" : "m4a");

// Midnight UTC tonight, when the daily counts start again.
export const nextReset = (now = Date.now()) => { const d = new Date(now); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) };

// If Claude can't make a title (limit hit, outage), use the first few words.
export function wordsTitle(text: string, n = 6) {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (!words.length) return "Nothing heard";
  const t = words.slice(0, n).join(" ").replace(/[.,;:!?-]+$/, "");
  return (t.charAt(0).toUpperCase() + t.slice(1) + (words.length > n ? "…" : "")).slice(0, 70);
}

// Tidy whatever comes back from Claude: one line, no wrapping quotes, not too long.
export function cleanTitle(t: unknown): string | null {
  if (typeof t !== "string") return null;
  const s = t.replace(/\s+/g, " ").trim().replace(/^["'“‘]+|["'”’]+$/g, "").replace(/\.$/, "").trim();
  return s ? s.slice(0, 70) : null;
}

// Error text that's safe to send back and to log: the service's own message, never the transcript.
export const safeMessage = (e: unknown) => String((e as { message?: string })?.message || e).slice(0, 200);

// No AI key yet: a clear "switched off" answer (code "off"), before anything is counted, so the app stops asking.
export const OFF = {
  openai: { status: 503, body: { code: "off", error: "AI writing-out is switched off (no OpenAI key yet)." } },
  claude: { status: 503, body: { code: "off", error: "Suggestions are switched off (no Anthropic key yet)." } },
  expand: { status: 503, body: { code: "off", error: "Questions and plans aren't switched on yet. Nothing was used." } },
  research: { status: 503, body: { code: "off", error: "Digging deeper needs the Anthropic key on your server. Nothing was used." } }
} as const;

export async function handle(body: unknown, deps: Deps): Promise<Reply> {
  if (!deps.userId) return { status: 401, body: { error: "Please sign in again." } };
  const b = (body || {}) as { id?: unknown; ids?: unknown; action?: unknown; title?: unknown };
  if (b.action === "status") return { status: 200, body: { ...deps.features } };
  if (b.action === "embed") return deps.features.openai ? embedMany(b.ids, deps) : { ...OFF.openai };
  if (b.action === "pushkey") {
    try { return { status: 200, body: { publicKey: await deps.pushPublicKey() } } }
    catch (e) { return { status: 502, body: { error: "Couldn't set up notifications: " + safeMessage(e) } } }
  }
  if (b.action === "testpush") return testPush(deps);
  if (b.action === "delete-account") {
    if ((b as { confirm?: unknown }).confirm !== "delete") return { status: 400, body: { error: "Not confirmed." } }; // never by accident
    try { await deps.deleteAccount(); return { status: 200, body: { deleted: true } } }
    catch (e) { return { status: 502, body: { error: "Couldn't delete everything: " + safeMessage(e) + ". Try again." } } }
  }
  if (b.action === "colours") return deps.features.claude ? colours((b as { topics?: unknown }).topics, deps) : { ...OFF.claude };
  const id = b.id;
  if (typeof id !== "string" || !id || id.length > 100) return { status: 400, body: { error: "Which note? (missing id)" } };

  const note = await deps.getNote(id);
  if (!note) return { status: 404, body: { error: "That note isn't on the server yet." } };
  if (b.action === "next") return deps.features.claude ? nextStep(note, deps) : { ...OFF.claude };
  if (b.action === "ask" || b.action === "plan") return deps.features.claude ? expand(note, b, deps) : { ...OFF.expand };
  if (b.action === "research") return deps.features.claude ? research(note, (b as { with?: unknown }).with, deps) : { ...OFF.research };
  const wantTitle = b.title !== false; // voice replies don't need one
  if (note.transcript !== null && note.title) return { status: 200, body: { transcript: note.transcript, title: note.title } }; // already done: free

  if (!deps.features.openai) return { ...OFF.openai };
  if (note.duration_ms > MAX_MS + GRACE_MS || note.size > MAX_BYTES)
    return { status: 413, body: { error: "Too long to write out (the limit is 3 minutes).", permanent: true } };

  if (!(await deps.takeQuota("transcribe", deps.limits.transcribe)))
    return { status: 429, body: { error: `Today's limit of ${deps.limits.transcribe} transcriptions is used up.`, retryAt: nextReset() } };

  let transcript: string;
  try {
    const audio = await deps.downloadAudio(note.audio_path);
    transcript = (await deps.transcribe(audio, `note.${extFor(note.mime)}`)).trim();
  } catch (e) {
    await deps.refundQuota("transcribe").catch(() => {});
    return { status: 502, body: { error: "Transcription failed: " + safeMessage(e) } };
  }

  let title = wordsTitle(transcript);
  if (wantTitle && transcript && deps.features.claude && (await deps.takeQuota("ai", deps.limits.ai))) {
    try { title = cleanTitle(await deps.makeTitle(transcript)) || title }
    catch { await deps.refundQuota("ai").catch(() => {}) } // keep the first-words title; the note is still useful
  }

  await deps.save(id, transcript, title);
  return { status: 200, body: { transcript, title } };
}

// Step 5: one small first step for an idea you've decided to do. Uses one AI call; saves nothing (the phone does).
export const MAX_CONTEXT = 6000; // characters of what you said sent to Claude, so one call stays small
export type Idea = { title: string; said: string; replies: string[] };
async function gather(note: ServerNote, deps: Deps, skip: (reply: string) => boolean = () => false): Promise<Idea> {
  const replies = (await deps.getReplies(note.id).catch(() => [])).filter(r => r && !skip(r));
  let room = MAX_CONTEXT;
  const said = note.transcript!.slice(0, room); room -= said.length;
  const kept: string[] = [];
  for (const r of replies) { if (room <= 0) break; kept.push(r.slice(0, room)); room -= r.length }
  return { title: note.title || wordsTitle(note.transcript!), said, replies: kept };
}
async function nextStep(note: ServerNote, deps: Deps): Promise<Reply> {
  if (!note.transcript) return { status: 409, body: { error: "This idea hasn't been written out yet. Try again once it has words." } };
  if (!(await deps.takeQuota("ai", deps.limits.ai)))
    return { status: 429, body: { error: `Today's limit of ${deps.limits.ai} AI calls is used up.`, retryAt: nextReset() } };
  try {
    const step = cleanStep(await deps.makeNextStep(await gather(note, deps)));
    if (!step) throw new Error("no suggestion came back");
    return { status: 200, body: { nextStep: step } };
  } catch (e) {
    await deps.refundQuota("ai").catch(() => {});
    return { status: 502, body: { error: "Couldn't get a suggestion: " + safeMessage(e) } };
  }
}

// Expanding an idea: "ask" gives two or three questions about it, "plan" turns the answers into a short plan.
// One AI call each, no web search. Nothing is saved here; the phone keeps both.
export type Answer = { q: string; a: string };
export type Plan = { what: string; steps: string[]; sink: string; check: string };
async function expand(note: ServerNote, b: { action?: unknown; not?: unknown; answers?: unknown }, deps: Deps): Promise<Reply> {
  if (!note.transcript) return { status: 409, body: { error: "This needs the idea written out first. Try again once it has words." } };
  const answers = arr(b.answers, 3).map(x => ({ q: str(x?.q, 200), a: str(x?.a, 1000) })).filter(x => x.q && x.a);
  if (b.action === "plan" && !answers.length) return { status: 400, body: { error: "Answer at least one question first." } };
  const not = (Array.isArray(b.not) ? b.not : []).slice(0, 3).map(q => str(q, 200)).filter(Boolean);
  if (!(await deps.takeQuota("ai", deps.limits.ai)))
    return { status: 429, body: { error: "That's all the AI help for today. Your idea and answers are kept.", retryAt: nextReset() } };
  try {
    if (b.action === "ask") {
      const questions = cleanQuestions(await deps.askQuestions(await gather(note, deps), not));
      if (!questions.length) throw new Error("no questions came back");
      return { status: 200, body: { questions } };
    }
    // the answers may already be backed up as an add-on: don't send them twice
    const plan = cleanPlan(await deps.makePlan(await gather(note, deps, r => r.startsWith(answers[0].q)), answers));
    if (!plan) throw new Error("no plan came back");
    return { status: 200, body: { plan } };
  } catch (e) {
    await deps.refundQuota("ai").catch(() => {});
    return { status: 502, body: { error: (b.action === "ask" ? "Couldn't think of questions: " : "Couldn't write the plan: ") + safeMessage(e) } };
  }
}
export const cleanQuestions = (raw: unknown) => [...new Set((Array.isArray(raw) ? raw : []).map(q => str(q, 200)).filter(Boolean))].slice(0, 3);
export function cleanPlan(raw: unknown): Plan | null {
  const p = (raw || {}) as Record<string, unknown>;
  const plan = { what: str(p.what, 500), steps: (Array.isArray(p.steps) ? p.steps : []).map(x => str(x, 240)).filter(Boolean).slice(0, 3), sink: str(p.sink, 300), check: str(p.check, 300) };
  return plan.what && plan.steps.length ? plan : null;
}

export function cleanStep(t: unknown): string | null {
  if (typeof t !== "string") return null;
  const s = t.replace(/\s+/g, " ").trim().replace(/^["'“‘-]+|["'”’]+$/g, "").trim();
  return s ? s.slice(0, 200) : null;
}

// Step 6: fingerprints for spotting ideas you keep coming back to. Up to 50 notes per call; one call counts once.
// Nothing is saved here: the phone keeps the fingerprints and does the comparing (so it works offline).
export const MAX_EMBED = 50, EMBED_CHARS = 4000;
export const embedText = (n: { title: string | null; transcript: string | null }) =>
  ((n.title ? n.title + ". " : "") + (n.transcript || "")).replace(/\s+/g, " ").trim().slice(0, EMBED_CHARS);
const round = (x: number) => Math.round(x * 1e4) / 1e4; // 4 decimals is plenty, and keeps the reply small

async function embedMany(rawIds: unknown, deps: Deps): Promise<Reply> {
  if (!Array.isArray(rawIds) || !rawIds.length || rawIds.length > MAX_EMBED || !rawIds.every(x => typeof x === "string" && x.length <= 100))
    return { status: 400, body: { error: `Send between 1 and ${MAX_EMBED} note ids.` } };
  const notes = (await deps.getTexts(rawIds as string[])).filter(n => (n.transcript || "").trim());
  if (!notes.length) return { status: 200, body: { vectors: {} } };
  if (!(await deps.takeQuota("embed", deps.limits.embed)))
    return { status: 429, body: { error: "Today's limit for spotting repeats is used up.", retryAt: nextReset() } };
  try {
    const vs = await deps.embed(notes.map(embedText));
    if (vs.length !== notes.length) throw new Error("the fingerprints didn't match the notes");
    return { status: 200, body: { vectors: Object.fromEntries(notes.map((n, i) => [n.id, vs[i].map(round)])) } };
  } catch (e) {
    await deps.refundQuota("embed").catch(() => {});
    return { status: 502, body: { error: "Couldn't compare ideas: " + safeMessage(e) } };
  }
}

// Step 7: "Send a test" in Settings. Limited per day so it can't be used to spam your own phone.
async function testPush(deps: Deps): Promise<Reply> {
  const subs = await deps.mySubs();
  if (!subs.length) return { status: 409, body: { error: "No phone has reminders turned on yet." } };
  if (!(await deps.takeQuota("push", deps.limits.push))) return { status: 429, body: { error: "That's enough tests for today.", retryAt: nextReset() } };
  let sent = 0, gone = 0;
  for (const sub of subs) {
    try {
      if ((await deps.sendPush(sub, { title: "Twiceover reminders work", body: "This is what your daily nudge will look like.", tab: "review" })) === "gone") { gone++; await deps.dropSub(sub.endpoint) }
      else sent++;
    } catch (e) { return { status: 502, body: { error: "Couldn't send: " + safeMessage(e) } } }
  }
  return { status: 200, body: { sent, gone } };
}

// ---------- the redesign ----------

// Topic colours. The AI picks from these by name, so every colour stays readable on the dark background.
// (The app has the same list in src/topicColors.ts; a test checks they match.)
export const PALETTE: Record<string, string> = {
  mint: "#7fbf98", violet: "#a993d6", coral: "#d98a6c", sky: "#7fb2d0", rose: "#cf8297", gold: "#d4b264",
  teal: "#86c2b8", orchid: "#c49ac9", blue: "#8b9fd4", amber: "#d6a066", sand: "#c8b79c", slate: "#9aa8b6"
};
export const MAX_TOPICS = 40;
async function colours(raw: unknown, deps: Deps): Promise<Reply> {
  if (!Array.isArray(raw) || !raw.length || raw.length > MAX_TOPICS) return { status: 400, body: { error: `Send between 1 and ${MAX_TOPICS} topics.` } };
  const topics = raw.map(t => t as { id?: unknown; name?: unknown; subs?: unknown }).filter(t => typeof t.id === "string" && typeof t.name === "string" && t.id.length <= 100)
    .map(t => ({ id: t.id as string, name: (t.name as string).slice(0, 40), subs: Array.isArray(t.subs) ? t.subs.filter((x): x is string => typeof x === "string").slice(0, 12).map(x => x.slice(0, 40)) : [] }));
  if (!topics.length) return { status: 400, body: { error: "No topics to colour." } };
  if (!(await deps.takeQuota("ai", deps.limits.ai))) return { status: 429, body: { error: `Today's limit of ${deps.limits.ai} AI calls is used up.`, retryAt: nextReset() } };
  try {
    const ids = new Set(topics.map(t => t.id)), out: Record<string, { color: string; why: string }> = {};
    for (const p of await deps.pickColours(topics)) {
      if (!ids.has(p.id) || !PALETTE[p.colour]) continue;
      out[p.id] = { color: PALETTE[p.colour], why: String(p.why || "").replace(/\s+/g, " ").trim().slice(0, 80) };
    }
    if (!Object.keys(out).length) throw new Error("no colours came back");
    return { status: 200, body: { colours: out } };
  } catch (e) {
    await deps.refundQuota("ai").catch(() => {});
    return { status: 502, body: { error: "Couldn't pick colours: " + safeMessage(e) } };
  }
}

// "Dig deeper": Claude searches the web and reads what it finds about an idea (or about two linked ideas together),
// then writes it up as findings with sources, real numbers for charts, directions and risks. Several searches per run,
// so it has its own, smaller daily limit. Nothing is saved on the server; the phone keeps the report.
export type ResearchInput = { ideas: { title: string; said: string; addOns: string[] }[] };
export const RESEARCH_CONTEXT = 8000;
async function research(note: ServerNote, withId: unknown, deps: Deps): Promise<Reply> {
  const notes = [note];
  if (withId !== undefined) {
    if (typeof withId !== "string" || !withId || withId.length > 100 || withId === note.id) return { status: 400, body: { error: "Which second idea? (bad id)" } };
    const other = await deps.getNote(withId);
    if (!other) return { status: 404, body: { error: "The other idea isn't on the server yet." } };
    notes.push(other);
  }
  if (notes.some(n => !n.transcript)) return { status: 409, body: { error: "This needs the idea written out first. Try again once it has words." } };
  if (!(await deps.takeQuota("research", deps.limits.research)))
    return { status: 429, body: { error: `Today's limit of ${deps.limits.research} deep dives is used up.`, retryAt: nextReset() } };
  try {
    let room = RESEARCH_CONTEXT;
    const ideas: ResearchInput["ideas"] = [];
    for (const n of notes) {
      const said = n.transcript!.slice(0, Math.max(500, room / notes.length)); room -= said.length;
      const addOns: string[] = [];
      for (const r of (await deps.getReplies(n.id).catch(() => [])).filter(Boolean)) { if (room <= 0) break; addOns.push(r.slice(0, room)); room -= r.length }
      ideas.push({ title: n.title || wordsTitle(n.transcript!), said, addOns });
    }
    const report = cleanReport(await deps.research({ ideas }));
    if (!report) throw new Error("the research came back empty");
    return { status: 200, body: { report } };
  } catch (e) {
    await deps.refundQuota("research").catch(() => {});
    return { status: 502, body: { error: "Couldn't finish digging: " + safeMessage(e) } };
  }
}

// The report, checked: plain strings of sensible length, real numbers only, sources that are web links,
// and every "source" number pointing at one of them (0 = no source). Anything that doesn't fit is dropped, not guessed.
export type Report = {
  summary: string;
  found: { point: string; source: number }[];
  similar: { name: string; what: string; source: number }[];
  numbers: { title: string; unit: string; kind: "bar" | "line"; points: { label: string; value: number }[]; note: string; source: number }[];
  directions: { title: string; why: string; first_step: string }[];
  risks: { risk: string; check: string }[];
  questions: string[];
  sources: { title: string; url: string }[];
};
const str = (x: unknown, max: number) => (typeof x === "string" ? x.replace(/\s+/g, " ").trim().slice(0, max) : "");
const arr = (x: unknown, max: number) => (Array.isArray(x) ? x.slice(0, max) : []) as Record<string, unknown>[];
export function cleanReport(raw: unknown): Report | null {
  const r = (raw || {}) as Record<string, unknown>;
  const sources = arr(r.sources, 20).map(s => ({ title: str(s.title, 140), url: str(s.url, 500) })).filter(s => /^https?:\/\/[^\s]+$/i.test(s.url));
  const src = (x: unknown) => (Number.isInteger(x) && (x as number) >= 1 && (x as number) <= sources.length ? (x as number) : 0);
  const report: Report = {
    summary: str(r.summary, 700),
    found: arr(r.found, 10).map(f => ({ point: str(f.point, 400), source: src(f.source) })).filter(f => f.point),
    similar: arr(r.similar, 8).map(f => ({ name: str(f.name, 80), what: str(f.what, 300), source: src(f.source) })).filter(f => f.name && f.what),
    numbers: arr(r.numbers, 4).map(c => ({
      title: str(c.title, 120), unit: str(c.unit, 30), kind: c.kind === "line" ? "line" as const : "bar" as const, note: str(c.note, 240), source: src(c.source),
      points: arr(c.points, 12).map(p => ({ label: str(p.label, 40), value: Number(p.value) })).filter(p => p.label && Number.isFinite(p.value))
    })).filter(c => c.title && c.points.length >= 2 && c.source > 0), // a chart without a source isn't shown
    directions: arr(r.directions, 5).map(d => ({ title: str(d.title, 100), why: str(d.why, 400), first_step: str(d.first_step, 200) })).filter(d => d.title && d.why),
    risks: arr(r.risks, 6).map(k => ({ risk: str(k.risk, 300), check: str(k.check, 300) })).filter(k => k.risk),
    questions: (Array.isArray(r.questions) ? r.questions : []).slice(0, 6).map(q => str(q, 200)).filter(Boolean),
    sources
  };
  return report.summary || report.found.length ? report : null;
}
