// Counts how the app was opened (Safari, Home Screen, or inside TikTok/Instagram) so we can see how many people install it.
// Each phone counts once a day per kind. Only totals reach the server: no account, idea or device id.
import { supabase } from "./cloud";
import { inAppBrowser } from "./inApp";

export function openKinds(standalone: boolean, inApp: boolean, seen: (k: string) => boolean, today: string): string[] {
  const where = standalone ? "home" : inApp ? "inapp" : "safari";
  const kinds: string[] = [];
  if (where !== "inapp" && !seen("first_" + where)) kinds.push("first_" + where);
  if (!seen(where + ":" + today)) kinds.push(where);
  return kinds;
}

export function countOpen() {
  if (!supabase) return;
  const standalone = matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
  const today = new Date().toISOString().slice(0, 10);
  const key = (k: string) => "pocket-counted-" + k;
  for (const kind of openKinds(standalone, !!inAppBrowser(navigator.userAgent), k => !!localStorage.getItem(key(k)), today)) {
    const mark = kind.startsWith("first_") ? kind : kind + ":" + today;
    supabase.rpc("count_open", { p_kind: kind }).then(({ error }) => { if (!error) localStorage.setItem(key(mark), "1") });
  }
}
