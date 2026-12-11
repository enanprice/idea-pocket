// Made-up ideas for the demo page, so the web can be judged before your own ideas fill it.
// Four topics are picked at random from six, each with one subtopic, plus a few ideas with no topic that float free.
// Ideas that share a theme get linked at random. In the app, links come from comparing what you actually said.
import { lighten } from "../topicColors";
import type { Report } from "../research";
import { FLOAT, type AddOn, type Constellation, type Idea, type Link, type Topic, type WebData } from "./types";

type Seed = Omit<Idea, "topicId"> & { step?: string };
type Pool = { topic: Topic; sub: { id: string; name: string; ideas: string[] }; ideas: Seed[] };

const POOLS: Pool[] = [
  { topic: { id: "biz", name: "Business", color: "#f2c94c" }, sub: { id: "biz-s", name: "Local services", ideas: ["biz-1", "biz-2", "biz-6"] }, ideas: [
    { id: "biz-1", title: "Dog walks paid in coffee", idea: "Dog walkers get paid in café credit instead of cash.", step: "Ask three cafés on your route if they'd try it.", tags: ["local", "money", "outdoors"] },
    { id: "biz-2", title: "Tool library on your street", idea: "Neighbours borrow drills and ladders from one shared shed.", step: "Count how many drills are on your road.", tags: ["community", "local", "money"] },
    { id: "biz-3", title: "Subscription for broken things", idea: "Pay monthly and someone fixes whatever breaks in your house.", step: "Ask five friends what's broken at home right now.", tags: ["money", "time"] },
    { id: "biz-4", title: "Lunch-break mentoring", idea: "Book a 20-minute lunch with someone a few years ahead of you.", step: "Message two people you'd want to have lunch with.", tags: ["teaching", "community", "food"] },
    { id: "biz-5", title: "Walking meetings app", idea: "Turns a one-to-one call into a planned walking route for both people.", step: "Take your next call on a walk and time it.", tags: ["outdoors", "habit", "time"] },
    { id: "biz-6", title: "Shop-window gallery", idea: "Empty shop windows rented to local artists by the week.", step: "Photograph every empty window in town.", tags: ["local", "story", "money"] },
    { id: "biz-7", title: "Price tags that explain themselves", idea: "Every product shows where its price goes: materials, wages, profit.", step: "Break down the price of one thing you sell or buy.", tags: ["money", "story", "teaching"] }
  ] },
  { topic: { id: "mus", name: "Music", color: "#b48cff" }, sub: { id: "mus-s", name: "Recording", ideas: ["mus-1", "mus-6", "mus-7"] }, ideas: [
    { id: "mus-1", title: "Walk-to-work beat", idea: "A song built only from the sounds of my walk to work.", step: "Record your walk tomorrow with your phone in your pocket.", tags: ["sound", "outdoors", "habit"] },
    { id: "mus-2", title: "Park choir, no auditions", idea: "A choir that meets in a park and lets anyone sing.", step: "Pick a park and a time and tell five people.", tags: ["community", "sound", "outdoors"] },
    { id: "mus-3", title: "An EP about local streets", idea: "Every track is about one street in town.", step: "Write down five streets that mean something to you.", tags: ["local", "story", "sound"] },
    { id: "mus-4", title: "Learn guitar backwards", idea: "Start with the solo you love, then learn the basics it uses.", step: "Pick the solo and find its first four notes.", tags: ["teaching", "habit"] },
    { id: "mus-5", title: "Live busking map", idea: "A map of who's playing where in town right now.", step: "Ask two buskers if they'd post their spot.", tags: ["local", "sound", "community"] },
    { id: "mus-6", title: "Kitchen percussion pack", idea: "A beat pack recorded only from pots, pans and cutlery.", step: "Record ten kitchen hits tonight.", tags: ["sound", "food"] },
    { id: "mus-7", title: "A one-minute song a day", idea: "Write and record a 60-second song every day for a month.", step: "Do day one before bed.", tags: ["habit", "time", "sound"] }
  ] },
  { topic: { id: "fit", name: "Fitness", color: "#ff7a59" }, sub: { id: "fit-s", name: "Running", ideas: ["fit-1", "fit-3", "fit-7"] }, ideas: [
    { id: "fit-1", title: "Couch to hill", idea: "Like couch-to-5k, but the goal is walking up the nearest big hill.", step: "Find the nearest hill and how long the walk is.", tags: ["outdoors", "habit"] },
    { id: "fit-2", title: "Gym buddies by timetable", idea: "Pair people whose free hours overlap, not whose goals match.", step: "Ask a friend which mornings they're free.", tags: ["community", "time"] },
    { id: "fit-3", title: "Run club that ends at a café", idea: "Every route finishes at a different independent café.", step: "Plan one 5k route that ends at a café.", tags: ["community", "local", "food"] },
    { id: "fit-4", title: "Five-minute desk workouts", idea: "Tiny workouts timed to fit between calls.", step: "Do one between your next two calls.", tags: ["time", "habit"] },
    { id: "fit-5", title: "Teach your parents to lift", idea: "A beginner strength plan written for people over 60.", step: "Ask a parent what they find hard to lift.", tags: ["teaching", "story"] },
    { id: "fit-6", title: "Steps into savings", idea: "Every 10,000 steps moves £1 into a savings pot.", step: "Set up a savings pot and try it for a week.", tags: ["money", "habit"] },
    { id: "fit-7", title: "Litter-pick running", idea: "Run a route and pick up litter as you go.", step: "Take a bag on your next run.", tags: ["outdoors", "local", "community"] }
  ] },
  { topic: { id: "yt", name: "YouTube", color: "#ff5c8a" }, sub: { id: "yt-s", name: "Series", ideas: ["yt-2", "yt-3", "yt-7"] }, ideas: [
    { id: "yt-1", title: "Why things cost that much", idea: "Videos breaking down the price of everyday things.", step: "Script one video about the price of a coffee.", tags: ["money", "teaching", "story"] },
    { id: "yt-2", title: "One street, one year", idea: "Film the same street once a week for a year.", step: "Pick the street and film week one.", tags: ["local", "story", "time"] },
    { id: "yt-3", title: "30 days to learn a skill", idea: "Film every attempt at a new skill and publish day 30.", step: "Choose the skill and film day one.", tags: ["habit", "teaching", "time"] },
    { id: "yt-4", title: "Silent walk vlogs", idea: "No talking, just the sounds of a walk somewhere new.", step: "Film one 20-minute walk with good audio.", tags: ["sound", "outdoors"] },
    { id: "yt-5", title: "Dinner for four on £5", idea: "A full dinner for four on £5, filmed in real time.", step: "Plan the shop and the recipe.", tags: ["food", "money"] },
    { id: "yt-6", title: "Strangers' best ideas", idea: "Ask people on the street for the idea they never did.", step: "Ask three people this week, even without a camera.", tags: ["story", "community"] },
    { id: "yt-7", title: "Behind the shop counter", idea: "Work a day in a different local shop each episode.", step: "Ask one shop owner if you can shadow them.", tags: ["local", "story"] }
  ] },
  { topic: { id: "trv", name: "Travel", color: "#4cc3ff" }, sub: { id: "trv-s", name: "Cheap trips", ideas: ["trv-1", "trv-5", "trv-7"] }, ideas: [
    { id: "trv-1", title: "Sleeper trains only", idea: "Holidays where every leg is an overnight train.", step: "Look up one sleeper route from your nearest city.", tags: ["outdoors", "time"] },
    { id: "trv-2", title: "House swap for skills", idea: "Swap homes and teach each other something while you're there.", step: "Write down one thing you could teach.", tags: ["community", "teaching"] },
    { id: "trv-3", title: "Walk a whole river", idea: "Follow one river from source to sea on foot.", step: "Find where your nearest river starts.", tags: ["outdoors", "story"] },
    { id: "trv-4", title: "Eat where locals work", idea: "A guide to the cafés near factories and hospitals, not tourist spots.", step: "Try one café near a hospital this week.", tags: ["food", "local"] },
    { id: "trv-5", title: "A tourist weekend at home", idea: "Plan a tourist weekend in the town you already live in.", step: "List three things tourists do in your town.", tags: ["local", "time"] },
    { id: "trv-6", title: "Postcards to future me", idea: "Send yourself a postcard from every trip, opened a year later.", step: "Buy a postcard on your next day out.", tags: ["story", "time", "habit"] },
    { id: "trv-7", title: "The £100 weekend", idea: "A full weekend away on £100, everything included.", step: "Price one cheap weekend from where you live.", tags: ["money", "outdoors"] }
  ] },
  { topic: { id: "food", name: "Food", color: "#ffa94d" }, sub: { id: "food-s", name: "Food nights", ideas: ["food-1", "food-4", "food-6"] }, ideas: [
    { id: "food-1", title: "Launderette supper club", idea: "Dinner served while the machines run.", step: "Ask a launderette owner about one evening.", tags: ["community", "local", "food"] },
    { id: "food-2", title: "Five lunches, one shop", idea: "A weekly box that makes five desk lunches from one shop.", step: "Plan five lunches from one £15 shop.", tags: ["food", "time", "money"] },
    { id: "food-3", title: "Grandparent recipe swap", idea: "Film grandparents cooking their one signature dish.", step: "Ask a grandparent what their dish is.", tags: ["story", "teaching", "food"] },
    { id: "food-4", title: "Foraging walks", idea: "Guided walks that end with cooking what you found.", step: "Learn three plants that grow near you.", tags: ["outdoors", "food", "teaching"] },
    { id: "food-5", title: "Ten-minute breakfasts", idea: "Learn one breakfast a week until it takes ten minutes.", step: "Pick this week's breakfast.", tags: ["habit", "time", "food"] },
    { id: "food-6", title: "Pay-what-you-think night", idea: "One night a month where the bill is up to the diner.", step: "Ask a café if they'd try one night.", tags: ["money", "community", "food"] },
    { id: "food-7", title: "Street food map", idea: "A map of every food van in town and when it's there.", step: "Note down every van you pass this week.", tags: ["local", "food"] }
  ] }
];


