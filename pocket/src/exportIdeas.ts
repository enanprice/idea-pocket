// "Save a copy": every idea as one plain text file you can keep in Files, Notes or email to yourself.
// "Save everything": the same text plus every recording, in one .zip.
import { db, displayTitle, isIdea, topicPath, type Note, type PocketDB, type Topic } from "./db";
import { extFor } from "./sync";
import { Zip } from "./zip";

const day = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const VERDICT = { do: "Started", park: "Later", kill: "Dropped" } as const;

// `sound`: where each recording is in the .zip, or why it isn't there.
export function ideasAsText(notes: Note[], topics: Topic[], now = Date.now(), sound?: Map<string, string>): string {
  const ideas = notes.filter(isIdea).sort((a, b) => a.createdAt - b.createdAt);
  const addOns = new Map<string, Note[]>();
  for (const n of notes) if (n.replyTo) addOns.set(n.replyTo, [...(addOns.get(n.replyTo) || []), n]);
  const groups = new Map<string, Note[]>();
  for (const n of ideas) { const k = topicPath(topics, n.topicId); groups.set(k, [...(groups.get(k) || []), n]) }
  const names = [...groups.keys()].sort((a, b) => (a === "No topic" ? 1 : b === "No topic" ? -1 : a.localeCompare(b)));

  const out = [`# Twiceover`, ``, `${ideas.length} idea${ideas.length === 1 ? "" : "s"}, saved ${day(now)}.`, ``];
  for (const name of names) {
    out.push(`## ${name}`, ``);
    for (const n of groups.get(name)!) {
      out.push(`### ${displayTitle(n)}`);
      const facts = [day(n.createdAt)];
      if (n.decision) facts.push(VERDICT[n.decision] + (n.decision === "park" && n.parkUntil ? ` until ${day(n.parkUntil)}` : ""));
      if (n.doneAt) facts.push("first step done");
      out.push(facts.join(" · "), ``);
      if (sound?.has(n.id)) out.push(sound.get(n.id)!, ``);
      const words = (n.transcript || "").trim();
      const old = [n.idea, n.why && `Why: ${n.why}`].filter(Boolean).join("\n\n"); // from the old Idea Pocket
      if (words || !old) out.push(words || (n.transcript === "" ? "(nothing heard)" : "(not written out yet)"), ``);
      if (old) out.push(old, ``);
      if (n.nextStep) out.push(`First step: ${n.nextStep}`, ``);
      for (const a of (addOns.get(n.id) || []).sort((x, y) => x.createdAt - y.createdAt))
        out.push(`> ${day(a.createdAt)}: ${(a.transcript || "").trim() || "(not written out yet)"}${sound?.has(a.id) ? ` (${sound.get(a.id)})` : ""}`, ``);
    }
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

const stamp = (ms: number) => { const t = new Date(ms), two = (n: number) => String(n).padStart(2, "0"); return `${t.getFullYear()}-${two(t.getMonth() + 1)}-${two(t.getDate())}` };

export type Everything = { file: File; recordings: number; missing: number };
// Every idea and every recording. One that's only in the backup is fetched for the .zip but not kept on the phone.
// Any that can't be had is counted and named in the text, so a copy with gaps never looks complete.
export async function packEverything(download: (path: string) => Promise<Blob>, onStep: (done: number, of: number) => void = () => {}, stop: () => boolean = () => false, d: PocketDB = db, now = Date.now()): Promise<Everything | null> {
  const notes = await d.notes.toArray(), topics = await d.topics.toArray(), byId = new Map(notes.map(n => [n.id, n]));
  const spoken = notes.filter(n => !n.noAudio && (!n.replyTo || byId.has(n.replyTo))).sort((a, b) => a.createdAt - b.createdAt);
  const zip = new Zip(), sound = new Map<string, string>(), used = new Set<string>(); let missing = 0;
  for (const [i, n] of spoken.entries()) {
    onStep(i, spoken.length); if (stop()) return null;
    try {
      const blob = (await d.audio.get(n.id))?.blob ?? (n.remotePath ? await download(n.remotePath) : null);
      if (!blob?.size) throw new Error("no recording");
      const about = n.replyTo ? `${displayTitle(byId.get(n.replyTo)!)} (added)` : displayTitle(n);
      const base = `${stamp(n.createdAt)} ${about.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60).replace(/[. ]+$/, "")}`;
      let name = base; for (let k = 2; used.has(name.toLowerCase()); k++) name = `${base} ${k}`;
      used.add(name.toLowerCase());
      const path = `Recordings/${name}.${extFor(blob.type || n.mime)}`;
      zip.add(path, new Uint8Array(await blob.arrayBuffer()), n.createdAt); sound.set(n.id, `Recording: ${path}`);
    } catch { missing++; sound.set(n.id, "Recording not in this copy") }
  }
  zip.add("Ideas.md", new TextEncoder().encode(ideasAsText(notes, topics, now, sound)), now);
  return { file: new File([zip.done()], `Twiceover ${stamp(now)}.zip`, { type: "application/zip" }), recordings: spoken.length - missing, missing };
}

export async function saveCopy(d: PocketDB = db, now = Date.now()): Promise<"shared" | "downloaded" | "cancelled"> {
  const text = ideasAsText(await d.notes.toArray(), await d.topics.toArray(), now);
  return handOver(new File([text], `Twiceover ${stamp(now)}.md`, { type: "text/markdown" }));
}

// Opens the share sheet (Save to Files, Notes, Mail…) where the phone has one; otherwise downloads the file.
export async function handOver(file: File): Promise<"shared" | "downloaded" | "cancelled"> {
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: "Twiceover" }); return "shared" }
    catch (e) { if ((e as Error)?.name === "AbortError") return "cancelled" } // anything else: fall back to a download
  }
  const url = URL.createObjectURL(file), a = Object.assign(document.createElement("a"), { href: url, download: file.name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return "downloaded";
}
