// Tests for the server function's decisions (supabase/functions/transcribe/core.ts), with fake services.
import { describe, expect, it, vi } from "vitest";
import { cleanReport, cleanStep, cleanTitle, embedText, handle, PALETTE, MAX_CONTEXT, MAX_EMBED, nextReset, wordsTitle, type Deps, type ServerNote } from "../supabase/functions/transcribe/core";

const note = (p: Partial<ServerNote> = {}): ServerNote => ({ id: "n1", duration_ms: 20_000, size: 300_000, mime: "audio/mp4", audio_path: "u/n1.m4a", transcript: null, title: null, ...p });
const REPORT = {
  summary: "Cold brew stands are common at markets; the ones that last sell to regulars.",
  found: [{ point: "Cold brew sales grew in the UK in 2024.", source: 1 }, { point: "Made-up claim with a bad source", source: 9 }],
  similar: [{ name: "Some Café", what: "Sells cold brew from a cart.", source: 2 }],
  numbers: [
    { title: "Price of a cold brew", unit: "£", kind: "bar", points: [{ label: "Café A", value: 3.2 }, { label: "Café B", value: 3.9 }], note: "", source: 2 },
    { title: "No source, so not shown", unit: "£", kind: "bar", points: [{ label: "x", value: 1 }, { label: "y", value: 2 }], note: "", source: 0 },
    { title: "One point is not a chart", unit: "%", kind: "line", points: [{ label: "2024", value: 5 }], note: "", source: 1 }
  ],
  directions: [{ title: "Office delivery", why: "Offices buy in bulk.", first_step: "Ask two offices." }],
  risks: [{ risk: "Summer only", check: "Ask the market about winter footfall." }],
  questions: ["Would you do mornings?"],
  sources: [{ title: "Report", url: "https://example.org/report" }, { title: "Café", url: "https://example.org/cafe" }, { title: "Bad", url: "javascript:alert(1)" }]
};
function deps(p: Partial<Deps> = {}) {
  const used = { transcribe: 0, ai: 0, embed: 0, push: 0, research: 0 };
  const d: Deps & { used: typeof used } = {
    used, userId: "u", features: { openai: true, claude: true }, limits: { transcribe: 2, ai: 2, embed: 2, push: 2, research: 2 },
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
    askQuestions: vi.fn(async () => ["Which market?", " Which market? ", "", "Cold all year, or summer only?", "Third?", "Fourth?"]),
    makePlan: vi.fn(async () => ({ what: "Cold brew at the station", steps: ["Ask the station", "", "Brew ten bottles", "Sell them", "A fourth"], sink: "Winter", check: "Try one cold week", junk: 1 })),
    pushPublicKey: async () => "BPublicKey",
    mySubs: async () => [],
    sendPush: vi.fn(async () => "ok" as const),
    dropSub: vi.fn(async () => {}),
    deleteAccount: vi.fn(async () => {}),
    research: vi.fn(async () => REPORT),
    pickColours: vi.fn(async (ts: { id: string }[]) => ts.map((t, i) => ({ id: t.id, colour: i ? "violet" : "gold", why: i ? "violet for music" : "gold for money" }))),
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
    expect(d.used).toEqual({ transcribe: 1, ai: 1, embed: 0, push: 0, research: 0 });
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
    expect(d.used).toEqual({ transcribe: 0, ai: 0, embed: 0, push: 0, research: 0 });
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
    const d2 = deps({ limits: { transcribe: 5, ai: 0, embed: 2, push: 2, research: 0 } });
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
    expect(d.used).toEqual({ transcribe: 1, ai: 0, embed: 0, push: 0, research: 0 });
  });
});

