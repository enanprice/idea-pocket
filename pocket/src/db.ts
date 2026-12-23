// Everything Twiceover keeps on the phone, in the browser's built-in database (IndexedDB), via the Dexie library.
//
// The tables:
//  - notes:  one row per idea (when, how long, which topic, sync status). Small, so lists stay fast.
//  - audio:  the recording itself, one per note, kept apart from notes so a list never loads every recording.
//  - topics: the topics you make.
//  - drafts: pieces of a recording that's still going, saved every second. If the app is killed mid-recording,
//            these get stitched back into a note the next time Twiceover opens.
//  - deletions: notes (and topics) you deleted that the server still has. Sync deletes them there too, then forgets them.
//  - bin: Recently deleted, for 30 days.
//  - research: "Dig deeper" reports, one per idea or link, kept on this phone.
import { softer } from "./paletteMove";
import Dexie, { type EntityTable } from "dexie";
import { wordsTitle } from "./speech";

// local = only on this phone; uploaded = the server has the audio (step 2); transcribed = it has text (step 3)
export type Importance = 0 | 1 | 2; // normal, big, huge
export type NoteStatus = "local" | "uploaded" | "transcribed";

export type Note = {
  id: string;
  createdAt: number;   // when you started talking (milliseconds since 1970)
  durationMs: number;
  mime: string;        // the audio format, e.g. audio/mp4
  size: number;        // bytes
  topicId: string | null; // null = Unsorted
  status: NoteStatus;
  recovered?: boolean; // true if it was rescued after the app was cut off mid-recording
  remotePath?: string; // where the audio lives on the server, once uploaded
  attempts?: number;   // failed upload tries in a row
  nextTryAt?: number;  // don't retry before this (unless you tap Sync now)
  syncError?: string;  // why the last upload failed
  noLocalAudio?: boolean; // came down from the server; the audio is fetched when you play it
  transcript?: string; // what you said, written out by the server (step 3)
  title?: string;
  tAttempts?: number;
  wordsBy?: "phone"; // written out free by the phone while recording (less accurate than the AI)
  eNextTryAt?: number; // step 6: when to try fingerprinting this idea again (after a failure or today's limit)  // failed transcription tries in a row
  tNextTryAt?: number; // don't ask the server to write it out again before this
  tError?: string;     // why the last transcription failed
  dirty?: number;      // changed on this phone (title, topic) since the server last heard; when it changed
  by?: string;         // the account it was last synced with. One that account's server no longer has was deleted on another phone.
  noAudio?: boolean;   // there's no recording at all (some notes brought in from the old app)
  importedFrom?: "old"; // brought in from the old Idea Pocket
  idea?: string; why?: string; nextStep?: string; // the old app's AI summary (nextStep is also step 5's "first step")
  // Step 5: the decision. Undecided notes (and parked ones whose time is up) wait in Review.
  decision?: Decision;
  decidedAt?: number;
  parkUntil?: number;  // parked: comes back to Review after this
  importance?: Importance; // you chose how big its moon is. Unset = never touched (counts as normal)
  doneAt?: number;     // a "do" whose first step you've ticked off
  replyTo?: string;    // an add-on to an idea (said or written): the id of the idea it's about. Add-ons aren't ideas of their own.
};
export type Decision = "do" | "park" | "kill";
export type Audio = { id: string; blob: Blob };
// A topic can sit under one other topic (a subtopic). Only one level deep, so the Library and the web stay readable.
// color: picked by you, or by the AI from what the topic is about (Settings); unset = the next colour in the palette.
// dirty: changed on this phone since the server last had it (new, renamed, moved or recoloured), so the next sync sends it.
// by: the account it was last synced with. A topic that account's server no longer has was deleted on another phone.
export type Topic = { id: string; name: string; createdAt: number; parentId?: string | null; color?: string; colorBy?: "you" | "ai" | "guess"; dirty?: 1; by?: string };
export type Deletion = { id: string; remotePath?: string; kind?: "topic"; after?: number }; // after: don't tell the server until then (Undo is still showing)
// "Dig deeper": what the AI found when it researched an idea (or the link between two). See src/research.ts.
export type ResearchRow = { id: string; at: number; report: unknown };
// Step 6: an idea's "meaning fingerprint" (512 numbers from OpenAI), and how alike two ideas are (0 to 1).
// Both stay on this phone; the server never stores them. `linked` = already compared with every other idea.
export type Vector = { id: string; v: number[]; linked?: 0 | 1; src?: "words" }; // src "words": the free fingerprint made on the phone
// Recently deleted: an idea and what was added to it. Recordings stay in `audio` until it's gone for good.
export type Binned = { id: string; at: number; notes: Note[]; vector?: Vector; links: Link[] };
export type Link = { key: string; a: string; b: string; sim: number; rejected?: 1 }; // key = "a|b" with a < b
export type DraftChunk = { seq?: number; draftId: string; startedAt: number; mime: string; topicId: string | null; replyTo?: string; blob: Blob };

