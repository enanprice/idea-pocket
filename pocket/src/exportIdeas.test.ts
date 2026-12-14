import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { ideasAsText } from "./exportIdeas";
import type { Note, Topic } from "./db";

const note = (p: Partial<Note>): Note => ({ id: "x", createdAt: Date.UTC(2026, 11, 1), durationMs: 1000, mime: "audio/mp4", size: 1, topicId: null, status: "transcribed", ...p });

describe("saving a copy of your ideas", () => {
  it("lists ideas under their topics, with words, verdicts, first steps and add-ons", () => {
    const topics: Topic[] = [{ id: "m", name: "Music", createdAt: 0 }, { id: "l", name: "Lyrics", createdAt: 0, parentId: "m" }];
    const text = ideasAsText([
      note({ id: "a", title: "Song about boats", transcript: "A song about boats", topicId: "l", decision: "do", nextStep: "Write the chorus" }),
      note({ id: "b", transcript: "sell coffee from a van", decision: "park", parkUntil: Date.UTC(2027, 0, 1) }),
      note({ id: "c", transcript: "with a sail", replyTo: "a", mime: "text/plain", noAudio: true }),
      note({ id: "d", status: "uploaded" })
    ], topics, Date.UTC(2026, 11, 14));
    expect(text).toContain("3 ideas, saved 14 Dec 2026.");
    expect(text).toContain("## Music › Lyrics\n\n### Song about boats\n1 Dec 2026 · Started\n\nA song about boats\n\nFirst step: Write the chorus\n\n> 1 Dec 2026: with a sail");
    expect(text).toContain("Later until 1 Jan 2027");
    expect(text).toContain("(not written out yet)");
    expect(text.indexOf("## Music")).toBeLessThan(text.indexOf("## No topic")); // floating ones last
    expect(text).not.toContain("### with a sail"); // add-ons aren't ideas of their own
  });
});