// Ideas with no topic: they float on their own at the edge of the web.
const FLOATING: Seed[] = [
  { id: "fl-1", title: "Phone-free Sunday club", idea: "Meet once a week, phones in a box, see what people do with the time.", tags: ["community", "habit"] },
  { id: "fl-2", title: "Postcode treasure hunt", idea: "A treasure hunt where every clue is hidden somewhere in one postcode.", tags: ["local", "story"] },
  { id: "fl-3", title: "Learn the neighbours' languages", idea: "Swap an hour of English for an hour of whatever my neighbours speak.", tags: ["teaching", "community"] },
  { id: "fl-4", title: "A bench with a question on it", idea: "Paint a different question on a park bench every week and see what people write back.", tags: ["local", "story", "outdoors"] },
  { id: "fl-5", title: "Receipts as a diary", idea: "Keep every receipt for a year and turn it into a record of what I actually did.", tags: ["money", "story", "habit"] }
];

// Plain words for each shared theme.
const THEME: Record<string, { word: string; about: string }> = {
  community: { word: "neighbours", about: "getting people to turn up and meet" },
  money: { word: "paying", about: "changing how people pay" },
  habit: { word: "every day", about: "small repeats that add up" },
  sound: { word: "recording", about: "everyday sounds as material" },
  outdoors: { word: "walks", about: "getting people outside" },
  teaching: { word: "teaching", about: "passing a skill on" },
  local: { word: "your town", about: "things that only work nearby" },
  story: { word: "a story", about: "turning ordinary things into a story" },
  time: { word: "spare time", about: "fitting into busy days" },
  food: { word: "food", about: "food as the reason to come" }
};

