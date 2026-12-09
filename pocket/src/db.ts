// Everything Pocket keeps on the phone, in the browser's built-in database (IndexedDB), via the Dexie library.
//
// Five tables:
//  - notes:  one row per idea (when, how long, which topic, sync status). Small, so lists stay fast.
//  - audio:  the recording itself, one per note, kept apart from notes so a list never loads every recording.
//  - topics: the topics you make.
//  - drafts: pieces of a recording that's still going, saved every second. If the app is killed mid-recording,
//            these get stitched back into a note the next time Pocket opens.
//  - deletions: notes you deleted that the server still has. Sync deletes them there too, then forgets them.
import Dexie, { type EntityTable } from "dexie";

// local = only on this phone; uploaded = the server has the audio (step 2); transcribed = it has text (step 3)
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
  tAttempts?: number;  // failed transcription tries in a row
  tNextTryAt?: number; // don't ask the server to write it out again before this
  tError?: string;     // why the last transcription failed
};
export type Audio = { id: string; blob: Blob };
export type Topic = { id: string; name: string; createdAt: number };
export type Deletion = { id: string; remotePath?: string };
export type DraftChunk = { seq?: number; draftId: string; startedAt: number; mime: string; topicId: string | null; blob: Blob };

export class PocketDB extends Dexie {
  notes!: EntityTable<Note, "id">;
  audio!: EntityTable<Audio, "id">;
  topics!: EntityTable<Topic, "id">;
  drafts!: EntityTable<DraftChunk, "seq">;
  deletions!: EntityTable<Deletion, "id">;
  constructor(name = "pocket") {
    super(name);
    this.version(1).stores({
      notes: "id, createdAt, topicId, status",
      audio: "id",
      topics: "id, name",
      drafts: "++seq, draftId"
    });
    this.version(2).stores({ deletions: "id" }); // step 2: remember deletions until the server has them
  }
}

export const db = new PocketDB();
export const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

// Save a finished recording: the note, its audio and the clearing of its draft pieces happen together, or not at all.
// (If the phone died halfway, the draft pieces would still be there and get recovered: a duplicate, never a loss.)
export async function saveRecording(d: PocketDB, r: { blob: Blob; mime: string; startedAt: number; durationMs: number; topicId: string | null; recovered?: boolean; draftId?: string }): Promise<Note> {
  const note: Note = { id: newId(), createdAt: r.startedAt, durationMs: r.durationMs, mime: r.mime, size: r.blob.size, topicId: r.topicId, status: "local", ...(r.recovered ? { recovered: true } : {}) };
  await d.transaction("rw", d.notes, d.audio, d.drafts, async () => {
    await d.notes.add(note);
    await d.audio.add({ id: note.id, blob: r.blob });
    if (r.draftId) await d.drafts.where("draftId").equals(r.draftId).delete();
  });
  return note;
}

// Delete a note. If the server already has it, leave a marker so sync deletes it there too
// (otherwise the next sync would bring it straight back).
export async function deleteNote(d: PocketDB, id: string) {
  await d.transaction("rw", d.notes, d.audio, d.deletions, async () => {
    const n = await d.notes.get(id);
    if (n && n.status !== "local") await d.deletions.put({ id, remotePath: n.remotePath });
    await d.notes.delete(id); await d.audio.delete(id);
  });
}

// Any draft pieces still here belong to a recording that never finished properly. Turn each into a note.
// `activeDraftId` is skipped: that's a recording happening right now.
export async function recoverDrafts(d: PocketDB, activeDraftId?: string): Promise<Note[]> {
  const chunks = await d.drafts.orderBy("seq").toArray();
  const byDraft = new Map<string, DraftChunk[]>();
  for (const c of chunks) if (c.draftId !== activeDraftId) byDraft.set(c.draftId, [...(byDraft.get(c.draftId) || []), c]);
  const out: Note[] = [];
  for (const [draftId, parts] of byDraft) {
    const first = parts[0], blob = new Blob(parts.map(p => p.blob), { type: first.mime });
    // We don't know exactly when it stopped; one piece is saved per second, so the count is a close guess.
    if (blob.size > 0) out.push(await saveRecording(d, { blob, mime: first.mime, startedAt: first.startedAt, durationMs: parts.length * 1000, topicId: first.topicId, recovered: true, draftId }));
    else await d.drafts.where("draftId").equals(draftId).delete();
  }
  return out;
}

export async function addTopic(d: PocketDB, name: string): Promise<Topic> {
  const clean = name.trim().slice(0, 40);
  const existing = (await d.topics.toArray()).find(t => t.name.toLowerCase() === clean.toLowerCase());
  if (existing) return existing;
  const t: Topic = { id: newId(), name: clean, createdAt: Date.now() };
  await d.topics.add(t);
  return t;
}
