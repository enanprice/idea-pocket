// Brings notes across from the old Idea Pocket (now at /old/). It only READS the old app's storage; nothing there changes.
//
// Both apps live at the same web address, so on the same phone (and in the same Home Screen app or Safari) Twiceover can
// see the old app's on-phone database, "idea-pocket". Each old note becomes a Twiceover note with id "old-<its id>",
// so running this twice never makes duplicates. What you said comes across as the transcript (no need to pay to
// transcribe it again), and its old summary (idea, why, next step) is kept too.
import { addTopic, db, type Note, type PocketDB } from "./db";

type OldNote = { id?: string; topic?: string; niche?: string; folder?: string; raw?: string; created?: number; dur?: number; hasAudio?: boolean; title?: string; idea?: string; why?: string; next?: string };
export type ImportResult = { found: boolean; added: number; skipped: number };

const req = <T,>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) });

// Open the old database without creating it if it isn't there.
export function openOld(name = "idea-pocket"): Promise<IDBDatabase | null> {
  return new Promise(res => {
    let created = false;
    const r = indexedDB.open(name);
    r.onupgradeneeded = () => { created = true; r.transaction?.abort() }; // it didn't exist: undo, don't make an empty one
    r.onsuccess = () => { if (created) { r.result.close(); res(null) } else res(r.result) };
    r.onerror = () => res(null);
    r.onblocked = () => res(null);
  });
}

async function readAll(old: IDBDatabase) {
  const names = Array.from(old.objectStoreNames);
  if (!names.includes("notes")) return { notes: [] as OldNote[], audio: new Map<string, Blob>(), topics: [] as string[] };
  const t = old.transaction(names.filter(n => ["notes", "audio", "meta"].includes(n)), "readonly");
  const notes = await req(t.objectStore("notes").getAll()) as OldNote[];
  const audio = new Map<string, Blob>();
  if (names.includes("audio")) {
    const s = t.objectStore("audio");
    const keys = await req(s.getAllKeys()), vals = await req(s.getAll());
    keys.forEach((k, i) => { if (vals[i] instanceof Blob) audio.set(String(k), vals[i]) });
  }
  const topics = names.includes("meta") ? ((await req(t.objectStore("meta").get("folders"))) as string[] | undefined) || [] : [];
  return { notes, audio, topics };
}

export async function importOldNotes(d: PocketDB = db, open = openOld): Promise<ImportResult> {
  const old = await open();
  if (!old) return { found: false, added: 0, skipped: 0 };
  try {
    const { notes, audio, topics } = await readAll(old);
    let added = 0, skipped = 0;
    const topicId = async (name?: string) => {
      const n = (name || "").trim();
      return !n || n === "Unsorted" || n === "Inbox" || n === "All" ? null : (await addTopic(d, n)).id;
    };
    for (const name of topics) await topicId(name);
    for (const o of notes) {
      if (!o?.id) continue;
      const id = "old-" + o.id;
      if (await d.notes.get(id) || await d.bin.get(id)) { skipped++; continue } // here already, or in Recently deleted
      const blob = audio.get(o.id);
      const words = (o.raw || "").trim();
      if (!blob && !words && !o.title && !o.idea) { skipped++; continue } // nothing to keep
      const note: Note = {
        id, createdAt: Number(o.created) || Date.now(), durationMs: Math.round((Number(o.dur) || 0) * 1000),
        mime: blob?.type || "audio/mp4", size: blob?.size || 0, topicId: await topicId(o.topic || o.niche || o.folder),
        status: "local", importedFrom: "old",
        ...(words ? { transcript: words } : {}),
        ...(o.title ? { title: o.title.slice(0, 90) } : {}),
        ...(o.idea ? { idea: o.idea } : {}), ...(o.why ? { why: o.why } : {}), ...(o.next ? { nextStep: o.next } : {}),
        ...(!blob ? { noAudio: true, transcript: words } : {})
      };
      await d.transaction("rw", d.notes, d.audio, async () => {
        await d.notes.add(note);
        if (blob) await d.audio.add({ id, blob });
      });
      added++;
    }
    return { found: true, added, skipped };
  } finally { old.close() }
}

// Run the import from the app and remember the result (the Library shows it once; Settings shows it always).
export async function runOldImport(): Promise<ImportResult> {
  const r = await importOldNotes();
  localStorage.setItem("pocket-old-import", JSON.stringify({ ...r, at: Date.now() }));
  if (r.added) (await import("./syncManager")).requestSync();
  return r;
}
