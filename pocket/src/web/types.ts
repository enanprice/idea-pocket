// The shapes of the things the Cosmic Web draws. The app fills these from your notes (fromNotes.ts);
// the demo page fills them with made-up ideas (demoData.ts).

// A topic is a big planet. A subtopic is a smaller planet near it. Ideas are their moons.
export type Topic = { id: string; name: string; color: string; parentId?: string | null };

// Ideas with no topic don't belong to any planet: they drift on their own.
export const FLOAT = "_float";

export type AddOn = { kind: "voice" | "text"; text: string; at: number };

export type Idea = {
  id: string;
  topicId: string;   // a topic or subtopic id, or FLOAT
  title: string;     // a few words
  idea: string;      // what you said (shortened)
  createdAt?: number;
  lengthMs?: number; // how long the recording is (0 = written)
  said?: number;     // how many times you've said it (Twiceover spots repeats)
  verdict?: "do" | "park" | "kill";
  step?: string;     // your first step, if you've started it
  addOns?: AddOn[];  // what you added later, by voice or in writing (shown as specks circling it)
  why?: string;      // from the old app's summary, or the demo
  tags?: string[];   // the demo uses these to decide what links
};

// A line between two ideas that are alike in meaning.
export type Link = {
  id: string;
  a: string;         // idea id
  b: string;         // idea id
  reason: string;    // plain words: why these two are joined
  shared?: string[]; // words both ideas use
  sim?: number;      // how alike they are in meaning, 0 to 1
  cross: boolean;    // true when the two ideas sit under different main topics
  strength: number;  // 1 to 3: drawn brighter and thicker
};

// A tight knot of 3+ linked ideas.
export type Constellation = { id: string; ideaIds: string[]; title: string; text: string };

export type WebData = { topics: Topic[]; ideas: Idea[]; links: Link[]; constellations: Constellation[]; hidden?: number }; // hidden: older ideas left out to keep it readable

export type Selection =
  | { kind: "topic"; id: string }
  | { kind: "idea"; id: string }
  | { kind: "link"; id: string }
  | { kind: "constellation"; id: string };

// What's shown: everything, one topic (with its subtopics) on its own, or only the links between different topics.
export type View = { mode: "all" } | { mode: "topic"; id: string } | { mode: "cross" };

// The main topic a topic belongs to (itself, for a main topic).
export const rootOf = (topics: Topic[], id: string) => { const t = topics.find(x => x.id === id); return t?.parentId && topics.some(x => x.id === t.parentId) ? t.parentId : id };
