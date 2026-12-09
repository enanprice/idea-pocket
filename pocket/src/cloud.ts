// The connection to Supabase (sign-in, database and file storage).
// The two settings below are public by design: Supabase's row-level security rules (supabase/schema.sql)
// are what stop anyone but you reading your notes. Real secrets (AI keys) never go in the app.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Remote, RemoteNote, RemoteTopic } from "./sync";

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
    async listTopics() { return must(await sb.from("topics").select("id,name,created_at")) as RemoteTopic[] }
  };
}

// Sign-in by email. See verifyLink below for why the person pastes the link instead of tapping it.
export async function sendCode(email: string) {
  if (!supabase) throw new Error("Cloud backup isn't set up yet.");
  must(await supabase.auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: true } }));
}
export async function verifyCode(email: string, code: string) {
  if (!supabase) throw new Error("Cloud backup isn't set up yet.");
  must(await supabase.auth.verifyOtp({ email: email.trim(), token: code.replace(/\s/g, ""), type: "email" }));
}
// Supabase's free plan can't put a code in the email, only a sign-in link. Tapping that link opens Safari, not the
// Home Screen app, so instead the person copies the link from the email and pastes it into Pocket. The link carries a
// one-time token; we verify it here, inside the app, so the session lands where Pocket can use it.
export function tokenFromLink(pasted: string): { tokenHash: string; type: "email" | "magiclink" | "signup" } | null {
  const text = pasted.trim();
  const m = text.match(/[?&#]token(?:_hash)?=([^&#\s]+)/);
  if (!m) return null;
  const t = text.match(/[?&#]type=([a-z]+)/)?.[1];
  const type = t === "signup" || t === "magiclink" ? t : "email";
  return { tokenHash: decodeURIComponent(m[1]), type };
}
export async function verifyLink(pasted: string) {
  if (!supabase) throw new Error("Cloud backup isn't set up yet.");
  const parsed = tokenFromLink(pasted);
  if (!parsed) throw new Error("That doesn't look like the sign-in link from the email. Copy the whole link and paste it here.");
  must(await supabase.auth.verifyOtp({ token_hash: parsed.tokenHash, type: parsed.type }));
}
export async function signOut() { await supabase?.auth.signOut() }

// Download a recording that came from the server (for notes this phone didn't record itself).
export async function downloadAudio(path: string): Promise<Blob> {
  if (!supabase) throw new Error("Cloud backup isn't set up yet.");
  return must(await supabase.storage.from("audio").download(path)) as Blob;
}
