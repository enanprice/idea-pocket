import { describe, expect, it } from "vitest";
import { follow, micErrorMessage, pickMime } from "./recorder";

describe("choosing the audio format", () => {
  it("uses mp4 on an iPhone", () => {
    expect(pickMime(t => t.startsWith("audio/mp4"))).toBe("audio/mp4;codecs=mp4a.40.2");
  });
  it("falls back to webm where mp4 isn't available", () => {
    expect(pickMime(t => t.startsWith("audio/webm"))).toBe("audio/webm;codecs=opus");
  });
  it("lets the browser choose when it supports none of ours", () => {
    expect(pickMime(() => false)).toBe("");
  });
  it("survives a browser that throws when asked", () => {
    expect(pickMime(() => { throw new Error("nope") })).toBe("");
  });
});

describe("mic problems in plain English", () => {
  it("tells you where the iPhone setting is when permission is refused", () => {
    expect(micErrorMessage({ name: "NotAllowedError" })).toMatch(/Settings › Apps › Safari › Microphone/);
  });
});

describe("the light that follows your voice", () => {
  const after = (from: number, rms: number, ms: number) => { let l = from; for (let t = 0; t < ms; t += 16) l = follow(l, rms, 16); return l };
  it("stays dark in a quiet room, shows quiet speech, and never passes full", () => {
    expect(after(0, 0.004, 1000)).toBe(0);
    expect(after(0, 0.03, 300)).toBeGreaterThan(0.25);
    expect(after(0, 5, 2000)).toBeLessThanOrEqual(1);
  });
  it("lights quickly and fades slowly", () => { expect(after(0, 0.2, 100)).toBeGreaterThan(0.8); expect(after(1, 0, 100)).toBeGreaterThan(0.6); expect(after(1, 0, 1500)).toBeLessThan(0.01) });
  it("looks the same at 60 or 120 frames a second", () => { expect(follow(follow(0, 0.1, 8), 0.1, 8)).toBeCloseTo(follow(0, 0.1, 16), 5) });
});