export class PocketDB extends Dexie {
  notes!: EntityTable<Note, "id">;
  audio!: EntityTable<Audio, "id">;
  topics!: EntityTable<Topic, "id">;
  drafts!: EntityTable<DraftChunk, "seq">;
  deletions!: EntityTable<Deletion, "id">;
  vectors!: EntityTable<Vector, "id">;
  links!: EntityTable<Link, "key">;
  research!: EntityTable<ResearchRow, "id">;
  bin!: EntityTable<Binned, "id">;
  constructor(name = "pocket") {
    super(name);
    this.version(1).stores({
      notes: "id, createdAt, topicId, status",
      audio: "id",
      topics: "id, name",
      drafts: "++seq, draftId"
    });
    this.version(2).stores({ deletions: "id" }); // step 2: remember deletions until the server has them
    this.version(3).stores({ vectors: "id", links: "key, a, b" }); // step 6: spotting repeats
    this.version(4).stores({ research: "id" }); // "Dig deeper" reports
    // Topics now only upload when they've changed (see sync.ts). Send every topic once so the server is up to date,
    // and move the old bright colours to the softer set.
    this.version(5).stores({}).upgrade(tx => tx.table("topics").toCollection().modify((t: Topic) => { t.dirty = 1; if (t.color) t.color = softer(t.color) }));
    this.version(6).stores({ bin: "id, at" }); // Recently deleted
  }
}

export const db = new PocketDB();
export const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

// Save a finished recording: the note, its audio and the clearing of its draft pieces happen together, or not at all.
// (If the phone died halfway, the draft pieces would still be there and get recovered: a duplicate, never a loss.)
export async function saveRecording(d: PocketDB, r: { blob: Blob; mime: string; startedAt: number; durationMs: number; topicId: string | null; recovered?: boolean; draftId?: string; replyTo?: string; words?: string }): Promise<Note> {
  const words = r.words?.replace(/\s+/g, " ").trim(); // what the phone heard while recording (free writing-out), if anything
  const note: Note = { id: newId(), createdAt: r.startedAt, durationMs: r.durationMs, mime: r.mime, size: r.blob.size, topicId: r.topicId, status: "local", ...(r.recovered ? { recovered: true } : {}), ...(r.replyTo ? { replyTo: r.replyTo } : {}),
    ...(words ? { transcript: words, title: r.replyTo ? undefined : wordsTitle(words), wordsBy: "phone" as const } : {}) };
  await d.transaction("rw", d.notes, d.audio, d.drafts, async () => {
    await d.notes.add(note);
    await d.audio.add({ id: note.id, blob: r.blob });
    if (r.draftId) await d.drafts.where("draftId").equals(r.draftId).delete();
  });
  return note;
}

// Ideas the server hasn't got yet, or has an older version of, plus deletions it hasn't heard about.
export const countWaiting = async (d: PocketDB) => (await d.notes.filter(n => n.status === "local" || !!n.dirty).count()) + (await d.deletions.count());

