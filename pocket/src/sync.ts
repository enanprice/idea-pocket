// The upload queue. Moves notes from "only on this phone" to "uploaded", and brings down notes this phone doesn't have.
//
// Rules:
//  - A note only counts as uploaded after the server has confirmed BOTH its audio and its details.
//  - Audio is never deleted from the phone by syncing.
//  - A failed upload stays queued and is retried later: 30s, 1m, 2m, 4m… up to an hour. "Sync now" skips the wait.
//  - Every step is safe to repeat. If the phone dies halfway, the next sync just does it again.
//  - Once uploaded, the server writes the note out (transcript + title). That also retries with waits, stops for the day
//    when the daily limit is hit, and gives up on a note only if the server says it never can (e.g. too long).
//
// It talks to the server only through `Remote`, so the tests can use a fake server.
import { softer } from "./paletteMove";
import { linkNew, printLocally, replacePrints } from "./recurrence";
import { dropNote, dropTopic, type Importance, type Note, type PocketDB } from "./db";

export type RemoteNote = {
  id: string; created_at: string; duration_ms: number; mime: string; size: number;
  topic_id: string | null; audio_path: string; recovered: boolean; transcript: string | null; title: string | null;
  // step 5 (the server needs schema.sql re-run for these; until then they stay on the phone, see `partial`)
  decision?: string | null; decided_at?: string | null; park_until?: string | null; next_step?: string | null; done_at?: string | null; reply_to?: string | null;
  importance?: number | null; // the server needs schema.sql re-run for this too; until then it stays on the phone
};
export const BASE_COLS = ["id", "created_at", "duration_ms", "mime", "size", "topic_id", "audio_path", "recovered", "transcript", "title"] as const;
export type RemoteTopic = { id: string; name: string; created_at: string; parent_id?: string | null; color?: string | null };

export interface Remote {
  uploadAudio(path: string, blob: Blob, mime: string): Promise<void>; // must overwrite, not fail, if it's already there
  // `partial` = the server is missing the step 5 columns, so only the basics were saved (run schema.sql again).
  upsertNotes(rows: RemoteNote[]): Promise<void | { partial: true }>;
  upsertTopics(rows: RemoteTopic[]): Promise<void>;
  downloadAudio(path: string): Promise<Blob>;
  deleteNotes(items: { id: string; path?: string }[]): Promise<void>;
  deleteTopics(ids: string[]): Promise<void>;
  listNotes(): Promise<RemoteNote[]>;
  listTopics(): Promise<RemoteTopic[]>;
  transcribe(id: string, opts?: { title?: boolean }): Promise<{ transcript: string; title: string }>; // the server function; throws RemoteError
  embed(ids: string[]): Promise<Record<string, number[]>>; // step 6: meaning fingerprints for these notes (the server keeps none)
}

// An error from the server function, with its HTTP status. 0 = never reached it (no signal).
export class RemoteError extends Error {
  constructor(message: string, public status: number, public retryAt?: number, public permanent?: boolean, public code?: string) { super(message) }
}
// The server has no AI key yet ("free mode"). Twiceover stops asking for 12 hours instead of retrying and showing errors.
export const AI_OFF = "AI writing-out is off";
export const AI_OFF_WAIT = 12 * 3600e3;
const isOff = (e: RemoteError) => e.code === "off";

export type SyncResult = {
  uploaded: number; failed: number; skipped: number; pulled: number; deleted: number; error?: string;
  transcribed: number; tFailed: number; tError?: string; limitUntil?: number; edited?: number; schemaOld?: boolean;
  embedded?: number; eError?: string; linked?: number; aiOff?: boolean; topicsGone?: number; notesGone?: number; changedElsewhere?: number;
};
export const MAX_TRANSCRIBE_PER_SYNC = 10;
export const EMBED_BATCH = 50, MAX_EMBED_BATCHES = 2; // fingerprints: up to 100 ideas per sync, in 2 calls

export const extFor = (mime: string) => (mime.includes("mp4") ? "m4a" : mime.includes("webm") ? "webm" : mime.includes("ogg") ? "ogg" : "bin");
export const backoffMs = (attempts: number) => Math.min(60 * 60e3, 30e3 * 2 ** Math.max(0, attempts - 1));
const iso = (ms: number) => new Date(ms).toISOString();
const message = (e: unknown) => (e as { message?: string })?.message || String(e);
// A network failure (no signal) rather than the server saying no. No point trying the rest of the queue.
export const isNetworkError = (e: unknown) => (e instanceof RemoteError ? e.status === 0 : e instanceof TypeError || /failed to fetch|load failed|network/i.test(message(e)));

