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
export type Kind = "transcribe" | "ai" | "embed" | "push";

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
  makeNextStep(idea: { title: string; said: string; replies: string[] }): Promise<string | null>;
  save(id: string, transcript: string, title: string): Promise<void>;
  // step 7: notifications
  pushPublicKey(): Promise<string>;                        // the public half of the server's notification key
  mySubs(): Promise<Sub[]>;                                // phones you've turned reminders on for
  sendPush(sub: Sub, p: Payload): Promise<"ok" | "gone">;
  dropSub(endpoint: string): Promise<void>;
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
  claude: { status: 503, body: { code: "off", error: "Suggestions are switched off (no Anthropic key yet)." } }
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
  const id = b.id;
  if (typeof id !== "string" || !id || id.length > 100) return { status: 400, body: { error: "Which note? (missing id)" } };

  const note = await deps.getNote(id);
  if (!note) return { status: 404, body: { error: "That note isn't on the server yet." } };
  if (b.action === "next") return deps.features.claude ? nextStep(note, deps) : { ...OFF.claude };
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
async function nextStep(note: ServerNote, deps: Deps): Promise<Reply> {
  if (!note.transcript) return { status: 409, body: { error: "This idea hasn't been written out yet. Try again once it has words." } };
  if (!(await deps.takeQuota("ai", deps.limits.ai)))
    return { status: 429, body: { error: `Today's limit of ${deps.limits.ai} AI calls is used up.`, retryAt: nextReset() } };
  try {
    const replies = (await deps.getReplies(note.id).catch(() => [])).filter(Boolean);
    let room = MAX_CONTEXT;
    const said = note.transcript.slice(0, room); room -= said.length;
    const kept: string[] = [];
    for (const r of replies) { if (room <= 0) break; kept.push(r.slice(0, room)); room -= r.length }
    const step = cleanStep(await deps.makeNextStep({ title: note.title || wordsTitle(note.transcript), said, replies: kept }));
    if (!step) throw new Error("no suggestion came back");
    return { status: 200, body: { nextStep: step } };
  } catch (e) {
    await deps.refundQuota("ai").catch(() => {});
    return { status: 502, body: { error: "Couldn't get a suggestion: " + safeMessage(e) } };
  }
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