// Delete a note (and what was added to it). It waits in Recently deleted for 30 days; its recording stays where it is
// until then. If the server already has it, leave a marker so sync deletes it there too (otherwise the next sync would
// bring it straight back).
// `holdMs`: how long sync waits before telling the server, while Undo is showing.
export const BIN_DAYS = 30;
export async function deleteNote(d: PocketDB, id: string, holdMs = 0) { await removeNote(d, id, true, holdMs); return () => restoreNote(d, id) }
// Deleted on another phone: the server already knows, and that phone has it in its Recently deleted.
export async function dropNote(d: PocketDB, id: string) { await removeNote(d, id, false) }
async function removeNote(d: PocketDB, id: string, here: boolean, holdMs = 0) {
  await d.transaction("rw", [d.notes, d.audio, d.deletions, d.vectors, d.links, d.bin, d.research], async () => {
    const notes = [await d.notes.get(id), ...await d.notes.filter(n => n.replyTo === id).toArray()].filter((n): n is Note => !!n), ids = notes.map(n => n.id);
    if (!notes.length) return;
    const links = [...await d.links.where("a").equals(id).toArray(), ...await d.links.where("b").equals(id).toArray()];
    if (here) {
      await d.bin.put({ id, at: Date.now(), notes, vector: await d.vectors.get(id), links });
      for (const n of notes) if (n.status !== "local") await d.deletions.put({ id: n.id, remotePath: n.remotePath, ...(holdMs ? { after: Date.now() + holdMs } : {}) });
    } else { await d.audio.bulkDelete(ids); for (const x of ids) await forget(d, x) }
    await d.notes.bulkDelete(ids); await d.vectors.delete(id); await d.links.bulkDelete(links.map(l => l.key));
  });
}

// Put a deleted idea back, with everything that was added to it.
export async function restoreNote(d: PocketDB, id: string) {
  await d.transaction("rw", [d.notes, d.audio, d.topics, d.deletions, d.vectors, d.links, d.bin], async () => {
    const row = await d.bin.get(id); if (!row) return;
    await d.bin.delete(id);
    if (await d.notes.get(id)) return; // it already came back from another phone
    for (const n of row.notes) {
      const marker = await d.deletions.get(n.id), audio = !!(await d.audio.get(n.id));
      const back: Note = { ...n, noLocalAudio: audio ? undefined : n.noLocalAudio };
      // An add-on whose idea has gone comes back as an idea of its own, and a topic that has gone means no topic.
      if (n.replyTo && n.replyTo !== id && !(await d.notes.get(n.replyTo))) back.replyTo = undefined;
      if (n.topicId && !(await d.topics.get(n.topicId))) back.topicId = null;
      // The server was told, or is being told right now: send it again as if new. (A recording still only on the server
      // means it hasn't been: sync brings those down first.)
      const onlyThere = !!marker && !!n.noLocalAudio && !audio;
      if (n.status !== "local" && !(marker?.after && marker.after > Date.now()) && !onlyThere)
        Object.assign(back, { status: "local", remotePath: undefined, by: undefined, dirty: undefined, attempts: undefined, nextTryAt: undefined, syncError: undefined, ...(audio ? {} : { noAudio: true, noLocalAudio: undefined }) });
      else if (back.topicId !== n.topicId || back.replyTo !== n.replyTo) back.dirty = Date.now();
      await d.notes.put(back); await d.deletions.delete(n.id);
    }
    if (row.vector) await d.vectors.put({ ...row.vector, linked: 0 }); // compare it with what you've said since
    for (const l of row.links) if (l.rejected || await d.notes.get(l.a === id ? l.b : l.a)) await d.links.put(l);
  });
}
// The plan, answers and research about an idea, including research on its links ("plan:id", "id", "link:a~b").
const forget = (d: PocketDB, id: string) => d.research.filter(r => r.id.split(/[:~]/).includes(id)).delete();
// Gone for good: one idea, or everything older than 30 days.
export async function emptyBin(d: PocketDB, ids?: string[]) {
  await d.transaction("rw", [d.notes, d.audio, d.bin, d.research], async () => {
    const rows = ids ? await d.bin.bulkGet(ids) : await d.bin.where("at").below(Date.now() - BIN_DAYS * 86400e3).toArray();
    for (const r of rows) if (r) { await d.bin.delete(r.id); for (const n of r.notes) if (!(await d.notes.get(n.id))) { await d.audio.delete(n.id); await forget(d, n.id) } }
  });
}

