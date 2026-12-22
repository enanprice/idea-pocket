// Adding to an idea after you've said it: another voice note, or a few typed words. Each add-on is stored under the idea
// (backed up and searchable like any note) but isn't an idea of its own: it never shows as its own dot in the web,
// its own Review card or its own Library row. You see add-ons when you open or expand the idea.
import { useEffect, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { addWritten, db, isWritten, saveRecording, type Note } from "./db";
import { MAX_MS, micErrorMessage, VoiceRecorder, WARN_MS } from "./recorder";
import { LiveWords, phoneWordsOn, speechAvailable } from "./speech";
import { requestSync } from "./syncManager";
import Player from "./Player";
import { deleteWithUndo, say } from "./Undo";

const clock = (ms: number) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` };
const shortDate = (t: number) => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" });

export const useAddOns = (parentId: string) => useLiveQuery(() => db.notes.filter(n => n.replyTo === parentId).sortBy("createdAt"), [parentId], [] as Note[]);

// Everything added to an idea, oldest first, as a thread under it.
export function AddOnList({ parent, compact }: { parent: Note; compact?: boolean }) {
  const addOns = useAddOns(parent.id);
  if (!addOns.length) return null;
  const remove = (n: Note) => deleteWithUndo(n.id, isWritten(n) ? "Note deleted" : "Voice note deleted");
  return (
    <ol className={"addons" + (compact ? " compact" : "")} aria-label="Added later">
      {addOns.map(n => (
        <li key={n.id} className={"addon " + (isWritten(n) ? "written" : "voice")}>
          <p className="addon-head">
            <span className="addon-kind" aria-hidden="true">{isWritten(n) ? "✎" : "◉"}</span>
            {isWritten(n) ? "Written" : "Said"} {shortDate(n.createdAt)}{!isWritten(n) && n.durationMs ? ` · ${clock(n.durationMs)}` : ""}
            {n.status === "uploaded" && !n.tError ? " · writing it out…" : ""}
            {!compact && <button className="addon-x" aria-label="Delete" onClick={() => remove(n)}>×</button>}
          </p>
          {isWritten(n) ? <p className="addon-text">{n.transcript}</p> : <>
            {!compact && <Player note={n} compact />}
            {n.transcript ? <p className="addon-text">{n.transcript}</p> : n.transcript === "" ? <p className="addon-text muted">Nothing heard.</p> : null}
          </>}
        </li>
      ))}
    </ol>
  );
}

// "Add by voice" and "Add in writing".
export function AddOnButtons({ parent }: { parent: Note }) {
  const key = "pocket-adding-" + parent.id; // half-typed words survive leaving the screen
  const [writing, setWriting] = useState(() => !!localStorage.getItem(key));
  const [text, setTextOnly] = useState(() => localStorage.getItem(key) || "");
  const setText = (t: string) => { setTextOnly(t); try { t ? localStorage.setItem(key, t) : localStorage.removeItem(key) } catch { /* full: it's still on screen */ } };
  const save = async () => { if (!text.trim()) return; await addWritten(db, parent, text); setText(""); setWriting(false); requestSync() };
  if (writing) return (
    <form className="addon-write" onSubmit={e => { e.preventDefault(); save() }}>
      <textarea className="field" rows={3} autoFocus={!text} maxLength={4000} placeholder="Add to this idea: a detail, a doubt, who to ask…" value={text} onChange={e => setText(e.target.value)} aria-label="Add in writing" />
      <div className="row"><button className="btn primary" disabled={!text.trim()}>Add</button><button type="button" className="linkish" onClick={() => { if (text.trim().length > 20 && !confirm("Throw these words away?")) return; setWriting(false); setText("") }}>Cancel</button></div>
    </form>
  );
  return (
    <div className="addon-btns">
      <VoiceAddOn parent={parent} />
      <button className="addon-btn" onClick={() => setWriting(true)}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="M13.5 6.5l4 4" /></svg>
        Add in writing
      </button>
    </div>
  );
}

// Records a short follow-up thought about the idea.
function VoiceAddOn({ parent }: { parent: Note }) {
  const [phase, setPhase] = useState<"idle" | "starting" | "recording" | "saving">("idle");
  const [ms, setMs] = useState(0);
  const [level, setLevel] = useState(0);
  const [err, setErr] = useState("");
  const rec = useRef<VoiceRecorder | null>(null);
  const live = useRef<LiveWords | null>(null);
  const finishing = useRef(false);
  const here = useRef(true);

  const finish = async () => {
    const r = rec.current; if (!r || finishing.current) return;
    finishing.current = true; setPhase("saving");
    try {
      const f = await r.stop();
      const words = await live.current?.finish().catch(() => "") ?? "";
      if (!(await db.notes.get(parent.id))) { await db.drafts.where("draftId").equals(f.draftId).delete(); return } // you deleted the idea while recording
      await saveRecording(db, { ...f, topicId: parent.topicId, replyTo: parent.id, words });
      requestSync(); if (!here.current) say("Voice note saved");
    } catch (e) { setErr("Couldn't save that: " + ((e as Error)?.message || e)) }
    finally { rec.current = null; live.current = null; finishing.current = false; setPhase("idle"); setLevel(0); setMs(0) }
  };
  const start = async () => {
    setErr(""); setMs(0); setPhase("starting");
    const r = new VoiceRecorder(db, parent.topicId, { onTick: setMs, onLevel: setLevel, onLimit: () => finish(), onCut: () => finish() }, parent.id);
    try {
      await r.start(); if (!here.current) { await r.cancel(); return }
      rec.current = r; setPhase("recording");
      if (phoneWordsOn() && speechAvailable()) { const w = new LiveWords(); if (w.start()) live.current = w } // free words
    }
    catch (e) { setErr(micErrorMessage(e)); setPhase("idle"); await r.cancel().catch(() => {}) }
  };
  const cancel = async () => { const r = rec.current; rec.current = null; live.current?.cancel(); live.current = null; await r?.cancel(); setPhase("idle"); setLevel(0); setMs(0) };
  // iPhones cut the mic when you leave the app: save what's there.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === "hidden" && rec.current) finish() };
    document.addEventListener("visibilitychange", onHide); addEventListener("pagehide", onHide);
    return () => { document.removeEventListener("visibilitychange", onHide); removeEventListener("pagehide", onHide) };
  });
  // Leaving mid-recording keeps it.
  const finishNow = useRef(finish); finishNow.current = finish;
  useEffect(() => { here.current = true; return () => { here.current = false; if (rec.current) finishNow.current() } }, []);

  const on = phase === "recording";
  return (
    <>
      <button className={"addon-btn" + (on ? " on" : "")} style={{ ["--lvl" as string]: level.toFixed(3) }} onClick={on ? finish : start} disabled={phase === "starting" || phase === "saving"}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          {on ? <rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" stroke="none" /> : <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></>}
        </svg>
        {phase === "starting" ? "Starting…" : phase === "saving" ? "Saving…" : on ? `${clock(ms)}${ms >= WARN_MS ? ` · ${Math.ceil((MAX_MS - ms) / 1000)}s left` : ""} · tap to save` : "Add by voice"}
      </button>
      {on && <button className="linkish" onClick={cancel}>Cancel</button>}
      {err && <p className="warn-box">{err}</p>}
    </>
  );
}
