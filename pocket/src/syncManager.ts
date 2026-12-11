// Decides WHEN to sync, and keeps the latest sync status for the screens to show.
// iPhones don't let web apps sync in the background, so Twiceover syncs whenever it can while it's open:
// on opening, when signal comes back, when you return to the app, after each recording, every few minutes, and on "Sync now".
import { useSyncExternalStore } from "react";
import { db } from "./db";
import { cloudConfigured, supabase, supabaseRemote } from "./cloud";
import { singleFlight, syncOnce, type SyncResult } from "./sync";

export type SyncState = { configured: boolean; signedIn: boolean; email?: string; running: boolean; lastSync?: number; lastError?: string; last?: SyncResult };
let state: SyncState = { configured: cloudConfigured, signedIn: false, running: false };
const listeners = new Set<() => void>();
const set = (p: Partial<SyncState>) => { state = { ...state, ...p }; listeners.forEach(l => l()) };
export const useSyncState = () => useSyncExternalStore(cb => { listeners.add(cb); return () => listeners.delete(cb) }, () => state);

const LAST = "pocket-last-sync";
state.lastSync = Number(localStorage.getItem(LAST)) || undefined;

const run = singleFlight(async (force: boolean) => {
  if (!supabase || !navigator.onLine) return;
  const user = (await supabase.auth.getSession()).data.session?.user;
  if (!user) return;
  set({ running: true });
  try {
    const r = await syncOnce(db, supabaseRemote(supabase), user.id, { force });
    const now = Date.now(); localStorage.setItem(LAST, String(now));
    set({ last: r, lastSync: now, lastError: r.error });
  } catch (e) {
    set({ lastError: (e as Error)?.message || String(e) });
  } finally { set({ running: false }) }
});

export const requestSync = (force = false) => run(force).catch(() => {});

let started = false;
export function startSync() {
  if (started || !supabase) return; started = true;
  supabase.auth.getSession().then(({ data }) => {
    set({ signedIn: !!data.session, email: data.session?.user.email });
    requestSync();
  });
  supabase.auth.onAuthStateChange((event, session) => {
    set({ signedIn: !!session, email: session?.user.email });
    if (event === "SIGNED_IN") requestSync(true);
  });
  addEventListener("online", () => requestSync(true));
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") requestSync() });
  setInterval(() => { if (document.visibilityState === "visible") requestSync() }, 5 * 60e3);
}