// Things people add to an idea later.
const ADD_ONS = [
  "Ask Sam about this, he tried something similar last year.", "Could start with just weekends to see if anyone comes.",
  "Worried it costs too much to get going. Need to price it properly.", "Check if the council needs a licence for this.",
  "Saw someone doing a version of this on TikTok, so people do want it.", "Maybe pair it with the café idea.",
  "Talked to Mum, she'd use it.", "What if it was free at first and paid later?", "Need a better name for it."
];

// A small random number generator that gives the same web for the same seed.
function rng(seed: number) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 };
}
const pairId = (a: string, b: string) => [a, b].sort().join("~");
const DAY = 86400e3;

export function makeDemoWeb(seed: number): WebData {
  const r = rng(seed), now = Date.now();
  const shuffle = <T,>(xs: T[]) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] } return a };
  const pools = shuffle(POOLS).slice(0, 4);
  const topics: Topic[] = pools.flatMap(p => [p.topic, { id: p.sub.id, name: p.sub.name, color: lighten(p.topic.color), parentId: p.topic.id }]);
  const dress = (s: Seed, topicId: string): Idea => {
    const verdict = r() < 0.25 ? "do" as const : r() < 0.2 ? "park" as const : undefined;
    const n = r() < 0.45 ? 1 + Math.floor(r() * 3) : 0, at = now - Math.floor(r() * 70) * DAY - Math.floor(r() * DAY);
    const addOns: AddOn[] = shuffle(ADD_ONS).slice(0, n).map((text, k) => ({ kind: r() < 0.5 ? "text" as const : "voice" as const, text, at: Math.min(now, at + (k + 1) * (1 + Math.floor(r() * 6)) * DAY) }));
    return { ...s, topicId, createdAt: at, lengthMs: r() < 0.12 ? 0 : 15000 + Math.floor(r() * 140000), said: r() < 0.18 ? 2 + Math.floor(r() * 2) : 1, verdict, step: verdict === "do" ? s.step : undefined, addOns };
  };
  const ideas: Idea[] = [
    ...pools.flatMap(p => shuffle(p.ideas).slice(0, 5 + Math.floor(r() * 3)).map(i => dress(i, p.sub.ideas.includes(i.id) ? p.sub.id : p.topic.id))),
    ...shuffle(FLOATING).slice(0, 3).map(i => dress(i, FLOAT))
  ];
  const rootId = (i: Idea) => (i.topicId === FLOAT ? FLOAT + i.id : topics.find(t => t.id === i.topicId)?.parentId || i.topicId);

  // Every pair of ideas that shares a theme could link. Pick some at random, but cap each idea at 3 lines
  // so the web stays readable, and make sure plenty cross between topics.
  const cands: { a: Idea; b: Idea; shared: string[] }[] = [];
  for (let i = 0; i < ideas.length; i++) for (let j = i + 1; j < ideas.length; j++) {
    const shared = (ideas[i].tags || []).filter(t => ideas[j].tags?.includes(t));
    if (shared.length) cands.push({ a: ideas[i], b: ideas[j], shared });
  }
  const degree = new Map<string, number>(), links: Link[] = [];
  const target = Math.round(ideas.length * 0.7);
  const link = (a: Idea, b: Idea, shared: string[]) => {
    const cross = rootId(a) !== rootId(b), sim = Math.round((0.54 + shared.length * 0.08 + r() * 0.1) * 100) / 100;
    links.push({ id: pairId(a.id, b.id), a: a.id, b: b.id, cross, sim, strength: sim >= 0.68 ? 3 : sim >= 0.6 ? 2 : 1, shared: shared.map(t => THEME[t].word),
      reason: `Both are about ${shared.map(t => THEME[t].about).join(", and ")}.` });
    degree.set(a.id, (degree.get(a.id) || 0) + 1); degree.set(b.id, (degree.get(b.id) || 0) + 1);
  };
  for (const c of shuffle(cands)) {
    if (links.length >= target) break;
    if ((degree.get(c.a.id) || 0) >= 3 || (degree.get(c.b.id) || 0) >= 3) continue;
    if (rootId(c.a) !== rootId(c.b) && r() < 0.3) continue;
    link(c.a, c.b, c.shared);
  }

  // Clusters: three ideas from at least two topics that share a theme.
  const constellations: Constellation[] = [];
  for (const tag of shuffle(Object.keys(THEME))) {
    if (constellations.length >= 2) break;
    const withTag = shuffle(ideas.filter(i => i.tags?.includes(tag) && !constellations.some(c => c.ideaIds.includes(i.id))));
    const pick: Idea[] = [];
    for (const i of withTag) {
      if (pick.length === 3) break;
      if (pick.length === 2 && new Set([...pick, i].map(rootId)).size < 2) continue;
      pick.push(i);
    }
    if (pick.length < 3 || new Set(pick.map(rootId)).size < 2) continue;
    for (let k = 0; k < 3; k++) { const a = pick[k], b = pick[(k + 1) % 3]; if (!links.some(l => l.id === pairId(a.id, b.id))) link(a, b, [tag]) }
    const n = new Set(pick.map(rootId)).size;
    constellations.push({ id: "c:" + pick.map(p => p.id).sort().join("+"), ideaIds: pick.map(p => p.id),
      title: THEME[tag].about[0].toUpperCase() + THEME[tag].about.slice(1), text: `3 ideas from ${n} topics sit close together in meaning. All three are about ${THEME[tag].about}.` });
  }
  return { topics, ideas, links, constellations };
}

