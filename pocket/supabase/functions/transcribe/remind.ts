// Step 7: the daily nudge. Pure decisions only (what to say, to whom, when), so it can be tested without Supabase.
// index.ts runs it once an hour when Supabase's scheduler calls; each phone gets at most one notification a day,
// at the hour you picked, and only if something actually needs you.

export type Sub = { endpoint: string; user_id: string; p256dh: string; auth: string; hour: number; tz: string; last_sent: string | null };
export type RNote = {
  title: string | null; transcript: string | null; created_at: string; reply_to: string | null;
  decision: string | null; decided_at: string | null; park_until: string | null; next_step: string | null; done_at: string | null;
};
export type Payload = { title: string; body: string; tab: "review" };

const DAY = 86400e3;
export const NUDGE_STEP_ON_DAYS = [3, 7, 14, 30]; // a first step you haven't done comes up on these days only, not every day
export const CATCH_UP_HOURS = 3;                   // if a run is missed, still send up to 3 hours late, never the next morning

// Your local hour and date, in your time zone (falls back to UTC if the zone is unknown).
export function localParts(now: number, tz: string): { hour: number; day: string } {
  const at = (zone: string) => {
    const f = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" });
    const p = Object.fromEntries(f.formatToParts(new Date(now)).map(x => [x.type, x.value]));
    return { hour: Number(p.hour) % 24, day: `${p.year}-${p.month}-${p.day}` };
  };
  try { return at(tz || "UTC") } catch { return at("UTC") }
}

const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
const name = (n: RNote) => cut(n.title || (n.transcript || "").split(/\s+/).slice(0, 7).join(" ") || "a voice note", 60);
const t = (s: string | null) => (s ? Date.parse(s) : NaN);

// What today's notification says, or null if nothing needs you (then nothing is sent).
export function digest(notes: RNote[], now: number): Payload | null {
  const ideas = notes.filter(n => !n.reply_to);
  // New ideas rest for a day first (as in the app), so they only count once they're ready for a second look.
  const waiting = ideas.filter(n => (!n.decision && t(n.created_at) <= now - DAY) || (n.decision === "park" && t(n.park_until) <= now));
  const back = ideas.filter(n => n.decision === "park" && t(n.park_until) <= now && t(n.park_until) > now - DAY - 2 * 3600e3)
    .sort((a, b) => t(a.park_until) - t(b.park_until));
  const step = ideas.filter(n => n.decision === "do" && !n.done_at && n.next_step && NUDGE_STEP_ON_DAYS.includes(Math.floor((now - t(n.decided_at)) / DAY)))
    .sort((a, b) => t(a.decided_at) - t(b.decided_at))[0];
  const lines: string[] = [];
  if (back[0]) lines.push(`Ready for a second look: ${name(back[0])}`);
  if (step) lines.push(`Still to do: ${cut(step.next_step!, 90)}`);
  if (waiting.length) {
    return { title: `${waiting.length} idea${waiting.length === 1 ? "" : "s"} waiting for a verdict`, body: lines.join("\n") || "A couple of minutes in Review clears them.", tab: "review" };
  }
  if (step) return { title: "One first step is waiting", body: `${cut(step.next_step!, 90)} (${name(step)})`, tab: "review" };
  return null;
}

export type RemindDeps = {
  listSubs(): Promise<Sub[]>;
  notesFor(userId: string): Promise<RNote[]>;
  send(sub: Sub, p: Payload): Promise<"ok" | "gone">; // "gone" = the phone unsubscribed or the app was deleted
  markSent(endpoint: string, day: string): Promise<void>;
  dropSub(endpoint: string): Promise<void>;
};

// One hourly run: every phone whose hour it is (and hasn't had today's nudge) gets one.
export async function runReminders(deps: RemindDeps, now = Date.now()) {
  const out = { checked: 0, sent: 0, quiet: 0, gone: 0, failed: 0 };
  const notes = new Map<string, Promise<RNote[]>>(); // one read per person, however many phones they have
  for (const sub of await deps.listSubs()) {
    const { hour, day } = localParts(now, sub.tz);
    const late = (hour - sub.hour + 24) % 24;
    if (late >= CATCH_UP_HOURS || sub.last_sent === day) continue;
    out.checked++;
    try {
      if (!notes.has(sub.user_id)) notes.set(sub.user_id, deps.notesFor(sub.user_id));
      const p = digest(await notes.get(sub.user_id)!, now);
      if (!p) { out.quiet++; await deps.markSent(sub.endpoint, day); continue }
      if ((await deps.send(sub, p)) === "gone") { out.gone++; await deps.dropSub(sub.endpoint); continue }
      out.sent++; await deps.markSent(sub.endpoint, day);
    } catch { out.failed++ } // tried again next hour, inside the catch-up window
  }
  return out;
}

// Compares the scheduler's key without leaking how much of it matched.
export function sameKey(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
