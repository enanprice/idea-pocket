// Made-up ideas for the demo. Four topics are picked at random from six, and ideas that share a theme
// get linked at random. In the real app the links will come from the AI comparing what you actually said.
import type { Constellation, Idea, Link, Topic, WebData } from "./types";

type Pool = { topic: Topic; ideas: Omit<Idea, "topicId">[] };

const POOLS: Pool[] = [
  { topic: { id: "biz", name: "Business", color: "#5fd39a" }, ideas: [
    { id: "biz-1", title: "Dog walks paid in coffee", idea: "Dog walkers get paid in café credit instead of cash.", why: "Cafés get new regulars and owners get cheap walks.", step: "Ask three cafés on your route if they'd try it.", tags: ["local", "money", "outdoors"] },
    { id: "biz-2", title: "Tool library on your street", idea: "Neighbours borrow drills and ladders from one shared shed.", why: "Most tools get used for a few minutes in their whole life.", step: "Count how many drills are on your road.", tags: ["community", "local", "money"] },
    { id: "biz-3", title: "Subscription for broken things", idea: "Pay monthly and someone fixes whatever breaks in your house.", why: "People hate finding a tradesperson more than paying one.", step: "Ask five friends what's broken at home right now.", tags: ["money", "time"] },
    { id: "biz-4", title: "Lunch-break mentoring", idea: "Book a 20-minute lunch with someone a few years ahead of you.", why: "Advice is cheaper over a sandwich than in a course.", step: "Message two people you'd want to have lunch with.", tags: ["teaching", "community", "food"] },
    { id: "biz-5", title: "Walking meetings app", idea: "Turns a one-to-one call into a planned walking route for both people.", why: "Meetings feel shorter and people actually move.", step: "Take your next call on a walk and time it.", tags: ["outdoors", "habit", "time"] },
    { id: "biz-6", title: "Shop-window gallery", idea: "Empty shop windows rented to local artists by the week.", why: "Landlords get rent and the high street looks alive.", step: "Photograph every empty window in town.", tags: ["local", "story", "money"] },
    { id: "biz-7", title: "Price tags that explain themselves", idea: "Every product shows where its price goes: materials, wages, profit.", why: "People trust what they understand.", step: "Break down the price of one thing you sell or buy.", tags: ["money", "story", "teaching"] }
  ] },
  { topic: { id: "mus", name: "Music", color: "#b48cff" }, ideas: [
    { id: "mus-1", title: "Walk-to-work beat", idea: "A song built only from the sounds of my walk to work.", why: "It turns a boring commute into material.", step: "Record your walk tomorrow with your phone in your pocket.", tags: ["sound", "outdoors", "habit"] },
    { id: "mus-2", title: "Park choir, no auditions", idea: "A choir that meets in a park and lets anyone sing.", why: "Most people would sing if nobody judged them.", step: "Pick a park and a time and tell five people.", tags: ["community", "sound", "outdoors"] },
    { id: "mus-3", title: "An EP about local streets", idea: "Every track is about one street in town.", why: "Local stories get shared by local people.", step: "Write down five streets that mean something to you.", tags: ["local", "story", "sound"] },
    { id: "mus-4", title: "Learn guitar backwards", idea: "Start with the solo you love, then learn the basics it uses.", why: "Motivation beats the right order.", step: "Pick the solo and find its first four notes.", tags: ["teaching", "habit"] },
    { id: "mus-5", title: "Live busking map", idea: "A map of who's playing where in town right now.", why: "Buskers get crowds and people find free music.", step: "Ask two buskers if they'd post their spot.", tags: ["local", "sound", "community"] },
    { id: "mus-6", title: "Kitchen percussion pack", idea: "A beat pack recorded only from pots, pans and cutlery.", why: "Producers love sounds nobody else has.", step: "Record ten kitchen hits tonight.", tags: ["sound", "food"] },
    { id: "mus-7", title: "A one-minute song a day", idea: "Write and record a 60-second song every day for a month.", why: "Volume teaches faster than polish.", step: "Do day one before bed.", tags: ["habit", "time", "sound"] }
  ] },
  { topic: { id: "fit", name: "Fitness", color: "#ff7a59" }, ideas: [
    { id: "fit-1", title: "Couch to hill", idea: "Like couch-to-5k, but the goal is walking up the nearest big hill.", why: "A view is a better finish line than a number.", step: "Find the nearest hill and how long the walk is.", tags: ["outdoors", "habit"] },
    { id: "fit-2", title: "Gym buddies by timetable", idea: "Pair people whose free hours overlap, not whose goals match.", why: "The real reason people skip is nobody's waiting for them.", step: "Ask a friend which mornings they're free.", tags: ["community", "time"] },
    { id: "fit-3", title: "Run club that ends at a café", idea: "Every route finishes at a different independent café.", why: "A coffee at the end gets people to turn up.", step: "Plan one 5k route that ends at a café.", tags: ["community", "local", "food"] },
    { id: "fit-4", title: "Five-minute desk workouts", idea: "Tiny workouts timed to fit between calls.", why: "Nobody has an hour, everybody has five minutes.", step: "Do one between your next two calls.", tags: ["time", "habit"] },
    { id: "fit-5", title: "Teach your parents to lift", idea: "A beginner strength plan written for people over 60.", why: "Strength is what keeps older people independent.", step: "Ask a parent what they find hard to lift.", tags: ["teaching", "story"] },
    { id: "fit-6", title: "Steps into savings", idea: "Every 10,000 steps moves £1 into a savings pot.", why: "Two good habits for the effort of one.", step: "Set up a savings pot and try it for a week.", tags: ["money", "habit"] },
    { id: "fit-7", title: "Litter-pick running", idea: "Run a route and pick up litter as you go.", why: "Exercise that leaves the place better.", step: "Take a bag on your next run.", tags: ["outdoors", "local", "community"] }
  ] },
  { topic: { id: "yt", name: "YouTube", color: "#ff5c8a" }, ideas: [
    { id: "yt-1", title: "Why things cost that much", idea: "Videos breaking down the price of everyday things.", why: "Everyone wonders, nobody explains it simply.", step: "Script one video about the price of a coffee.", tags: ["money", "teaching", "story"] },
    { id: "yt-2", title: "One street, one year", idea: "Film the same street once a week for a year.", why: "Slow change is strangely gripping.", step: "Pick the street and film week one.", tags: ["local", "story", "time"] },
    { id: "yt-3", title: "30 days to learn a skill", idea: "Film every attempt at a new skill and publish day 30.", why: "People love watching someone get better.", step: "Choose the skill and film day one.", tags: ["habit", "teaching", "time"] },
    { id: "yt-4", title: "Silent walk vlogs", idea: "No talking, just the sounds of a walk somewhere new.", why: "People use them to calm down and fall asleep.", step: "Film one 20-minute walk with good audio.", tags: ["sound", "outdoors"] },
    { id: "yt-5", title: "Dinner for four on £5", idea: "A full dinner for four on £5, filmed in real time.", why: "Cheap and real beats perfect and expensive.", step: "Plan the shop and the recipe.", tags: ["food", "money"] },
    { id: "yt-6", title: "Strangers' best ideas", idea: "Ask people on the street for the idea they never did.", why: "Everyone has one and nobody asks.", step: "Ask three people this week, even without a camera.", tags: ["story", "community"] },
    { id: "yt-7", title: "Behind the shop counter", idea: "Work a day in a different local shop each episode.", why: "Local businesses share it and locals watch.", step: "Ask one shop owner if you can shadow them.", tags: ["local", "story"] }
  ] },
  { topic: { id: "trv", name: "Travel", color: "#4cc3ff" }, ideas: [
    { id: "trv-1", title: "Sleeper trains only", idea: "Holidays where every leg is an overnight train.", why: "You wake up somewhere new without losing a day.", step: "Look up one sleeper route from your nearest city.", tags: ["outdoors", "time"] },
    { id: "trv-2", title: "House swap for skills", idea: "Swap homes and teach each other something while you're there.", why: "Free stay, and you come back knowing something.", step: "Write down one thing you could teach.", tags: ["community", "teaching"] },
    { id: "trv-3", title: "Walk a whole river", idea: "Follow one river from source to sea on foot.", why: "A trip with a built-in story and an end.", step: "Find where your nearest river starts.", tags: ["outdoors", "story"] },
    { id: "trv-4", title: "Eat where locals work", idea: "A guide to the cafés near factories and hospitals, not tourist spots.", why: "Workers know the best cheap food.", step: "Try one café near a hospital this week.", tags: ["food", "local"] },
    { id: "trv-5", title: "A tourist weekend at home", idea: "Plan a tourist weekend in the town you already live in.", why: "Most people have never seen their own town properly.", step: "List three things tourists do in your town.", tags: ["local", "time"] },
    { id: "trv-6", title: "Postcards to future me", idea: "Send yourself a postcard from every trip, opened a year later.", why: "A slow, physical diary.", step: "Buy a postcard on your next day out.", tags: ["story", "time", "habit"] },
    { id: "trv-7", title: "The £100 weekend", idea: "A full weekend away on £100, everything included.", why: "Limits make trips more interesting.", step: "Price one cheap weekend from where you live.", tags: ["money", "outdoors"] }
  ] },
  { topic: { id: "food", name: "Food", color: "#f2c94c" }, ideas: [
    { id: "food-1", title: "Launderette supper club", idea: "Dinner served while the machines run.", why: "A dead hour becomes a night out.", step: "Ask a launderette owner about one evening.", tags: ["community", "local", "food"] },
    { id: "food-2", title: "Five lunches, one shop", idea: "A weekly box that makes five desk lunches from one shop.", why: "Saves money and the daily 'what's for lunch'.", step: "Plan five lunches from one £15 shop.", tags: ["food", "time", "money"] },
    { id: "food-3", title: "Grandparent recipe swap", idea: "Film grandparents cooking their one signature dish.", why: "Recipes and stories that would otherwise vanish.", step: "Ask a grandparent what their dish is.", tags: ["story", "teaching", "food"] },
    { id: "food-4", title: "Foraging walks", idea: "Guided walks that end with cooking what you found.", why: "People want to learn it but are scared of getting it wrong.", step: "Learn three plants that grow near you.", tags: ["outdoors", "food", "teaching"] },
    { id: "food-5", title: "Ten-minute breakfasts", idea: "Learn one breakfast a week until it takes ten minutes.", why: "A small habit that fixes every morning.", step: "Pick this week's breakfast.", tags: ["habit", "time", "food"] },
    { id: "food-6", title: "Pay-what-you-think night", idea: "One night a month where the bill is up to the diner.", why: "People are fairer than you'd expect, and it gets talked about.", step: "Ask a café if they'd try one night.", tags: ["money", "community", "food"] },
    { id: "food-7", title: "Street food map", idea: "A map of every food van in town and when it's there.", why: "Vans move, so people can never find them.", step: "Note down every van you pass this week.", tags: ["local", "food"] }
  ] }
];

