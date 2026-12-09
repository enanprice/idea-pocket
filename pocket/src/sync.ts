// The upload queue. Moves notes from "only on this phone" to "uploaded", and brings down notes this phone doesn't have.
//
// Rules:
//  - A note only counts as uploaded after the server has confirmed BOTH its audio and its details.
//  - Audio is never deleted from the phone by syncing.
//  - A failed upload stays queued and is retried later: 30s, 1m, 2m, 4m… up to an hour. "Sync now" skips the wait.
//  - Every step is safe to repeat. If the phone dies halfway, the next sync just does it again.
//
// It talks to the server only through `Remote`, so the tests can use a fake server.
import type { Note, PocketDB } from "./db";

export type RemoteNote = {
  id: string; created_at: string; duration_ms: number; mime: string; size: number;
  topic_id: string | null; audio_path: string; recovered: boolean; transcript: string | null; title: string | null;
};
export type RemoteTopic = { id: string; name: string; created_at: string };

export interface Remote {
  uploadAudio(path: string, blob: Blob, mime: string): Promise<void>; // must overwrite, not fail, if it's already there
  upsertNotes(rows: RemoteNote[]): Promise<void>;
  upsertTopics(rows: RemoteTopic[]): Promise<void>;
  deleteNotes(items: { id: string; path?: string }[]): Promise<void>;
  listNotes(): Promise<RemoteNote[]>;
  listTopics(): Promise<RemoteTopic[]>;
}

export type SyncResult = { uploaded: number; failed: number; skipped: number; pulled: number; deleted: number; error?: string };

export const extFor = (mime: string) => (mime.includes("mp4") ? "m4a" : mime.includes("webm") ? "webm" : mime.includes("ogg") ? "ogg" : "bin");
export const backoffMs = (attempts: number) => Math.min(60 * 60e3, 30e3 * 2 ** Math.max(0, attempts - 1));
const iso = (ms: number) => new Date(ms).toISOString();
const message = (e: unknown) => (e as { message?: string })?.message || String(e);
// A network failure (no signal) rather than the server saying no. No point trying the rest of the queue.
export const isNetworkError = (e: unknown) => e instanceof TypeError || /failed to fetch|load failed|network/i.test(message(e));

const toRemote = (n: Note, path: string): RemoteNote => ({
  id: n.id, created_at: iso(n.createdAt), duration_ms: Math.round(n.durationMs), mime: n.mime, size: n.size,
  topic_id: n.topicId, audio_path: path, recovered: !!n.recovered, transcript: n.transcript ?? null, title: n.title ?? null
});
const fromRemote = (r: RemoteNote): Note => ({
  id: r.id, createdAt: Date.parse(r.created_at), durationMs: r.duration_ms, mime: r.mime, size: r.size, topicId: r.topic_id,
  status: r.transcript ? "transcribed" : "uploaded", remotePath: r.audio_path, noLocalAudio: true,
  ...(r.recovered ? { recovered: true } : {}), ...(r.transcript ? { transcript: r.transcript } : {}), ...(r.title ? { title: r.title } : {})
});

export async function syncOnce(d: PocketDB, remote: Remote, userId: string, opts: { force?: boolean; now?: number } = {}): Promise<SyncResult> {
  const now = opts.now ?? Date.now();
  const res: SyncResult = { uploaded: 0, failed: 0, skipped: 0, pulled: 0, deleted: 0 };

  // 1. Deletions first, so nothing you deleted comes back.
  const dels = await d.deletions.toArray();
  if (dels.length) {
    await remote.deleteNotes(dels.map(x => ({ id: x.id, path: x.remotePath })));
    await d.deletions.bulkDelete(dels.map(x => x.id));
    res.deleted = dels.length;
  }

  // 2. Topics (notes point at them).
  const topics = await d.topics.toArray();
  if (topics.length) await remote.upsertTopics(topics.map(t => ({ id: t.id, name: t.name, created_at: iso(t.createdAt) })));

  // 3. Upload waiting notes, oldest first.
  const waiting = await d.notes.where("status").equals("local").sortBy("createdAt");
  for (const n of waiting) {
    if (!opts.force && n.nextTryAt && n.nextTryAt > now) { res.skipped++; continue }
    const a = await d.audio.get(n.id);
    const path = `${userId}/${n.id}.${extFor(n.mime)}`;
    try {
      if (!a) throw new Error("the recording is missing on this phone");
      await remote.uploadAudio(path, a.blob, n.mime);
      await remote.upsertNotes([toRemote(n, path)]);
      // only now: the server has both
      await d.notes.update(n.id, { status: "uploaded", remotePath: path, attempts: undefined, nextTryAt: undefined, syncError: undefined });
      res.uploaded++;
    } catch (e) {
      const attempts = (n.attempts || 0) + 1;
      await d.notes.update(n.id, { attempts, nextTryAt: now + backoffMs(attempts), syncError: message(e) });
      res.failed++; res.error = message(e);
      if (isNetworkError(e)) break;
    }
  }

  // 4. Bring down what the server has and this phone doesn't (a new phone, a reinstall, another address).
  const gone = new Set((await d.deletions.toCollection().primaryKeys()) as string[]);
  const haveTopics = new Set((await d.topics.toCollection().primaryKeys()) as string[]);
  const newTopics = (await remote.listTopics()).filter(t => !haveTopics.has(t.id));
  if (newTopics.length) await d.topics.bulkAdd(newTopics.map(t => ({ id: t.id, name: t.name, createdAt: Date.parse(t.created_at) })));
  const have = new Set((await d.notes.toCollection().primaryKeys()) as string[]);
  const missing = (await remote.listNotes()).filter(r => !have.has(r.id) && !gone.has(r.id));
  if (missing.length) await d.notes.bulkAdd(missing.map(fromRemote));
  res.pulled = missing.length;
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