const isImportance = (v: unknown): v is Importance => v === 0 || v === 1 || v === 2;
const isoOrNull = (ms?: number) => (ms ? iso(ms) : null);
const msOrUndef = (s?: string | null) => (s ? Date.parse(s) : undefined);
const toRemote = (n: Note, path: string): RemoteNote => ({
  id: n.id, created_at: iso(n.createdAt), duration_ms: Math.round(n.durationMs), mime: n.mime, size: n.size,
  topic_id: n.topicId, audio_path: path, recovered: !!n.recovered, transcript: n.transcript ?? null, title: n.title ?? null,
  decision: n.decision ?? null, decided_at: isoOrNull(n.decidedAt), park_until: isoOrNull(n.parkUntil), next_step: n.nextStep ?? null,
  done_at: isoOrNull(n.doneAt), reply_to: n.replyTo ?? null, importance: n.importance ?? null
});
// Does this note have anything only the step 5 columns can hold?
const hasStep5 = (n: Note) => !!(n.decision || n.nextStep || n.doneAt || n.replyTo);
const fromRemote = (r: RemoteNote): Note => ({
  id: r.id, createdAt: Date.parse(r.created_at), durationMs: r.duration_ms, mime: r.mime, size: r.size, topicId: r.topic_id,
  status: r.transcript !== null ? "transcribed" : "uploaded", remotePath: r.audio_path, noLocalAudio: true,
  ...(r.recovered ? { recovered: true } : {}), ...(r.transcript !== null ? { transcript: r.transcript } : {}), ...(r.title ? { title: r.title } : {}),
  ...(r.decision === "do" || r.decision === "park" || r.decision === "kill" ? { decision: r.decision } : {}),
  ...(r.decided_at ? { decidedAt: msOrUndef(r.decided_at) } : {}), ...(r.park_until ? { parkUntil: msOrUndef(r.park_until) } : {}),
  ...(r.next_step ? { nextStep: r.next_step } : {}), ...(r.done_at ? { doneAt: msOrUndef(r.done_at) } : {}), ...(r.reply_to ? { replyTo: r.reply_to } : {}),
  ...(isImportance(r.importance) ? { importance: r.importance } : {})
});

