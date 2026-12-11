// The shapes of the things the Cosmic Web draws. The real app will fill these from your notes;
// the demo fills them with made-up ideas.

export type Topic = { id: string; name: string; color: string };

export type Idea = {
  id: string;
  topicId: string;
  title: string;   // a few words
  idea: string;    // the idea in one plain sentence
  why?: string;    // why it might matter
  step?: string;   // the smallest first step
  tags?: string[]; // themes, used by the demo to decide what links
};

// A line between two ideas, with the reason they connect.
export type Link = {
  id: string;
  a: string;       // idea id
  b: string;       // idea id
  reason: string;  // why these two connect
  person?: string; // for links across topics: what the link says about you
  cross: boolean;  // true when the two ideas sit in different topics
  strength: number; // 1 to 3: how strongly they connect (brighter line)
};

// Several connected ideas that Twiceover has joined into one bigger idea.
export type Constellation = { id: string; ideaIds: string[]; title: string; text: string; step: string };

export type WebData = { topics: Topic[]; ideas: Idea[]; links: Link[]; constellations: Constellation[] };

export type Selection =
  | { kind: "topic"; id: string }
  | { kind: "idea"; id: string }
  | { kind: "link"; id: string }
  | { kind: "constellation"; id: string };

export type ChatMessage = { role: "you" | "pocket"; text: string; at: number };
