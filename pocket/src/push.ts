// Step 7: turning the daily nudge on and off on this phone.
// The phone asks permission, gets a notification "address" from Apple/Google, and saves it (with your chosen hour and
// time zone) in your Supabase. The server sends at most one nudge a day to it. Nothing here runs in the background.
import { callFunction, supabase } from "./cloud";

export type RemindPrefs = { on: boolean; hour: number };
const KEY = "pocket-remind";
export const loadPrefs = (): RemindPrefs => { try { return { on: false, hour: 9, ...JSON.parse(localStorage.getItem(KEY) || "{}") } } catch { return { on: false, hour: 9 } } };
const savePrefs = (p: RemindPrefs) => localStorage.setItem(KEY, JSON.stringify(p));

export const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
export const isStandalone = () => matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
export const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const tz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" } catch { return "UTC" } };

function bytes(b64url: string) {
  const s = atob(b64url.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64url.length + 3) % 4));
  return Uint8Array.from(s, c => c.charCodeAt(0));
}
const same = (a: ArrayBuffer | null | undefined, b: Uint8Array) => !!a && a.byteLength === b.length && new Uint8Array(a).every((x, i) => x === b[i]);
const friendly = (m: string) => (/push_subs|server_config|schema cache/i.test(m) ? "Run supabase/schema.sql again in Supabase first, then try again." : m);

// Must be called straight from a tap: iPhone only shows the permission question in response to one.
export async function turnOn(hour: number) {
  if (!pushSupported()) throw new Error("This browser can't show notifications.");
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error(perm === "denied" ? "Notifications are blocked for Twiceover. Allow them in the iPhone's Settings › Notifications › Twiceover, then try again." : "Twiceover wasn't allowed to send notifications.");
  if (!supabase) throw new Error("Cloud backup isn't set up yet.");
  const { publicKey } = (await callFunction(supabase, { action: "pushkey" })) as { publicKey: string };
  const key = bytes(publicKey);
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub && !same(sub.options.applicationServerKey, key)) { await sub.unsubscribe(); sub = null } // the server's key changed
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const k = sub.toJSON().keys || {};
  const { error } = await supabase.from("push_subs").upsert({ endpoint: sub.endpoint, p256dh: k.p256dh, auth: k.auth, hour, tz: tz() }, { onConflict: "endpoint" });
  if (error) throw new Error(friendly(error.message));
  savePrefs({ on: true, hour });
}

export async function turnOff() {
  const sub = pushSupported() ? await (await navigator.serviceWorker.ready).pushManager.getSubscription() : null;
  if (sub) { await supabase?.from("push_subs").delete().eq("endpoint", sub.endpoint); await sub.unsubscribe() }
  savePrefs({ ...loadPrefs(), on: false });
}

export async function setHour(hour: number) {
  savePrefs({ ...loadPrefs(), hour });
  const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
  if (!sub || !supabase) return;
  const { error } = await supabase.from("push_subs").update({ hour, tz: tz() }).eq("endpoint", sub.endpoint);
  if (error) throw new Error(friendly(error.message));
}

// Is this phone really signed up? (Permission can be taken away in iPhone Settings without Twiceover knowing.)
export async function isOn(): Promise<boolean> {
  if (!pushSupported() || Notification.permission !== "granted") return false;
  return !!(await (await navigator.serviceWorker.ready).pushManager.getSubscription());
}

export async function sendTest(): Promise<string> {
  if (!supabase) throw new Error("Cloud backup isn't set up yet.");
  const r = (await callFunction(supabase, { action: "testpush" })) as { sent: number; gone: number };
  return r.sent ? "Sent. It should arrive in a few seconds." : "That phone had stopped accepting notifications. Turn reminders off and on again.";
}
