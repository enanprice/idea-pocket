// The connection to Supabase (sign-in, database and file storage).
// The two settings below are public by design: Supabase's row-level security rules (supabase/schema.sql)
// are what stop anyone but you reading your notes. Real secrets (AI keys) never go in the app.
import type { Plan } from "./expand";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { BASE_COLS, RemoteError, type Remote, type RemoteNote, type RemoteTopic } from "./sync";

const URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const KEY = import.meta.env.VITE_SUPABASE_KEY as string | undefined;

export const cloudConfigured = !!(URL && KEY);
export const supabase: SupabaseClient | null = cloudConfigured
  ? createClient(URL!, KEY!, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } })
  : null;

const must = <T,>(r: { data: T; error: unknown }) => { if (r.error) throw r.error; return r.data };
const NOTE_COLS = BASE_COLS.join(",");
const STEP5_COLS = "decision,decided_at,park_until,next_step,done_at,reply_to";
// "Column not found": the server's tables are from before step 5. Twiceover carries on with the basics.
const missingColumn = (e: unknown) => { const x = e as { code?: string; message?: string }; return x?.code === "PGRST204" || x?.code === "42703" || /column .* (does not exist|could not find)|could not find the .* column/i.test(x?.message || "") };
let step5Cols: boolean | undefined; // learnt on first use
let sizeCol: boolean | undefined;    // how important an idea is (the moons)
let topicCols: boolean | undefined;  // subtopics and colours (schema.sql run again after the redesign)

export function supabaseRemote(sb: SupabaseClient): Remote {
  return {
    async uploadAudio(path, blob, mime) {
      const r = await sb.storage.from("audio").upload(path, blob, { contentType: mime, upsert: true });
      // The upload rules (schema.sql) refuse once you've 100 MB backed up. Your own folder is the only other rule, and the app always uses it.
      if (r.error && /row-level security/i.test(r.error.message)) throw new Error("Your backup space is full (100 MB). New ideas stay safe on this phone");
      must(r);
    },
    async upsertNotes(rows) {
      if (step5Cols !== false) {
        const plain = () => rows.map(({ importance: _, ...r }) => r);
        let r = await sb.from("notes").upsert(sizeCol === false ? plain() : rows);
        if (r.error && missingColumn(r.error) && sizeCol !== false) { sizeCol = false; r = await sb.from("notes").upsert(plain()) }
        if (!r.error) { step5Cols = true; return }
        if (!missingColumn(r.error)) throw r.error;
        step5Cols = false;
      }
      const basic = rows.map(r => Object.fromEntries(BASE_COLS.map(k => [k, r[k]])));
      must(await sb.from("notes").upsert(basic));
      return { partial: true as const };
    },
    async upsertTopics(rows) {
      if (topicCols !== false) {
        const r = await sb.from("topics").upsert(rows);
        if (!r.error) { topicCols = true; return }
        if (!missingColumn(r.error)) throw r.error;
        topicCols = false;
      }
      must(await sb.from("topics").upsert(rows.map(({ id, name, created_at }) => ({ id, name, created_at }))));
    },
    async deleteTopics(ids) { must(await sb.from("topics").delete().in("id", ids)) },
    downloadAudio,
    async deleteNotes(items) {
      const paths = items.map(i => i.path).filter((p): p is string => !!p);
      if (paths.length) must(await sb.storage.from("audio").remove(paths));
      must(await sb.from("notes").delete().in("id", items.map(i => i.id)));
    },
    // In pages of 1000 (the server's most per request), so a big library comes down whole. Sync relies on this list
    // being complete: an idea missing from it is taken as deleted on another phone.
    async listNotes() {
      const page = async (cols: string) => {
        const out: RemoteNote[] = [];
        for (let from = 0; ; from += 1000) {
          const r = await sb.from("notes").select(cols).order("created_at").order("id").range(from, from + 999);
          if (r.error) return { error: r.error, out };
          out.push(...(r.data as unknown as RemoteNote[]));
          if (r.data.length < 1000) return { out };
        }
      };
      if (step5Cols !== false) {
        let r = await page(NOTE_COLS + "," + STEP5_COLS + (sizeCol === false ? "" : ",importance"));
        if (r.error && missingColumn(r.error) && sizeCol !== false) { sizeCol = false; r = await page(NOTE_COLS + "," + STEP5_COLS) }
        if (!r.error) { step5Cols = true; return r.out }
        if (!missingColumn(r.error)) throw r.error;
        step5Cols = false;
      }
      const r = await page(NOTE_COLS);
      if (r.error) throw r.error;
      return r.out;
    },
    async listTopics() {
      if (topicCols !== false) {
        const r = await sb.from("topics").select("id,name,created_at,parent_id,color");
        if (!r.error) { topicCols = true; return r.data as RemoteTopic[] }
        if (!missingColumn(r.error)) throw r.error;
        topicCols = false;
      }
      return must(await sb.from("topics").select("id,name,created_at")) as RemoteTopic[];
    },
    // Step 3: the server function (supabase/functions/transcribe) writes the note out and saves it on the server.
    async embed(ids) { return ((await callFunction(sb, { action: "embed", ids })) as { vectors?: Record<string, number[]> })?.vectors || {} },
    async transcribe(id, opts) { return callFunction(sb, { id, ...(opts?.title === false ? { title: false } : {}) }) as Promise<{ transcript: string; title: string }> }
  };
}