// What each shared theme means, in plain words.
const THEME: Record<string, { reason: string; you: string; big: string }> = {
  community: { reason: "Both get strangers doing something together. They're really the same move: give people a reason to turn up and meet.", you: "bringing people together", big: "a regular meet-up that does all of them in one place, at one time" },
  money: { reason: "Both play with how people pay. They change what money is swapped for, not how much of it there is.", you: "rethinking how people pay", big: "one small business where the way people pay is the whole hook" },
  habit: { reason: "Both are built on small repeats that add up. The daily version is tiny, and that's why it works.", you: "small daily habits", big: "a 30-day challenge that combines them, tracked or filmed as you go" },
  sound: { reason: "Both treat everyday sound as material. They start from noise most people ignore.", you: "everyday sound", big: "one sound project recorded entirely on your walks" },
  outdoors: { reason: "Both get you outside on purpose. A walk or a route is the main ingredient.", you: "getting outside", big: "one route where all of these happen along the way" },
  teaching: { reason: "Both pass a skill from one person to another. They're teaching dressed up as something else.", you: "teaching people things", big: "a short course taught in the real places these ideas happen" },
  local: { reason: "Both are tied to where you live. They only work because they're small and nearby.", you: "your own town", big: "a guide to your town that ties them all together" },
  story: { reason: "Both are really about telling a story. They turn ordinary things into something people want to follow.", you: "telling stories", big: "a series that follows these ideas as one story" },
  time: { reason: "Both fit into the time people actually have. They're built around busy days.", you: "saving people time", big: "one service built around a busy person's ten spare minutes" },
  food: { reason: "Both use food as the excuse. Something to eat is what brings people in.", you: "food", big: "a food night that pulls all of them into one evening" }
};

