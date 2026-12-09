// The connection to Supabase (sign-in, database and file storage).
// The two settings below are public by design: Supabase's row-level security rules (supabase/schema.sql)
// are what stop anyone but you reading your notes. Real secrets (AI keys) never go in the app.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { RemoteError, type Remote, type RemoteNote, type RemoteTopic } from "./sync";

const URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const KEY = import.meta.env.VITE_SUPABASE_KEY as string | undefined;

export const cloudConfigured = !!(URL && KEY);
export const supabase: SupabaseClient | null = cloudConfigured
  ? createClient(URL!, KEY!, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } })
  : null;

const must = <T,>(r: { data: T; error: unknown }) => { if (r.error) throw r.error; return r.data };
const NOTE_COLS = "id,created_at,duration_ms,mime,size,topic_id,audio_path,recovered,transcript,title";

export function supabaseRemote(sb: SupabaseClient): Remote {
  return {
    async uploadAudio(path, blob, mime) { must(await sb.storage.from("audio").upload(path, blob, { contentType: mime, upsert: true })) },
    async upsertNotes(rows) { must(await sb.from("notes").upsert(rows)) },
    async upsertTopics(rows) { must(await sb.from("topics").upsert(rows)) },
    async deleteNotes(items) {
      const paths = items.map(i => i.path).filter((p): p is string => !!p);
      if (paths.length) must(await sb.storage.from("audio").remove(paths));
      must(await sb.from("notes").delete().in("id", items.map(i => i.id)));
    },
    async listNotes() { return must(await sb.from("notes").select(NOTE_COLS).order("created_at").limit(5000)) as RemoteNote[] },
    async listTopics() { return must(await sb.from("topics").select("id,name,created_at")) as RemoteTopic[] },
    // Step 3: the server function (supabase/functions/transcribe) writes the note out and saves it on the server.
    async transcribe(id) {
      const { data, error } = await sb.functions.invoke("transcribe", { body: { id } });
      if (!error) return data as { transcript: string; title: string };
      const res = (error as { context?: unknown }).context;
      if (!(res instanceof Response)) throw new RemoteError("Couldn't reach the server", 0); // no signal
      const body = await res.json().catch(() => null) as { error?: string; message?: string; retryAt?: number; permanent?: boolean } | null;
      throw new RemoteError(body?.error || body?.message || `Server said ${res.status}`, res.status, body?.retryAt, body?.permanent);
    }
  };
}

// Sign-in with a code sent by email. (Magic links open Safari, not the Home Screen app, so they don't work for Pocket.)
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
