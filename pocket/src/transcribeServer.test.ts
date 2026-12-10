// Tests for the server function's decisions (supabase/functions/transcribe/core.ts), with fake services.
import { describe, expect, it, vi } from "vitest";
import { cleanStep, cleanTitle, embedText, handle, MAX_CONTEXT, MAX_EMBED, nextReset, wordsTitle, type Deps, type ServerNote } from "../supabase/functions/transcribe/core";

const note = (p: Partial<ServerNote> = {}): ServerNote => ({ id: "n1", duration_ms: 20_000, size: 300_000, mime: "audio/mp4", audio_path: "u/n1.m4a", transcript: null, title: null, ...p });
function deps(p: Partial<Deps> = {}) {
  const used = { transcribe: 0, ai: 0, embed: 0, push: 0 };
  const d: Deps & { used: typeof used } = {
    used, userId: "u", features: { openai: true, claude: true }, limits: { transcribe: 2, ai: 2, embed: 2, push: 2 },
    getNote: async id => (id === "n1" ? note() : null),
    takeQuota: async (k, limit) => (used[k] < limit ? (used[k]++, true) : false),
    refundQuota: async k => { used[k]-- },
    downloadAudio: async () => new Blob(["x"]),
    transcribe: vi.fn(async () => "  Sell the van and buy a boat  "),
    makeTitle: vi.fn(async () => '"Swap the van for a boat."'),
    save: vi.fn(async () => {}),
    getTexts: async ids => ids.filter(i => i !== "someone-elses").map(id => ({ id, title: id === "blank" ? null : "Cold brew", transcript: id === "blank" ? "  " : "Sell cold brew at the market" })),
    embed: vi.fn(async (texts: string[]) => texts.map((_, i) => [0.123456, i, 1])),
    getReplies: async () => ["Maybe start with office workers", "Ask the market manager about a pitch"],
    makeNextStep: vi.fn(async () => "Email the market manager about a Saturday pitch."),
    pushPublicKey: async () => "BPublicKey",
    mySubs: async () => [],
    sendPush: vi.fn(async () => "ok" as const),
    dropSub: vi.fn(async () => {}),
    ...p
  };
  return d;
}

