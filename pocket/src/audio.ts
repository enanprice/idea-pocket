// Getting a note's recording to play. Usually it's on the phone. A note that came down from the server
// (another phone, a reinstall) is fetched once, then kept on this phone so it plays offline next time.
import { db, type Note, type PocketDB } from "./db";

export async function playableAudio(n: Note, download: (path: string) => Promise<Blob>, d: PocketDB = db): Promise<Blob> {
  const local = await d.audio.get(n.id);
  if (local) return local.blob;
  if (n.noAudio) throw new Error("This note has no recording, only words.");
  if (!n.remotePath) throw new Error("The recording isn't on this phone.");
  if (navigator.onLine === false) throw new Error("This recording is on the server. Connect to play it.");
  const blob = await download(n.remotePath);
  await d.transaction("rw", d.audio, d.notes, async () => {
    await d.audio.put({ id: n.id, blob });
    await d.notes.update(n.id, { noLocalAudio: undefined });
  });
  return blob;
}
