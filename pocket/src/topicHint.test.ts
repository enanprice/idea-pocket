import { describe, expect, it } from "vitest";
import type { Note, Topic } from "./db";
import { suggestTopic } from "./topicHint";

const topics = [["music", "Music"], ["rec", "Recording", "music"], ["biz", "Side business"], ["travel", "Travel"], ["home", "Home and garden"], ["veg", "Vegetable patch", "home"], ["film", "Films I will never make"]]
  .map(([id, name, parentId], i) => ({ id, name, parentId: parentId || null, createdAt: i }) as Topic);
const said: [string | null, string][] = [
  ["music", "What if I made a lo-fi album where every track is recorded on the night bus, engine noise and announcements become part of the beat"],
  ["music", "A lo-fi album recorded on the night bus with the engine noise as the beat"],
  ["rec", "Record the vocals in the stairwell at work after hours, the echo is better than any reverb plugin"],
  ["rec", "Try the vocals through a cheap reverb and an old microphone"],
  ["biz", "A shared tool library for our street, one shed with drills, ladders and a pressure washer everyone borrows"],
  ["biz", "Soup but for the car, a proper cup holder mug you can drink from while driving"],
  ["biz", "A repair cafe at the library once a month where people bring broken kettles and toasters"],
  ["travel", "Two weeks around Europe only by train for under five hundred pounds, sleeper trains so no hotels"],
  ["travel", "Walk the whole coast path in weekend sections and draw one map of it"],
  ["home", "Hooks inside the wardrobe door for tomorrow's clothes so mornings are quicker"],
  ["veg", "Put a box by the gate with spare courgettes and tomatoes and an honesty jar"],
  ["veg", "Plant the courgettes two weeks later this year, they all came at once"],
  ["film", "A short documentary about single lost gloves, where each one was found and who might own the other"],
  ["film", "A heist film where the whole crew realises on the day that none of them can drive"],
  [null, "A club on Sunday mornings where phones go in a box and we walk and talk for two hours"]
];
const notes = said.map(([topicId, transcript], i) => ({ id: "n" + i, topicId, transcript }) as Note);
const guess = (t: string, self?: string) => suggestTopic(t, topics, notes, self);

describe("suggested topic", () => {
  it("finds the topic whose ideas use the same words", () => {
    expect(guess("a beat made from the engine of the bus")).toBe("music");
    expect(guess("sleeper train to Europe in spring")).toBe("travel");
  });
  it("picks the subtopic when that's where the words live", () => {
    expect(guess("double the vocals with loads of reverb")).toBe("rec");
    expect(guess("too many courgettes and tomatoes again")).toBe("veg");
  });
  it("goes by the topic's name, even one with nothing in it yet", () => {
    expect(suggestTopic("travel somewhere cold", topics, [])).toBe("travel");
    expect(suggestTopic("film a heist", topics, [])).toBe("film");
    expect(suggestTopic("a business card made of soap", topics, [])).toBeNull(); // half of "Side business" isn't enough
  });
  it("says nothing when it isn't clear", () => {
    expect(guess("")).toBeNull();
    expect(guess("learn to whistle properly with my fingers")).toBeNull();
    expect(guess("bus library")).toBeNull(); // two topics fit equally well
    expect(suggestTopic("a beat for the album", [], notes)).toBeNull(); // its topic is gone
  });
  it("is rarely wrong when each idea is guessed from all the others", () => {
    const got = notes.map(n => ({ was: n.topicId, now: guess(n.transcript!, n.id) })).filter(g => g.now);
    expect(got.filter(g => g.was !== g.now).length).toBeLessThanOrEqual(1);
  });
});