describe("transcribe server function", () => {
  it("writes the note out, titles it, saves both, and counts one of each", async () => {
    const d = deps();
    const r = await handle({ id: "n1" }, d);
    expect(r).toEqual({ status: 200, body: { transcript: "Sell the van and buy a boat", title: "Swap the van for a boat" } });
    expect(d.save).toHaveBeenCalledWith("n1", "Sell the van and buy a boat", "Swap the van for a boat");
    expect((d.transcribe as ReturnType<typeof vi.fn>).mock.calls[0][1]).toBe("note.m4a");
    expect(d.used).toEqual({ transcribe: 1, ai: 1, embed: 0, push: 0 });
  });

  it("refuses without sign-in, and can't see other people's notes", async () => {
    expect((await handle({ id: "n1" }, deps({ userId: null }))).status).toBe(401);
    expect((await handle({ id: "someone-elses" }, deps())).status).toBe(404);
    expect((await handle({}, deps())).status).toBe(400);
  });

  it("refuses recordings over 3 minutes (or oversized files) before spending anything", async () => {
    for (const n of [note({ duration_ms: 200_000 }), note({ size: 20_000_000 })]) {
      const d = deps({ getNote: async () => n });
      const r = await handle({ id: "n1" }, d);
      expect(r.status).toBe(413); expect(r.body.permanent).toBe(true);
      expect(d.used.transcribe).toBe(0);
    }
  });

  it("stops at the daily limit and says when it resets", async () => {
    const d = deps();
    await handle({ id: "n1" }, d); await handle({ id: "n1" }, d);
    const r = await handle({ id: "n1" }, d);
    expect(r.status).toBe(429);
    expect(r.body.retryAt).toBe(nextReset());
    expect(d.transcribe).toHaveBeenCalledTimes(2);
  });

  it("a note already written out is returned free", async () => {
    const d = deps({ getNote: async () => note({ transcript: "done", title: "Done" }) });
    expect(await handle({ id: "n1" }, d)).toEqual({ status: 200, body: { transcript: "done", title: "Done" } });
    expect(d.used).toEqual({ transcribe: 0, ai: 0, embed: 0, push: 0 });
  });

  it("gives the allowance back when the transcription service fails", async () => {
    const d = deps({ transcribe: async () => { throw new Error("OpenAI 503") } });
    const r = await handle({ id: "n1" }, d);
    expect(r.status).toBe(502); expect(String(r.body.error)).toMatch(/OpenAI 503/);
    expect(d.used.transcribe).toBe(0);
    expect(d.save).not.toHaveBeenCalled();
  });

  it("if Claude fails or the AI limit is hit, the first words become the title", async () => {
    const d1 = deps({ makeTitle: async () => { throw new Error("overloaded") } });
    expect((await handle({ id: "n1" }, d1)).body.title).toBe("Sell the van and buy a…");
    expect(d1.used.ai).toBe(0);
    const d2 = deps({ limits: { transcribe: 5, ai: 0, embed: 2, push: 2 } });
    expect((await handle({ id: "n1" }, d2)).body.title).toBe("Sell the van and buy a…");
    expect(d2.makeTitle).not.toHaveBeenCalled();
  });

  it("silence becomes an empty transcript without asking Claude", async () => {
    const d = deps({ transcribe: async () => "   " });
    expect((await handle({ id: "n1" }, d)).body).toEqual({ transcript: "", title: "Nothing heard" });
    expect(d.makeTitle).not.toHaveBeenCalled();
  });

  it("tidies titles", () => {
    expect(cleanTitle("  'A  boat'  ")).toBe("A boat");
    expect(cleanTitle("")).toBeNull();
    expect(cleanTitle(3)).toBeNull();
    expect(wordsTitle("one two")).toBe("One two");
    expect(nextReset(Date.UTC(2026, 11, 9, 15))).toBe(Date.UTC(2026, 11, 10));
  });

  it("never prints what you said", async () => {
    const spy = vi.spyOn(console, "log"), spyE = vi.spyOn(console, "error");
    await handle({ id: "n1" }, deps());
    expect([...spy.mock.calls, ...spyE.mock.calls].flat().join(" ")).not.toMatch(/van/);
  });

  it("voice replies are written out without spending an AI call on a title", async () => {
    const d = deps();
    const r = await handle({ id: "n1", title: false }, d);
    expect(r.body).toEqual({ transcript: "Sell the van and buy a boat", title: "Sell the van and buy a…" });
    expect(d.makeTitle).not.toHaveBeenCalled();
    expect(d.used).toEqual({ transcribe: 1, ai: 0, embed: 0, push: 0 });
  });
});

