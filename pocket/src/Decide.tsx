// Step 5 pieces used by both Review and the Library's note view:
//  - Decide: the three choices (Do / Park / Kill) and, for Do, the first small step.
//  - Replies + ReplyButton: talk back to an idea. A reply is a short recording linked to the idea; it's backed up and
//    written out like any note, but isn't an idea of its own (it never shows up in Review or as its own Library entry).
import { useEffect, useRef, useState } from "react";
import { LiveWords, phoneWordsOn, speechAvailable } from "./speech";
import { useLiveQuery } from "dexie-react-hooks";
import { db, decide, editNote, PARK_FOR, saveRecording, type Decision, type Note } from "./db";
import { MAX_MS, micErrorMessage, VoiceRecorder, WARN_MS } from "./recorder";
import { requestSync, useSyncState } from "./syncManager";
import { suggestNextStep } from "./cloud";
import Player from "./Player";

const clock = (ms: number) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` };
const shortDate = (t: number) => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" });

export const DECISION_LABEL: Record<Decision, string> = { do: "Doing", park: "Parked", kill: "Killed" };

// The three buttons. `onDecided` lets Review move on (and offer Undo).
// `also`: other times you said the same idea (step 6). With the box ticked, they get the same verdict.
export function DecideButtons({ note, onDecided, also = [] }: { note: Note; onDecided?: (d: Decision, before: Note, alsoBefore: Note[]) => void; also?: Note[] }) {
  const [parking, setParking] = useState(false);
  const [together, setTogether] = useState(true);
  const go = async (d: Decision, parkDays?: number) => {
    const before = { ...note }, alsoBefore = together ? also.map(n => ({ ...n })) : [];
    await decide(db, note.id, d, { parkDays });
    for (const n of alsoBefore) await decide(db, n.id, d, { parkDays });
    setParking(false); requestSync();
    onDecided?.(d, before, alsoBefore);
  };
  const box = also.length > 0 && (
    <label className="echo-together">
      <input type="checkbox" checked={together} onChange={e => setTogether(e.target.checked)} />
      Same verdict for the other {also.length === 1 ? "time" : `${also.length} times`} you said it
    </label>
  );
  if (parking) return (
    <div className="decide">
      <p className="decide-q">Park it for…</p>
      <div className="decide-row">
        <button className="dbtn park" onClick={() => go("park", PARK_FOR.week)}>A week</button>
        <button className="dbtn park" onClick={() => go("park", PARK_FOR.month)}>A month</button>
        <button className="dbtn park" onClick={() => go("park", PARK_FOR.quarter)}>3 months</button>
      </div>
      {box}
      <button className="linkish" onClick={() => setParking(false)}>Back</button>
    </div>
  );
  return (
    <div className="decide">
      <div className="decide-row">
        <button className={"dbtn do" + (note.decision === "do" ? " on" : "")} onClick={() => go("do")}>Do</button>
        <button className={"dbtn park" + (note.decision === "park" ? " on" : "")} onClick={() => setParking(true)}>Park</button>
        <button className={"dbtn kill" + (note.decision === "kill" ? " on" : "")} onClick={() => go("kill")}>Kill</button>
      </div>
      {box}
    </div>
  );
}

// For a "Do": what's the first small step? Type one, or ask Claude for one (online, uses one AI call).
export function NextStep({ note, onDone, inReview }: { note: Note; onDone?: () => void; inReview?: boolean }) {
  const sync = useSyncState();
  const [text, setText] = useState(note.nextStep || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { setText(note.nextStep || "") }, [note.id, note.nextStep]);
  const canAsk = sync.configured && sync.signedIn && navigator.onLine && note.status === "transcribed" && !!note.transcript;
  const why = !sync.configured || !sync.signedIn ? "Sign in to backup to get suggestions."
    : !navigator.onLine ? "Suggestions need signal." : note.status !== "transcribed" || !note.transcript ? "Suggestions come once the idea is written out." : "";
  const ask = async () => {
    setBusy(true); setErr("");
    try { setText(await suggestNextStep(note.id)) } catch (e) { setErr((e as Error)?.message || String(e)) } finally { setBusy(false) }
  };
  const save = async () => { await editNote(db, note.id, { nextStep: text }); requestSync(); onDone?.() };
  return (
    <form className="next" onSubmit={e => { e.preventDefault(); save() }}>
      <label className="next-label" htmlFor={"ns-" + note.id}>First small step</label>
      <textarea id={"ns-" + note.id} className="field next-field" rows={2} maxLength={300} placeholder="e.g. Ask two friends if they'd pay for it" value={text} onChange={e => setText(e.target.value)} />
      {err && <p className="warn-box">{err}</p>}
      <div className="row">
        <button className="btn primary">{inReview ? "Save and next" : "Save step"}</button>
        <button type="button" className="btn" onClick={ask} disabled={!canAsk || busy}>{busy ? "Thinking…" : "Suggest one"}</button>
        {onDone && <button type="button" className="linkish" onClick={onDone}>{inReview ? "Skip" : "Cancel"}</button>}
      </div>
      {why && <p className="muted small">{why}</p>}
    </form>
  );
}

// The replies under an idea, oldest first.
export function Replies({ parent }: { parent: Note }) {
  const replies = useLiveQuery(() => db.notes.filter(n => n.replyTo === parent.id).sortBy("createdAt"), [parent.id], []);
  if (!replies.length) return null;
  return (
    <div className="replies">
      {replies.map(r => (
        <div key={r.id} className="reply">
          <p className="reply-head">Your reply · {shortDate(r.createdAt)}{r.status === "uploaded" && !r.tError ? " · writing it out…" : ""}</p>
          <Player note={r} compact />
          {r.transcript !== undefined && (
            <details className="said"><summary>What you said</summary><p>{r.transcript || "Nothing heard."}</p></details>
          )}
        </div>
      ))}
    </div>
  );
}

// "Reply by voice": records a short follow-up thought about this idea.
export function ReplyButton({ parent }: { parent: Note }) {
  const [phase, setPhase] = useState<"idle" | "starting" | "recording" | "saving">("idle");
  const [ms, setMs] = useState(0);
  const [level, setLevel] = useState(0);
  const [err, setErr] = useState("");
  const rec = useRef<VoiceRecorder | null>(null);
  const live = useRef<LiveWords | null>(null);
  const finishing = useRef(false);

  const finish = async () => {
    const r = rec.current; if (!r || finishing.current) return;
    finishing.current = true; setPhase("saving");
    try {
      const f = await r.stop();
      const words = await live.current?.finish().catch(() => "") ?? "";
      await saveRecording(db, { ...f, topicId: parent.topicId, replyTo: parent.id, words });
      requestSync();
    } catch (e) { setErr("Couldn't save that reply: " + ((e as Error)?.message || e)) }
    finally { rec.current = null; live.current = null; finishing.current = false; setPhase("idle"); setLevel(0); setMs(0) }
  };
  const start = async () => {
    setErr(""); setMs(0); setPhase("starting");
    const r = new VoiceRecorder(db, parent.topicId, { onTick: setMs, onLevel: setLevel, onLimit: () => finish() }, parent.id);
    try {
      await r.start(); rec.current = r; setPhase("recording");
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
  useEffect(() => () => { rec.current?.cancel().catch(() => {}) }, []);

  const on = phase === "recording";
  return (
    <div className="reply-rec">
      <button className={"reply-btn" + (on ? " on" : "")} style={{ ["--lvl" as string]: level.toFixed(3) }} onClick={on ? finish : start} disabled={phase === "starting" || phase === "saving"}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          {on ? <rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" stroke="none" /> : <><rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></>}
        </svg>
        {phase === "starting" ? "Starting…" : phase === "saving" ? "Saving…" : on ? `${clock(ms)}${ms >= WARN_MS ? ` · ${Math.ceil((MAX_MS - ms) / 1000)}s left` : ""} · tap to save` : "Reply by voice"}
      </button>
      {on && <button className="linkish" onClick={cancel}>Cancel</button>}
      {err && <p className="warn-box">{err}</p>}
    </div>
  );
}
