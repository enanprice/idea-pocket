// The connection to Supabase (sign-in, database and file storage).
// The two settings below are public by design: Supabase's row-level security rules (supabase/schema.sql)
// are what stop anyone but you reading your notes. Real secrets (AI keys) never go in the app.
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

export function supabaseRemote(sb: SupabaseClient): Remote {
  return {
    async uploadAudio(path, blob, mime) { must(await sb.storage.from("audio").upload(path, blob, { contentType: mime, upsert: true })) },
    async upsertNotes(rows) {
      if (step5Cols !== false) {
        const r = await sb.from("notes").upsert(rows);
        if (!r.error) { step5Cols = true; return }
        if (!missingColumn(r.error)) throw r.error;
        step5Cols = false;
      }
      const basic = rows.map(r => Object.fromEntries(BASE_COLS.map(k => [k, r[k]])));
      must(await sb.from("notes").upsert(basic));
      return { partial: true as const };
    },
    async upsertTopics(rows) { must(await sb.from("topics").upsert(rows)) },
    async deleteNotes(items) {
      const paths = items.map(i => i.path).filter((p): p is string => !!p);
      if (paths.length) must(await sb.storage.from("audio").remove(paths));
      must(await sb.from("notes").delete().in("id", items.map(i => i.id)));
    },
    async listNotes() {
      if (step5Cols !== false) {
        const r = await sb.from("notes").select(NOTE_COLS + "," + STEP5_COLS).order("created_at").limit(5000);
        if (!r.error) { step5Cols = true; return r.data as unknown as RemoteNote[] }
        if (!missingColumn(r.error)) throw r.error;
        step5Cols = false;
      }
      return must(await sb.from("notes").select(NOTE_COLS).order("created_at").limit(5000)) as unknown as RemoteNote[];
    },
    async listTopics() { return must(await sb.from("topics").select("id,name,created_at")) as RemoteTopic[] },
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