describe("next step (step 5)", () => {
  const written = () => note({ transcript: "Sell cold brew at the market", title: "Cold brew stand" });
  it("suggests one first step using the idea and its replies, for one AI call", async () => {
    const d = deps({ getNote: async () => written() });
    const r = await handle({ id: "n1", action: "next" }, d);
    expect(r).toEqual({ status: 200, body: { nextStep: "Email the market manager about a Saturday pitch." } });
    expect(d.makeNextStep).toHaveBeenCalledWith({ title: "Cold brew stand", said: "Sell cold brew at the market", replies: ["Maybe start with office workers", "Ask the market manager about a pitch"] });
    expect(d.used).toEqual({ transcribe: 0, ai: 1, embed: 0, push: 0 });
    expect(d.save).not.toHaveBeenCalled();
  });
  it("needs the words first", async () => {
    expect((await handle({ id: "n1", action: "next" }, deps())).status).toBe(409);
  });
  it("respects the daily AI limit, and refunds when Claude fails", async () => {
    const d = deps({ getNote: async () => written(), limits: { transcribe: 5, ai: 0, embed: 2, push: 2 } });
    expect((await handle({ id: "n1", action: "next" }, d)).status).toBe(429);
    const d2 = deps({ getNote: async () => written(), makeNextStep: async () => { throw new Error("overloaded") } });
    expect((await handle({ id: "n1", action: "next" }, d2)).status).toBe(502);
    expect(d2.used.ai).toBe(0);
  });
  it("keeps what's sent to Claude small", async () => {
    const d = deps({ getNote: async () => note({ transcript: "x".repeat(5000), title: "Long" }), getReplies: async () => ["y".repeat(5000), "z".repeat(10)] });
    await handle({ id: "n1", action: "next" }, d);
    const arg = (d.makeNextStep as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(arg.said.length + arg.replies.join("").length).toBeLessThanOrEqual(MAX_CONTEXT);
  });
  it("tidies the suggestion", () => { expect(cleanStep(' "Call Sam."  ')).toBe("Call Sam."); expect(cleanStep("")).toBeNull() });
});

describe("meaning fingerprints (step 6)", () => {
  it("returns one per written-out note, rounded, for one call against the daily limit", async () => {
    const d = deps();
    const r = await handle({ action: "embed", ids: ["a", "b", "blank", "someone-elses"] }, d);
    expect(r).toEqual({ status: 200, body: { vectors: { a: [0.1235, 0, 1], b: [0.1235, 1, 1] } } });
    expect(d.embed).toHaveBeenCalledWith(["Cold brew. Sell cold brew at the market", "Cold brew. Sell cold brew at the market"]);
    expect(d.used.embed).toBe(1);
    expect(d.save).not.toHaveBeenCalled(); // the server keeps nothing
  });
  it("spends nothing when there's nothing written yet", async () => {
    const d = deps();
    expect(await handle({ action: "embed", ids: ["blank"] }, d)).toEqual({ status: 200, body: { vectors: {} } });
    expect(d.used.embed).toBe(0);
  });
  it("checks the request, the limit, and refunds on failure", async () => {
    expect((await handle({ action: "embed", ids: [] }, deps())).status).toBe(400);
    expect((await handle({ action: "embed", ids: Array(MAX_EMBED + 1).fill("a") }, deps())).status).toBe(400);
    expect((await handle({ action: "embed", ids: ["a"] }, deps({ userId: null }))).status).toBe(401);
    const full = deps({ limits: { transcribe: 2, ai: 2, embed: 0, push: 2 } });
    const r = await handle({ action: "embed", ids: ["a"] }, full);
    expect(r.status).toBe(429); expect((r.body as { retryAt?: number }).retryAt).toBeGreaterThan(Date.now());
    const bad = deps({ embed: async () => { throw new Error("down") } });
    expect((await handle({ action: "embed", ids: ["a"] }, bad)).status).toBe(502);
    expect(bad.used.embed).toBe(0);
  });
  it("fingerprints title plus words, capped", () => {
    expect(embedText({ title: "Boat", transcript: "  sell \n the van " })).toBe("Boat. sell the van");
    expect(embedText({ title: null, transcript: "x".repeat(9000) }).length).toBe(4000);
  });
});

describe("free mode: no AI keys yet", () => {
  const written = () => note({ transcript: "Sell cold brew at the market", title: "Cold brew stand" });
  it("says AI is off, clearly and before counting anything", async () => {
    const d = deps({ features: { openai: false, claude: false } });
    for (const body of [{ id: "n1" }, { action: "embed", ids: ["a"] }]) {
      expect(await handle(body, d)).toEqual({ status: 503, body: { code: "off", error: "AI writing-out is switched off (no OpenAI key yet)." } });
    }
    expect((await handle({ id: "n1", action: "next" }, deps({ getNote: async () => written(), features: { openai: true, claude: false } }))).body.code).toBe("off");
    expect(d.used).toEqual({ transcribe: 0, ai: 0, embed: 0, push: 0 });
    expect(d.transcribe).not.toHaveBeenCalled();
    expect(await handle({ action: "status" }, d)).toEqual({ status: 200, body: { openai: false, claude: false } });
  });
  it("with only the OpenAI key, writes out and titles from the first words", async () => {
    const d = deps({ features: { openai: true, claude: false } });
    expect((await handle({ id: "n1" }, d)).body).toEqual({ transcript: "Sell the van and buy a boat", title: "Sell the van and buy a…" });
    expect(d.makeTitle).not.toHaveBeenCalled();
    expect(d.used.ai).toBe(0);
  });
});