export async function syncOnce(d: PocketDB, remote: Remote, userId: string, opts: { force?: boolean; now?: number } = {}): Promise<SyncResult> {
  const now = opts.now ?? Date.now();
  const res: SyncResult = { uploaded: 0, failed: 0, skipped: 0, pulled: 0, deleted: 0, transcribed: 0, tFailed: 0 };

  // 1. Deletions first, so nothing you deleted comes back.
  const allDels = (await d.deletions.toArray()).filter(x => !x.after || x.after <= Date.now()), due = allDels.filter(x => x.kind !== "topic"), topicDels = allDels.filter(x => x.kind === "topic");
  // A recording that's only on the server is brought down first, so Recently deleted can still give it back. If that
  // can't be done now, the server keeps it until a later sync.
  const dels: typeof due = [], binned = new Map((due.length ? await d.bin.toArray() : []).flatMap(b => b.notes.map(n => [n.id, n] as const)));
  for (const x of due) {
    if (x.remotePath && binned.get(x.id)?.noLocalAudio && !(await d.audio.get(x.id))) {
      try { await d.audio.put({ id: x.id, blob: await remote.downloadAudio(x.remotePath) }) }
      catch (e) { if (!/not.?found/i.test(message(e))) { res.error = message(e); continue } }
      if (!(await d.deletions.get(x.id))) continue; // put back while it was coming down
    }
    dels.push(x);
  }
  if (dels.length) {
    await remote.deleteNotes(dels.map(x => ({ id: x.id, path: x.remotePath })));
    await d.deletions.bulkDelete(dels.map(x => x.id));
    res.deleted = dels.length;
  }

  // 1b. Bring this phone's topics in line with the server's, before sending anything:
  //  - one this phone synced with this account that the server no longer has was deleted on another phone: remove it
  //    here too (its ideas move up or float, just as they did there; deleting wins over an edit made here meanwhile);
  //  - add ones this phone hasn't got;
  //  - take the server's name, colour and place for ones this phone hasn't changed itself (changed on another phone).
  const pendingTopicDels = new Set(topicDels.map(x => x.id));
  const onServer = (await remote.listTopics()).filter(r => !pendingTopicDels.has(r.id)), serverIds = new Set(onServer.map(r => r.id));
  // (An empty answer is never taken as "you deleted everything": a sign-in hiccup can look like that.)
  if (onServer.length) for (const t of await d.topics.toArray()) if (t.by === userId && !serverIds.has(t.id)) { await dropTopic(d, t.id); res.topicsGone = (res.topicsGone || 0) + 1 }
  const mine = new Map((await d.topics.toArray()).map(t => [t.id, t]));
  for (const r of onServer) {
    const t = mine.get(r.id), fresh = { name: r.name, parentId: r.parent_id || undefined, color: softer(r.color) || undefined };
    if (!t) await d.topics.add({ id: r.id, createdAt: Date.parse(r.created_at), ...fresh, by: userId });
    else if (!t.dirty && (t.name !== fresh.name || (t.parentId || undefined) !== fresh.parentId || t.color !== fresh.color)) await d.topics.update(r.id, { ...fresh, by: userId });
    else if (t.by !== userId) await d.topics.update(r.id, { by: userId });
  }

  // 2. Topics (notes point at them). Main topics first, so a subtopic's parent is always there before it.
  // Only the ones changed on this phone: sending every topic every time would put this phone's old name back over a
  // rename made on another phone. A topic changed again while this upload runs stays marked, and goes next time.
  const allTopics = await d.topics.toArray(), mainIds = new Set(allTopics.filter(t => !t.parentId).map(t => t.id));
  const topics = allTopics.filter(t => t.dirty).sort((a, b) => Number(!!a.parentId) - Number(!!b.parentId));
  if (topics.length) {
    await remote.upsertTopics(topics.map(t => ({ id: t.id, name: t.name, created_at: iso(t.createdAt), parent_id: t.parentId && mainIds.has(t.parentId) ? t.parentId : null, color: t.color ?? null })));
    for (const t of topics) await d.topics.where("id").equals(t.id).filter(x => x.name === t.name && (x.parentId ?? null) === (t.parentId ?? null) && x.color === t.color).modify({ dirty: undefined, by: userId });
  }

  // 3. Upload waiting notes, oldest first.
  const waiting = await d.notes.where("status").equals("local").sortBy("createdAt");
  for (const n of waiting) {
    if (!opts.force && n.nextTryAt && n.nextTryAt > now) { res.skipped++; continue }
    const a = n.noAudio ? undefined : await d.audio.get(n.id);
    const path = n.noAudio ? "" : `${userId}/${n.id}.${extFor(n.mime)}`; // some old notes are text only
    try {
      if (!a && !n.noAudio) throw new Error("the recording is missing on this phone");
      if (a) await remote.uploadAudio(path, a.blob, n.mime);
      const saved = await remote.upsertNotes([toRemote(n, path)]);
      const partial = !!saved && saved.partial;
      if (partial) res.schemaOld = true;
      // only now: the server has both. A note that already has words (brought in from the old app) needs no transcription.
      // If the server couldn't take its decision yet, keep it marked so it's sent once the server is updated.
      await d.notes.update(n.id, { status: n.transcript !== undefined ? "transcribed" : "uploaded", remotePath: path, by: userId, attempts: undefined, nextTryAt: undefined, syncError: undefined, dirty: partial && hasStep5(n) ? now : undefined });
      res.uploaded++;
    } catch (e) {
      const attempts = (n.attempts || 0) + 1;
      await d.notes.update(n.id, { attempts, nextTryAt: now + backoffMs(attempts), syncError: message(e) });
      res.failed++; res.error = message(e);
      if (isNetworkError(e)) break;
    }
  }

  // 3b. Send edits (new title, moved topic) to notes the server already has.
  const edited = await d.notes.filter(n => !!n.dirty && n.status !== "local").toArray();
  if (edited.length) {
    try {
      const saved = await remote.upsertNotes(edited.map(n => toRemote(n, n.remotePath ?? "")));
      if (saved && saved.partial) res.schemaOld = true;
      // clear the mark only if it wasn't edited again while we were sending (and the server could hold all of it)
      for (const n of edited) if (!(saved && saved.partial && hasStep5(n))) await d.notes.where("id").equals(n.id).filter(x => x.dirty === n.dirty).modify({ dirty: undefined });
      res.edited = edited.length;
    } catch (e) { res.error = message(e); if (isNetworkError(e)) return res }
  }

  // 3c. Topics you deleted (their notes were moved off them above).
  if (topicDels.length) {
    try { await remote.deleteTopics(topicDels.map(x => x.id)); await d.deletions.bulkDelete(topicDels.map(x => x.id)) }
    catch (e) { res.error = message(e); if (isNetworkError(e)) return res }
  }

  // 4. Bring this phone's ideas in line with the server's.
  const serverNotes = await remote.listNotes(), onServerIds = new Set(serverNotes.map(r => r.id));
  //  - one this phone synced with this account that the server no longer has was deleted on another phone: remove it here too.
  //    (As with topics, an empty answer is never taken as "everything was deleted".)
  const syncedHere = (n: Note) => n.status !== "local" && (n.by === userId || (!n.by && !!n.remotePath && n.remotePath.startsWith(userId + "/")));
  const vanished = serverNotes.length ? (await d.notes.toArray()).filter(n => syncedHere(n) && !onServerIds.has(n.id)) : [];
  if (vanished.length) {
    const before = await d.notes.count();
    for (const n of vanished) await dropNote(d, n.id); // its add-ons go with it
    res.notesGone = before - (await d.notes.count());
  }
  //  - add what this phone hasn't got (a new phone, a reinstall, another address);
  const gone = new Set((await d.deletions.toCollection().primaryKeys()) as string[]);
  const have = new Set((await d.notes.toCollection().primaryKeys()) as string[]);
  const missing = serverNotes.filter(r => !have.has(r.id) && !gone.has(r.id));
  if (missing.length) await d.notes.bulkAdd(missing.map(r => ({ ...fromRemote(r), by: userId })));
  res.pulled = missing.length;
  //  - take the server's title, topic and verdict for ideas this phone hasn't changed itself (changed on another phone).
  const topicIds = new Set((await d.topics.toCollection().primaryKeys()) as string[]);
  for (const r of serverNotes) {
    const n = have.has(r.id) ? await d.notes.get(r.id) : undefined;
    if (!n || n.dirty || n.status === "local") continue;
    const patch: Partial<Note> = {};
    if (r.title && r.title !== n.title) patch.title = r.title;
    if (r.topic_id !== n.topicId && (r.topic_id === null || topicIds.has(r.topic_id))) patch.topicId = r.topic_id;
    if ("decision" in r) { // only when the server has the verdict columns, or a missing one would wipe the verdict here
      const decision = r.decision === "do" || r.decision === "park" || r.decision === "kill" ? r.decision : undefined;
      const fresh = { decision, decidedAt: msOrUndef(r.decided_at), parkUntil: msOrUndef(r.park_until), nextStep: r.next_step || undefined, doneAt: msOrUndef(r.done_at) };
      for (const k of Object.keys(fresh) as (keyof typeof fresh)[]) if (fresh[k] !== n[k]) Object.assign(patch, { [k]: fresh[k] });
    }
    if (isImportance(r.importance)) { if (r.importance !== (n.importance ?? undefined)) patch.importance = r.importance }
    else if ("importance" in r && n.importance !== undefined) patch.dirty = now; // chosen before the server had room for it: send it next time
    if (n.by !== userId) patch.by = userId;
    if (!Object.keys(patch).length) continue;
    // not if it was changed here while the list was on its way
    const changed = await d.notes.where("id").equals(r.id).filter(x => !x.dirty).modify(patch);
    if (changed && Object.keys(patch).some(k => k !== "by" && k !== "dirty")) res.changedElsewhere = (res.changedElsewhere || 0) + 1;
  }
  // Notes this phone has that were written out elsewhere (another phone, or a reply this phone missed).
  const written = new Map(serverNotes.filter(r => r.transcript !== null).map(r => [r.id, r]));
  for (const n of await d.notes.where("status").equals("uploaded").toArray()) {
    const r = written.get(n.id);
    if (r) await d.notes.update(n.id, { status: "transcribed", transcript: r.transcript!, title: r.title ?? undefined, tAttempts: undefined, tNextTryAt: undefined, tError: undefined });
  }

  // 5. Ask the server to write out what was said, oldest first, a few per sync.
  const unwritten = (await d.notes.where("status").equals("uploaded").sortBy("createdAt")).filter(n => !n.noAudio);
  for (const n of unwritten) {
    if (res.transcribed + res.tFailed >= MAX_TRANSCRIBE_PER_SYNC) break;
    if (!opts.force && n.tNextTryAt && n.tNextTryAt > now) continue;
    try {
      const r = await remote.transcribe(n.id, n.replyTo ? { title: false } : undefined); // replies don't need a title
      await d.notes.update(n.id, { status: "transcribed", transcript: r.transcript, title: r.title, tAttempts: undefined, tNextTryAt: undefined, tError: undefined });
      res.transcribed++;
    } catch (e) {
      const err = e instanceof RemoteError ? e : new RemoteError(message(e), -1);
      if (isOff(err)) {
        await d.notes.where("status").equals("uploaded").modify({ tNextTryAt: now + AI_OFF_WAIT, tError: AI_OFF });
        res.aiOff = true;
        break;
      }
      res.tFailed++; res.tError = err.message;
      if (err.status === 429) {
        // Today's limit: everything waiting holds until it resets. Not counted as a failure of the note.
        const until = err.retryAt ?? now + 60 * 60e3;
        await d.notes.where("status").equals("uploaded").modify({ tNextTryAt: until, tError: err.message });
        res.limitUntil = until;
        break;
      }
      const tAttempts = (n.tAttempts || 0) + 1;
      await d.notes.update(n.id, { tAttempts, tNextTryAt: err.permanent ? now + 365 * 86400e3 : now + backoffMs(tAttempts), tError: err.message });
      if (isNetworkError(err)) break;
    }
  }

  // 6. Fingerprint written-out ideas (not replies) so Twiceover can spot the ones you keep saying. Then compare, on the phone.
  // (Ideas with only a free word-fingerprint from the phone get the better AI one when it's available.)
  const aiPrinted = new Set((await d.vectors.filter(v => v.src !== "words").primaryKeys()) as string[]);
  const toPrint = (await d.notes.where("status").equals("transcribed").sortBy("createdAt"))
    .filter(n => !n.replyTo && (n.transcript || "").trim() && !aiPrinted.has(n.id) && (opts.force || !n.eNextTryAt || n.eNextTryAt <= now));
  for (let i = 0; i < MAX_EMBED_BATCHES && i * EMBED_BATCH < toPrint.length; i++) {
    const batch = toPrint.slice(i * EMBED_BATCH, (i + 1) * EMBED_BATCH);
    try {
      const got = await remote.embed(batch.map(n => n.id));
      const rows = batch.filter(n => Array.isArray(got[n.id]) && got[n.id].length).map(n => ({ id: n.id, v: got[n.id], linked: 0 as const }));
      await replacePrints(d, rows);
      res.embedded = (res.embedded || 0) + rows.length;
      const missed = batch.filter(n => !got[n.id]).map(n => n.id); // the server had no words for these yet; ask tomorrow
      if (missed.length) await d.notes.where("id").anyOf(missed).modify({ eNextTryAt: now + 86400e3 });
    } catch (e) {
      const err = e instanceof RemoteError ? e : new RemoteError(message(e), -1);
      if (isOff(err)) { res.aiOff = true; await d.notes.where("id").anyOf(toPrint.map(n => n.id)).modify({ eNextTryAt: now + AI_OFF_WAIT }); break }
      res.eError = err.message;
      const until = err.status === 429 ? err.retryAt ?? now + 60 * 60e3 : now + 15 * 60e3;
      if (!isNetworkError(err)) await d.notes.where("id").anyOf(toPrint.map(n => n.id)).modify({ eNextTryAt: until });
      break;
    }
  }
  try { await printLocally(d); res.linked = await linkNew(d) } catch { /* comparing is local and can wait for next time */ }
  return res;
}

// Makes sure only one sync runs at a time: asking again while one is running joins that one.
export function singleFlight<A extends unknown[], T>(fn: (...args: A) => Promise<T>) {
  let running: Promise<T> | null = null;
  return (...args: A): Promise<T> => {
    if (!running) running = fn(...args).finally(() => { running = null });
    return running;
  };
}