// Sign-in with a code sent by email. (Magic links open Safari, not the Home Screen app, so they don't work for Twiceover.)
export async function sendCode(email: string) {
  if (!supabase) throw new Error("Cloud backup isn't set up yet.");
  must(await supabase.auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: true } }));
}
export async function verifyCode(email: string, code: string) {
  if (!supabase) throw new Error("Cloud backup isn't set up yet.");
  must(await supabase.auth.verifyOtp({ email: email.trim(), token: code.replace(/\s/g, ""), type: "email" }));
}
export async function signOut() { await supabase?.auth.signOut() }
// Deletes your account and everything on the server. The caller then clears this phone.
export async function deleteAccount() {
  if (!supabase) throw new Error("Cloud backup isn't set up yet.");
  await callFunction(supabase, { action: "delete-account", confirm: "delete" });
  await supabase.auth.signOut({ scope: "local" }); // the account is gone, so there's no server session left to end
}

// Download a recording that came from the server (for notes this phone didn't record itself).
export async function downloadAudio(path: string): Promise<Blob> {
  if (!supabase) throw new Error("Cloud backup isn't set up yet.");
  return must(await supabase.storage.from("audio").download(path)) as Blob;
}

// Calls the server function and turns its errors into RemoteError (status 0 = no signal).
export async function callFunction(sb: SupabaseClient, body: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await sb.functions.invoke("transcribe", { body });
  if (!error) return data;
  const res = (error as { context?: unknown }).context;
  if (!(res instanceof Response)) throw new RemoteError("Couldn't reach the server", 0);
  const b = await res.json().catch(() => null) as { error?: string; message?: string; retryAt?: number; permanent?: boolean; code?: string } | null;
  throw new RemoteError(b?.error || b?.message || `Server said ${res.status}`, res.status, b?.retryAt, b?.permanent, b?.code);
}

// Step 5: ask Claude for one small first step for an idea (uses one of today's AI calls).
export async function suggestNextStep(id: string): Promise<string> {
  if (!supabase) throw new Error("Cloud backup isn't set up yet.");
  const r = await callFunction(supabase, { action: "next", id }) as { nextStep?: string };
  if (!r?.nextStep) throw new Error("No suggestion came back. Try again later.");
  return r.nextStep;
}

// Expanding an idea: two or three questions about it, then a plan from the answers. `not`: questions already asked.
export async function askAbout(id: string, not: string[]): Promise<string[]> {
  if (!supabase) throw new Error("Cloud backup isn't set up yet.");
  const r = await callFunction(supabase, { action: "ask", id, not }) as { questions?: string[] };
  if (!r?.questions?.length) throw new Error("No questions came back. Try again later.");
  return r.questions;
}
export async function planFor(id: string, answers: { q: string; a: string }[]): Promise<Plan> {
  if (!supabase) throw new Error("Cloud backup isn't set up yet.");
  const r = await callFunction(supabase, { action: "plan", id, answers }) as { plan?: Plan };
  if (!r?.plan) throw new Error("No plan came back. Try again later.");
  return r.plan;
}

// "Dig deeper": the AI searches the web about an idea (or about two linked ideas together). Takes a minute or two.
export async function researchIdea(id: string, withId?: string): Promise<unknown> {
  if (!supabase) throw new RemoteError("Digging deeper needs cloud backup switched on.", 0, undefined, true, "nocloud");
  const r = await callFunction(supabase, { action: "research", id, ...(withId ? { with: withId } : {}) }) as { report?: unknown };
  if (!r?.report) throw new Error("Nothing came back. Try again later.");
  return r.report;
}

// Is the server's AI switched on? Costs nothing: with no topics to colour, a server with a key just says "send some topics".
export async function aiIsOn(sb: SupabaseClient): Promise<boolean | undefined> {
  try { await callFunction(sb, { action: "colours", topics: [] }); return true }
  catch (e) { const x = e as RemoteError; return x.code === "off" ? false : x.status === 400 ? true : undefined } // undefined: couldn't tell
}

// Topic colours picked by what each topic is about.
export async function colourTopics(topics: { id: string; name: string; subs: string[] }[]): Promise<Record<string, { color: string; why: string }>> {
  if (!supabase) throw new RemoteError("No server", 0, undefined, true, "off");
  const r = await callFunction(supabase, { action: "colours", topics }) as { colours?: Record<string, { color: string; why: string }> };
  return r?.colours || {};
}
