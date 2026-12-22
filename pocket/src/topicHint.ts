// Which of your topics a new idea probably belongs to, worked out on the phone from the words you've already used in each.
// No AI, no signal, nothing sent anywhere. It stays quiet unless one topic clearly fits: a wrong guess is worse than none.
import type { Note, Topic } from "./db";
import { keyWords } from "./recurrence";

// Words about when, how many and who say nothing about the topic.
const VAGUE = new Set(keyWords("day days week weekend month year time times today tomorrow tonight morning night evening minute hour monday tuesday wednesday thursday friday saturday sunday " +
  "january february march april may june july august september october november december before while never always every each everyone everything someone somebody something nothing nobody people person " +
  "first last next new old one two three first second another other own same different few least most how who which why where all any not but out off over only still start stop use using used try put work idea"));

export function suggestTopic(text: string, topics: Topic[], notes: Note[], self?: string): string | null {
  const said = new Set(keyWords(text).filter(w => !VAGUE.has(w))), known = new Set(topics.map(t => t.id));
  if (!said.size) return null;
  const seen = new Map<string, Map<string, number>>(); // word -> how many ideas in each topic use it
  for (const n of notes) {
    if (n.id === self || n.replyTo || !n.topicId || !known.has(n.topicId)) continue;
    for (const w of new Set(keyWords(`${n.title || ""} ${n.transcript || ""}`))) if (said.has(w)) {
      const at = seen.get(w) || new Map<string, number>(); at.set(n.topicId, (at.get(n.topicId) || 0) + 1); seen.set(w, at);
    }
  }
  const score = new Map<string, number>(), add = (id: string, s: number) => score.set(id, (score.get(id) || 0) + s);
  // A word counts for a topic by how much of its use is there, and for more the more often it's come up.
  for (const at of seen.values()) { const all = [...at.values()].reduce((a, b) => a + b, 0); for (const [id, c] of at) add(id, c / (all + 1)) }
  for (const t of topics) { const name = new Set(keyWords(t.name).filter(w => !VAGUE.has(w))), hit = [...name].filter(w => said.has(w)).length; if (hit) add(t.id, hit / name.size) } // you said its name

  // A topic and its subtopics compete together, then the best place inside the winner is chosen.
  const rootOf = (t: Topic) => (t.parentId && known.has(t.parentId) ? t.parentId : t.id), family = new Map<string, number>();
  for (const t of topics) family.set(rootOf(t), (family.get(rootOf(t)) || 0) + (score.get(t.id) || 0));
  const [best, next] = [...family].sort((a, b) => b[1] - a[1]);
  if (!best || best[1] < 1 || best[1] < (next?.[1] || 0) * 1.5) return null;
  return topics.find(t => t.id !== best[0] && rootOf(t) === best[0] && score.get(t.id)! > best[1] * 0.6)?.id ?? best[0];
}
