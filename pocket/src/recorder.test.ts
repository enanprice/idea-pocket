import { describe, expect, it } from "vitest";
import { micErrorMessage, pickMime } from "./recorder";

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
