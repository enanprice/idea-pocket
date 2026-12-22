// Tests for the daily nudge (supabase/functions/transcribe/remind.ts) and the notification requests in core.ts.
import { describe, expect, it, vi } from "vitest";
import { digest, localParts, runReminders, sameKey, type RNote, type Sub } from "../supabase/functions/transcribe/remind";
import { handle, type Deps } from "../supabase/functions/transcribe/core";

const DAY = 86400e3, NOW = Date.UTC(2026, 11, 10, 9, 5); // 09:05 UTC
const iso = (t: number) => new Date(t).toISOString();
const n = (p: Partial<RNote> = {}): RNote => ({ title: "An idea", transcript: "words", created_at: iso(NOW - 5 * DAY), reply_to: null, decision: null, decided_at: null, park_until: null, next_step: null, done_at: null, ...p });
const sub = (p: Partial<Sub> = {}): Sub => ({ endpoint: "e1", user_id: "u1", p256dh: "k", auth: "a", hour: 9, tz: "UTC", last_sent: null, ...p });

describe("what the nudge says", () => {
  it("counts ideas waiting (including ones back from parking), not replies or decided ones", () => {
    const p = digest([n(), n({ reply_to: "x" }), n({ decision: "kill" }), n({ decision: "park", park_until: iso(NOW - 3600e3), title: "Boat" }), n({ decision: "park", park_until: iso(NOW + DAY) })], NOW)!;
    expect(p.title).toBe("2 ideas waiting for a verdict");
    expect(p.body).toBe("Ready for a second look: Boat");
  });
  it("doesn't count an idea still resting (said less than a day ago)", () => {
    expect(digest([n({ created_at: iso(NOW - 3600e3) })], NOW)).toBeNull();
    expect(digest([n({ created_at: iso(NOW - DAY - 60e3) })], NOW)!.title).toBe("1 idea waiting for a verdict");
  });
  it("stays quiet when nothing needs you", () => {
    expect(digest([n({ decision: "do", decided_at: iso(NOW - DAY), next_step: "Call Sam" }), n({ decision: "kill" })], NOW)).toBeNull();
  });
  it("brings up an undone first step on day 3, 7, 14, 30 only, not every day", () => {
    const step = (days: number) => digest([n({ decision: "do", decided_at: iso(NOW - days * DAY - 60e3), next_step: "Call Sam", title: "Van" })], NOW);
    expect(step(3)).toEqual({ title: "One first step is waiting", body: "Call Sam (Van)", tab: "review" });
    expect(step(4)).toBeNull();
    expect(step(7)).not.toBeNull();
    expect(digest([n({ decision: "do", decided_at: iso(NOW - 3 * DAY), next_step: "Call Sam", done_at: iso(NOW) })], NOW)).toBeNull();
  });
  it("puts it all together when there's more than one thing", () => {
    const p = digest([n(), n({ decision: "do", decided_at: iso(NOW - 7 * DAY), next_step: "Call Sam" })], NOW)!;
    expect(p).toEqual({ title: "1 idea waiting for a verdict", body: "Still to do: Call Sam", tab: "review" });
  });
});

describe("when it's sent", () => {
  it("knows your local hour and date", () => {
    expect(localParts(NOW, "UTC")).toEqual({ hour: 9, day: "2026-12-10" });
    expect(localParts(NOW, "America/New_York")).toEqual({ hour: 4, day: "2026-12-10" });
    expect(localParts(Date.UTC(2026, 11, 10, 23, 30), "Europe/Berlin")).toEqual({ hour: 0, day: "2026-12-11" });
    expect(localParts(NOW, "Not/AZone")).toEqual({ hour: 9, day: "2026-12-10" });
  });
  const deps = (subs: Sub[], notes: RNote[] = [n()]) => ({
    listSubs: async () => subs, notesFor: vi.fn(async () => notes),
    send: vi.fn(async (s: Sub) => (s.endpoint === "dead" ? "gone" as const : "ok" as const)),
    markSent: vi.fn(async () => {}), dropSub: vi.fn(async () => {})
  });
  it("sends once, at your hour, and drops phones that have gone", async () => {
    const d = deps([sub(), sub({ endpoint: "e2", hour: 18 }), sub({ endpoint: "dead" }), sub({ endpoint: "done", last_sent: "2026-12-10" })]);
    expect(await runReminders(d, NOW)).toEqual({ checked: 2, sent: 1, quiet: 0, gone: 1, failed: 0 });
    expect(d.markSent).toHaveBeenCalledWith("e1", "2026-12-10");
    expect(d.dropSub).toHaveBeenCalledWith("dead");
    expect(d.notesFor).toHaveBeenCalledTimes(1); // one read per person
  });
  it("catches up a missed run within 3 hours, never later", async () => {
    expect((await runReminders(deps([sub({ hour: 7 })]), NOW)).sent).toBe(1);
    expect((await runReminders(deps([sub({ hour: 6 })]), NOW)).sent).toBe(0);
  });
  it("marks a quiet day so it doesn't check again, and retries a failed send next hour", async () => {
    const quiet = deps([sub()], []);
    expect((await runReminders(quiet, NOW)).quiet).toBe(1);
    expect(quiet.markSent).toHaveBeenCalled();
    const broken = deps([sub()]); broken.send.mockRejectedValueOnce(new Error("push service down"));
    expect((await runReminders(broken, NOW)).failed).toBe(1);
    expect(broken.markSent).not.toHaveBeenCalled();
  });
  it("checks the scheduler's key exactly", () => {
    expect(sameKey("abc123", "abc123")).toBe(true);
    expect(sameKey("abc124", "abc123")).toBe(false);
    expect(sameKey("", "")).toBe(false);
  });
});

describe("notification requests from the app", () => {
  const d = (p: Partial<Deps> = {}): Deps => ({
    userId: "u1", features: { openai: true, claude: true }, limits: { transcribe: 1, ai: 1, embed: 1, push: 1, research: 0 },
    getNote: async () => null, takeQuota: vi.fn(async () => true), refundQuota: async () => {}, downloadAudio: async () => new Blob(), transcribe: async () => "",
    makeTitle: async () => null, getTexts: async () => [], embed: async () => [], getReplies: async () => [], makeNextStep: async () => null, askQuestions: async () => [], makePlan: async () => null, save: async () => {}, research: async () => null, pickColours: async () => [], deleteAccount: async () => {},
    pushPublicKey: async () => "BKey", mySubs: async () => [sub(), sub({ endpoint: "dead" })],
    sendPush: vi.fn(async (s: Sub) => (s.endpoint === "dead" ? "gone" as const : "ok" as const)), dropSub: vi.fn(async () => {}), ...p
  });
  it("hands out the public key to signed-in people only", async () => {
    expect(await handle({ action: "pushkey" }, d())).toEqual({ status: 200, body: { publicKey: "BKey" } });
    expect((await handle({ action: "pushkey" }, d({ userId: null }))).status).toBe(401);
  });
  it("sends a test to your phones, tidies up dead ones, and is limited", async () => {
    const deps = d();
    expect(await handle({ action: "testpush" }, deps)).toEqual({ status: 200, body: { sent: 1, gone: 1 } });
    expect(deps.dropSub).toHaveBeenCalledWith("dead");
    expect((await handle({ action: "testpush" }, d({ takeQuota: async () => false }))).status).toBe(429);
    expect((await handle({ action: "testpush" }, d({ mySubs: async () => [] }))).status).toBe(409);
  });
});