// Any draft pieces still here belong to a recording that never finished properly. Turn each into a note.
// `activeDraftId` is skipped: that's a recording happening right now.
// `busyMs`: also skip one that was still growing this recently: it may be recording in another tab right now.
export async function recoverDrafts(d: PocketDB, activeDraftId?: string, busyMs = 0): Promise<Note[]> {
  const chunks = await d.drafts.orderBy("seq").toArray();
  const byDraft = new Map<string, DraftChunk[]>();
  for (const c of chunks) if (c.draftId !== activeDraftId) byDraft.set(c.draftId, [...(byDraft.get(c.draftId) || []), c]);
  const out: Note[] = [];
  for (const [draftId, parts] of byDraft) {
    if (busyMs && Math.abs(Date.now() - (parts[0].startedAt + parts.length * 1000)) < busyMs) continue;
    const first = parts[0], blob = new Blob(parts.map(p => p.blob), { type: first.mime });
    // We don't know exactly when it stopped; one piece is saved per second, so the count is a close guess.
    if (blob.size > 0) out.push(await saveRecording(d, { blob, mime: first.mime, startedAt: first.startedAt, durationMs: parts.length * 1000, topicId: first.topicId, recovered: true, draftId, replyTo: first.replyTo }));
    else await d.drafts.where("draftId").equals(draftId).delete();
  }
  return out;
}

// A new topic, or a subtopic when `parentId` is given. Same name in the same place = the one you already have.
export async function addTopic(d: PocketDB, name: string, parentId: string | null = null): Promise<Topic> {
  const clean = name.replace(/\s+/g, " ").trim().slice(0, 40);
  const all = await d.topics.toArray();
  const parent = parentId ? all.find(t => t.id === parentId) : undefined;
  const under = parent ? (parent.parentId || parent.id) : null; // a subtopic of a subtopic goes under the main topic
  const existing = all.find(t => t.name.toLowerCase() === clean.toLowerCase() && (t.parentId || null) === under);
  if (existing) return existing;
  const t: Topic = { id: newId(), name: clean, createdAt: Date.now(), ...(under ? { parentId: under } : {}), dirty: 1 };
  await d.topics.add(t);
  return t;
}

// Rename a topic, move it under another (or back to the top), or set its colour.
// A topic that has subtopics of its own can't become a subtopic (that would make three levels).
export async function editTopic(d: PocketDB, id: string, patch: { name?: string; parentId?: string | null; color?: string; colorBy?: Topic["colorBy"] }) {
  const all = await d.topics.toArray(), t = all.find(x => x.id === id); if (!t) return;
  const p = { ...patch };
  if (p.name !== undefined) p.name = p.name.replace(/\s+/g, " ").trim().slice(0, 40) || t.name;
  if (p.parentId !== undefined) {
    const parent = p.parentId ? all.find(x => x.id === p.parentId) : undefined;
    if (!parent || parent.id === id || parent.parentId || all.some(x => x.parentId === id)) p.parentId = null;
  }
  await d.topics.update(id, { ...p, dirty: 1 });
}

// Delete a topic. Its ideas move up into its main topic if it was a subtopic, otherwise they float free (no topic).
// Its own subtopics become topics of their own. No idea is ever deleted with it.
export async function deleteTopic(d: PocketDB, id: string) { await removeTopic(d, id, true) }

// The same, for a topic deleted on another phone: its ideas move the same way they did there, and there's nothing to
// tell the server (it already knows).
export async function dropTopic(d: PocketDB, id: string) { await removeTopic(d, id, false) }

async function removeTopic(d: PocketDB, id: string, tellServer: boolean) {
  const t = await d.topics.get(id), home = t?.parentId && (await d.topics.get(t.parentId)) ? t.parentId : null;
  const notes = await d.notes.where("topicId").equals(id).toArray();
  for (const n of notes) await editNote(d, n.id, { topicId: home });
  await d.transaction("rw", d.topics, d.deletions, async () => {
    await d.topics.where("id").anyOf((await d.topics.filter(t => t.parentId === id).primaryKeys()) as string[]).modify({ parentId: null, dirty: 1 });
    await d.topics.delete(id);
    if (tellServer) await d.deletions.put({ id, kind: "topic" });
  });
}