// A small random number generator that gives the same web for the same seed.
function rng(seed: number) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 };
}
const pairId = (a: string, b: string) => [a, b].sort().join("~");

export function makeDemoWeb(seed: number): WebData {
  const r = rng(seed);
  const shuffle = <T,>(xs: T[]) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] } return a };
  const pools = shuffle(POOLS).slice(0, 4);
  const topics = pools.map(p => p.topic);
  const ideas: Idea[] = pools.flatMap(p => shuffle(p.ideas).slice(0, 5 + Math.floor(r() * 3)).map(i => ({ ...i, topicId: p.topic.id })));
  const name = (id: string) => ideas.find(i => i.id === id)!.title;

  // Every pair of ideas that shares a theme could link. Pick some at random, but cap each idea at 3 lines
  // so the web stays readable, and make sure plenty cross between topics.
  const cands: { a: Idea; b: Idea; shared: string[] }[] = [];
  for (let i = 0; i < ideas.length; i++) for (let j = i + 1; j < ideas.length; j++) {
    const shared = (ideas[i].tags || []).filter(t => ideas[j].tags?.includes(t));
    if (shared.length) cands.push({ a: ideas[i], b: ideas[j], shared });
  }
  const degree = new Map<string, number>(), links: Link[] = [];
  const target = Math.round(ideas.length * 0.65);
  for (const c of shuffle(cands)) {
    if (links.length >= target) break;
    if ((degree.get(c.a.id) || 0) >= 3 || (degree.get(c.b.id) || 0) >= 3) continue;
    const cross = c.a.topicId !== c.b.topicId;
    if (cross && r() < 0.3) continue; // lean towards links across topics: they're the interesting ones
    const tag = c.shared[Math.floor(r() * c.shared.length)], th = THEME[tag];
    links.push({
      id: pairId(c.a.id, c.b.id), a: c.a.id, b: c.b.id, cross, strength: Math.min(3, c.shared.length),
      reason: `“${c.a.title}” and “${c.b.title}”: ${th.reason}`,
      person: cross ? `You keep coming back to ${th.you}, even in different topics. That says more about you than either idea does on its own.` : undefined
    });
    degree.set(c.a.id, (degree.get(c.a.id) || 0) + 1); degree.set(c.b.id, (degree.get(c.b.id) || 0) + 1);
  }

  // Constellations: three ideas from at least two topics that share a theme, joined into one bigger idea.
  const constellations: Constellation[] = [];
  for (const tag of shuffle(Object.keys(THEME))) {
    if (constellations.length >= 2) break;
    const withTag = shuffle(ideas.filter(i => i.tags?.includes(tag) && !constellations.some(c => c.ideaIds.includes(i.id))));
    const pick: Idea[] = [];
    for (const i of withTag) {
      if (pick.length === 3) break;
      if (pick.length === 2 && new Set([...pick, i].map(p => p.topicId)).size < 2) continue; // the third must bring a second topic
      pick.push(i);
    }
    if (pick.length < 3 || new Set(pick.map(p => p.topicId)).size < 2) continue;
    // make sure the three are joined by lines
    for (let k = 0; k < 3; k++) {
      const a = pick[k], b = pick[(k + 1) % 3], id = pairId(a.id, b.id);
      if (!links.some(l => l.id === id)) {
        const cross = a.topicId !== b.topicId, th = THEME[tag];
        links.push({ id, a: a.id, b: b.id, cross, strength: 2, reason: `“${a.title}” and “${b.title}”: ${th.reason}`, person: cross ? `You keep coming back to ${th.you}, even in different topics. That says more about you than either idea does on its own.` : undefined });
      }
    }
    const th = THEME[tag], [a, b, c] = pick.map(p => p.id);
    constellations.push({
      id: "c:" + [a, b, c].sort().join("+"), ideaIds: [a, b, c],
      title: `${tag[0].toUpperCase()}${tag.slice(1)}: one idea from three`,
      text: `Take “${name(a)}”, “${name(b)}” and “${name(c)}”. The thread running through them is ${th.you}. Put together, they make ${th.big}.`,
      step: "Try the smallest version this week: one evening, three friends, and see who comes back."
    });
  }
  return { topics, ideas, links, constellations };
}

// A canned reply for the demo chat. The real app sends the question and the linked notes to Claude.
export function demoReply(question: string, context: { titles: string[]; whys: string[]; steps: string[] }): string {
  const q = question.toLowerCase();
  const head = "(Demo reply: in the real app, Claude answers this using your actual notes.)\n\n";
  if (/start|first|begin|how|step/.test(q))
    return head + `Start with whichever is cheapest to test. For example: ${context.steps.filter(Boolean)[0] || "try a tiny version this week"} If that gets a reaction, bolt on “${context.titles[1] || context.titles[0]}” next.`;
  if (/why|matter|point|worth/.test(q))
    return head + context.whys.filter(Boolean).map((w, i) => `“${context.titles[i]}”: ${w}`).join("\n") + "\n\nTogether, each one covers what the other is missing.";
  if (/money|cost|price|earn|make/.test(q))
    return head + "Both could start for almost nothing. Charge for the part people already pay for elsewhere, and keep the new part free until it proves itself.";
  return head + `The common ground is that ${context.titles.map(t => `“${t}”`).join(" and ")} solve the same problem from different sides. Ask me how to start, why it matters, or how it could make money.`;
}