describe("next step (step 5)", () => {
  const written = () => note({ transcript: "Sell cold brew at the market", title: "Cold brew stand" });
  it("suggests one first step using the idea and its replies, for one AI call", async () => {
    const d = deps({ getNote: async () => written() });
    const r = await handle({ id: "n1", action: "next" }, d);
    expect(r).toEqual({ status: 200, body: { nextStep: "Email the market manager about a Saturday pitch." } });
    expect(d.makeNextStep).toHaveBeenCalledWith({ title: "Cold brew stand", said: "Sell cold brew at the market", replies: ["Maybe start with office workers", "Ask the market manager about a pitch"] });
    expect(d.used).toEqual({ transcribe: 0, ai: 1, embed: 0, push: 0, research: 0 });
    expect(d.save).not.toHaveBeenCalled();
  });
  it("needs the words first", async () => {
    expect((await handle({ id: "n1", action: "next" }, deps())).status).toBe(409);
  });
  it("respects the daily AI limit, and refunds when Claude fails", async () => {
    const d = deps({ getNote: async () => written(), limits: { transcribe: 5, ai: 0, embed: 2, push: 2, research: 0 } });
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
    const full = deps({ limits: { transcribe: 2, ai: 2, embed: 0, push: 2, research: 0 } });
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
    expect(d.used).toEqual({ transcribe: 0, ai: 0, embed: 0, push: 0, research: 0 });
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

describe("dig deeper (research)", () => {
  const written = (id = "n1") => note({ id, transcript: "Sell cold brew at the market", title: "Cold brew stand" });
  it("researches a written-out idea with its add-ons, using one of the day's deep dives", async () => {
    const d = deps({ getNote: async id => written(id) });
    const r = await handle({ id: "n1", action: "research" }, d);
    expect(r.status).toBe(200);
    expect(d.research).toHaveBeenCalledWith({ ideas: [{ title: "Cold brew stand", said: "Sell cold brew at the market", addOns: ["Maybe start with office workers", "Ask the market manager about a pitch"] }] });
    expect(d.used).toEqual({ transcribe: 0, ai: 0, embed: 0, push: 0, research: 1 });
  });
  it("can research two linked ideas together", async () => {
    const d = deps({ getNote: async id => written(id) });
    expect((await handle({ id: "n1", action: "research", with: "n2" }, d)).status).toBe(200);
    expect((d.research as ReturnType<typeof vi.fn>).mock.calls[0][0].ideas).toHaveLength(2);
    expect((await handle({ id: "n1", action: "research", with: "n1" }, d)).status).toBe(400);
  });
  it("needs words, respects its own daily limit, and refunds on failure", async () => {
    expect((await handle({ id: "n1", action: "research" }, deps())).status).toBe(409);
    const d = deps({ getNote: async () => written(), limits: { transcribe: 2, ai: 2, embed: 2, push: 2, research: 0 } });
    expect((await handle({ id: "n1", action: "research" }, d)).status).toBe(429);
    const d2 = deps({ getNote: async () => written(), research: async () => { throw new Error("timeout") } });
    expect((await handle({ id: "n1", action: "research" }, d2)).status).toBe(502);
    expect(d2.used.research).toBe(0);
  });
  it("is switched off, without counting anything, when there's no Anthropic key", async () => {
    const d = deps({ getNote: async () => written(), features: { openai: true, claude: false } });
    expect(await handle({ id: "n1", action: "research" }, d)).toMatchObject({ status: 503, body: { code: "off" } });
    expect(d.used.research).toBe(0);
  });
  it("keeps only facts with real sources and charts that have a source and at least two numbers", () => {
    const r = cleanReport(REPORT)!;
    expect(r.sources.map(s => s.url)).toEqual(["https://example.org/report", "https://example.org/cafe"]); // no javascript: links
    expect(r.found[1].source).toBe(0); // pointed at a source that doesn't exist
    expect(r.numbers.map(c => c.title)).toEqual(["Price of a cold brew"]);
    expect(cleanReport({})).toBeNull();
  });
});

describe("expanding an idea: questions, then a plan", () => {
  const written = note({ transcript: "Sell cold brew at the market", title: "Cold brew stand" });
  const answers = [{ q: "Which market?", a: "The station one" }];
  it("asks at most three different questions, and can be told which were asked before", async () => {
    const d = deps({ getNote: async () => written });
    const r = await handle({ id: "n1", action: "ask", not: ["Old one?", 7] }, d);
    expect(r).toEqual({ status: 200, body: { questions: ["Which market?", "Cold all year, or summer only?", "Third?"] } });
    expect(d.askQuestions).toHaveBeenCalledWith(expect.objectContaining({ said: "Sell cold brew at the market" }), ["Old one?"]);
    expect(d.used).toMatchObject({ ai: 1, research: 0 });
  });
  it("makes a checked plan, and doesn't send answers twice when they're already backed up", async () => {
    const d = deps({ getNote: async () => written, getReplies: async () => ["A thought", "Which market?\nThe station one"] });
    const r = await handle({ id: "n1", action: "plan", answers }, d);
    expect(r.body.plan).toEqual({ what: "Cold brew at the station", steps: ["Ask the station", "Brew ten bottles", "Sell them"], sink: "Winter", check: "Try one cold week" });
    expect(d.makePlan).toHaveBeenCalledWith(expect.objectContaining({ replies: ["A thought"] }), answers);
  });
  it("needs words and an answer, stops at the limit, refunds failures, and is off without a key", async () => {
    const mine = { getNote: async () => written };
    expect((await handle({ id: "n1", action: "ask" }, deps())).status).toBe(409);
    for (const bad of [undefined, "x", [null], [{ q: "Which?", a: "  " }]]) expect((await handle({ id: "n1", action: "plan", answers: bad }, deps(mine))).status).toBe(400);
    expect((await handle({ id: "someone-elses", action: "ask" }, deps())).status).toBe(404);
    expect((await handle({ id: "n1", action: "ask" }, deps({ ...mine, limits: { transcribe: 0, ai: 0, embed: 0, push: 0, research: 5 } }))).status).toBe(429);
    const broken = deps({ ...mine, makePlan: async () => ({}) });
    expect((await handle({ id: "n1", action: "plan", answers }, broken)).status).toBe(502); expect(broken.used.ai).toBe(0);
    const off = deps({ ...mine, features: { openai: true, claude: false } });
    expect(await handle({ id: "n1", action: "ask" }, off)).toMatchObject({ status: 503, body: { code: "off" } }); expect(off.used.ai).toBe(0);
  });
});

describe("topic colours", () => {
  it("returns palette colours by topic id, for one AI call", async () => {
    const d = deps();
    const r = await handle({ action: "colours", topics: [{ id: "t1", name: "Money" }, { id: "t2", name: "Music", subs: ["Lyrics"] }] }, d);
    expect(r).toEqual({ status: 200, body: { colours: { t1: { color: PALETTE.gold, why: "gold for money" }, t2: { color: PALETTE.violet, why: "violet for music" } } } });
    expect(d.used.ai).toBe(1);
  });
  it("ignores colours outside the palette and topics it wasn't asked about", async () => {
    const d = deps({ pickColours: async () => [{ id: "t1", colour: "#ff0000", why: "" }, { id: "nope", colour: "gold", why: "" }] });
    expect((await handle({ action: "colours", topics: [{ id: "t1", name: "Money" }] }, d)).status).toBe(502);
    expect(d.used.ai).toBe(0);
  });
  it("checks what it's sent", async () => {
    expect((await handle({ action: "colours", topics: [] }, deps())).status).toBe(400);
    expect((await handle({ action: "colours", topics: "Money" }, deps())).status).toBe(400);
  });
});

describe("the app and the server share one palette", () => {
  it("has the same colours in both places", async () => {
    const app = await import("./topicColors");
    expect(app.PALETTE).toEqual(PALETTE);
  });
});

describe("deleting your account", () => {
  it("only deletes when confirmed, and says so when it couldn't", async () => {
    const d = deps();
    expect((await handle({ action: "delete-account" }, d)).status).toBe(400);
    expect(d.deleteAccount).not.toHaveBeenCalled();
    expect(await handle({ action: "delete-account", confirm: "delete" }, d)).toEqual({ status: 200, body: { deleted: true } });
    expect((await handle({ action: "delete-account", confirm: "delete" }, deps({ deleteAccount: async () => { throw new Error("storage down") } }))).status).toBe(502);
    expect((await handle({ action: "delete-account", confirm: "delete" }, deps({ userId: null }))).status).toBe(401);
  });
});