// The topic and, for a subtopic, the topic it sits under: "Music › Lyrics".
export function topicPath(topics: Topic[], id: string | null): string {
  const t = id ? topics.find(x => x.id === id) : undefined;
  if (!t) return "No topic";
  const parent = t.parentId ? topics.find(x => x.id === t.parentId) : undefined;
  return parent ? `${parent.name} › ${t.name}` : t.name;
}

// Typed instead of said: an add-on to `parent`, or with no parent a new idea of its own (it gets a topic next, like a recording).
// Stored like a recording with no audio, so it backs up the same way.
export async function addWritten(d: PocketDB, parent: Note | null, text: string): Promise<Note> {
  const clean = text.replace(/[ \t]+/g, " ").trim().slice(0, 4000);
  const note: Note = { id: newId(), createdAt: Date.now(), durationMs: 0, mime: "text/plain", size: 0, topicId: parent?.topicId ?? null, status: "local", noAudio: true, transcript: clean, ...(parent ? { replyTo: parent.id } : {}) };
  await d.notes.add(note);
  return note;
}

// Change something about a note. If the server already has it, mark it so the next sync sends the change.
export type NotePatch = Partial<Pick<Note, "title" | "topicId" | "decision" | "decidedAt" | "parkUntil" | "nextStep" | "doneAt" | "importance">>;
export async function editNote(d: PocketDB, id: string, patch: NotePatch) {
  await d.transaction("rw", d.notes, async () => {
    const n = await d.notes.get(id); if (!n) return;
    const p: NotePatch = { ...patch };
    if (p.title !== undefined) p.title = p.title.replace(/\s+/g, " ").trim().slice(0, 90) || n.title;
    if (p.nextStep !== undefined) p.nextStep = p.nextStep.replace(/\s+/g, " ").trim().slice(0, 300) || undefined;
    await d.notes.update(id, { ...p, ...(n.status !== "local" ? { dirty: Date.now() } : {}) });
  });
}

// Step 5: decide. "park" needs how long; it comes back to Review after that.
export const PARK_FOR = { week: 7, month: 30, quarter: 91 } as const;
export async function decide(d: PocketDB, id: string, decision: Decision | undefined, opts: { parkDays?: number; now?: number } = {}) {
  const now = opts.now ?? Date.now();
  await editNote(d, id, {
    decision, decidedAt: decision ? now : undefined,
    parkUntil: decision === "park" ? now + (opts.parkDays ?? PARK_FOR.month) * 86400e3 : undefined,
    ...(decision !== "do" ? { doneAt: undefined } : {})
  });
}

// What's waiting in Review: ideas with no decision yet, and parked ones whose time is up. Oldest first.
export const isIdea = (n: Note) => !n.replyTo;
export const LANDING = "pocket-landing"; // the idea just saved, which flies into the Web when that next shows
export const isWritten = (n: Note) => n.mime === "text/plain";
// A new idea rests for a day before Look again shows it, so you judge it with a clear head, not in the moment.
export const REST_MS = 24 * 3600e3;
export const readyAt = (n: Note) => n.createdAt + REST_MS;
export const isResting = (n: Note, now = Date.now()) => isIdea(n) && !n.decision && readyAt(n) > now;
export const isDue = (n: Note, now = Date.now()) => isIdea(n) && (n.decision ? n.decision === "park" && (n.parkUntil ?? 0) <= now : readyAt(n) <= now);

// What a note is called in lists: its title, else its first words, else a holding label.
export function displayTitle(n: Note): string {
  if (n.title) return n.title;
  const words = (n.transcript || "").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (words.length) return words.slice(0, 7).join(" ") + (words.length > 7 ? "…" : "");
  if (n.transcript === "") return "Nothing heard";
  return n.status === "local" || n.tError ? "Voice note" : "Voice note · writing it out…";
}
