// "Save a copy": every idea as one plain text file you can keep in Files, Notes or email to yourself.
// Words only. The recordings stay in the app and the backup; with them the file would be far too big to share.
import { db, displayTitle, isIdea, topicPath, type Note, type PocketDB, type Topic } from "./db";

const day = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const VERDICT = { do: "Started", park: "Later", kill: "Dropped" } as const;

export function ideasAsText(notes: Note[], topics: Topic[], now = Date.now()): string {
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
      const words = (n.transcript || "").trim();
      const old = [n.idea, n.why && `Why: ${n.why}`].filter(Boolean).join("\n\n"); // from the old Idea Pocket
      if (words || !old) out.push(words || (n.transcript === "" ? "(nothing heard)" : "(not written out yet)"), ``);
      if (old) out.push(old, ``);
      if (n.nextStep) out.push(`First step: ${n.nextStep}`, ``);
      for (const a of (addOns.get(n.id) || []).sort((x, y) => x.createdAt - y.createdAt))
        out.push(`> ${day(a.createdAt)}: ${(a.transcript || "").trim() || "(not written out yet)"}`, ``);
    }
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

// Opens the share sheet (Save to Files, Notes, Mail…) where the phone has one; otherwise downloads the file.
export async function saveCopy(d: PocketDB = db, now = Date.now()): Promise<"shared" | "downloaded" | "cancelled"> {
  const text = ideasAsText(await d.notes.toArray(), await d.topics.toArray(), now);
  const name = `Twiceover ${new Date(now).toISOString().slice(0, 10)}.md`;
  const file = new File([text], name, { type: "text/markdown" });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: "Twiceover" }); return "shared" }
    catch (e) { if ((e as Error)?.name === "AbortError") return "cancelled" } // anything else: fall back to a download
  }
  const url = URL.createObjectURL(file), a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return "downloaded";
}