// The demo's "Dig deeper" result: the real layout, clearly marked as made-up numbers (there are no sources in the demo).
export function demoReport(titles: string[]): Report {
  const t = titles.join(" + ");
  return {
    demo: true,
    summary: `${titles.length > 1 ? "Together, these two ideas" : "This idea"} could work as a small local service first, then a paid version once a few people keep coming back. The closest existing versions charge for convenience, not for the thing itself.`,
    found: [
      { point: "Two similar projects started in other cities in the last three years; one still runs, funded by a small monthly fee.", source: 0 },
      { point: "The one that closed said finding a regular spot was harder than finding customers.", source: 0 },
      { point: "Searches for the main phrase rise every spring and fall in winter.", source: 0 }
    ],
    similar: [
      { name: "Example Co-op", what: "A members' version of this in another city. Charges a monthly fee and runs weekends only.", source: 0 },
      { name: "Example App", what: `Does part of “${titles[0]}”, but only online and not local.`, source: 0 }
    ],
    numbers: [
      { title: "What similar services charge per month (example)", unit: "£", kind: "bar", note: "Made-up figures to show the layout.", source: 0, points: [{ label: "Co-op", value: 8 }, { label: "App", value: 4.99 }, { label: "Studio", value: 25 }, { label: "Market stall", value: 12 }] },
      { title: "Searches for the idea's main phrase (example)", unit: "index", kind: "line", note: "100 = the busiest month. Made-up figures.", source: 0, points: [{ label: "2021", value: 34 }, { label: "2022", value: 41 }, { label: "2023", value: 55 }, { label: "2024", value: 62 }, { label: "2025", value: 78 }] }
    ],
    directions: [
      { title: "Start as a weekend pop-up", why: "Both existing versions began part-time and only grew once they had regulars.", first_step: "Ask one place near you if you could use it for two hours on a Saturday." },
      { title: "Charge for convenience, not the thing", why: "The paid versions that survive charge for saving time, while the core stays cheap.", first_step: "Ask five people what they'd pay to not have to organise it themselves." }
    ],
    risks: [
      { risk: "People like the idea but don't turn up twice.", check: "Run it twice, two weeks apart, and count who comes back." },
      { risk: "A licence or insurance is needed.", check: "Look up your council's rules for this, which takes about 20 minutes." }
    ],
    questions: ["Would you still do this if it never made money?", `What's the smallest version of “${t}” you could try this month?`],
    sources: []
  };
}
