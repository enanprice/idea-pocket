// Step 5 pieces used by both Review and the Library's note view:
//  - Decide: the three choices (Start it / Later / Drop it) and, for Start it, the first small step.
//  (Adding more to an idea, by voice or in writing, is in AddOns.tsx.)
import { useEffect, useRef, useState } from "react";
import { db, decide, editNote, PARK_FOR, type Decision, type Note } from "./db";
import { requestSync, useSyncState } from "./syncManager";
import { suggestNextStep } from "./cloud";


// The verdict after a second look. Stored as do / park / kill; shown in plain words.
export const DECISION_LABEL: Record<Decision, string> = { do: "Started", park: "Later", kill: "Dropped" };

// The three buttons, in the order you swipe: drop on the left, start on the right. `onDecided` lets Review move on (and offer Undo).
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
      <p className="decide-q">Bring it back in…</p>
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
        <button className={"dbtn kill" + (note.decision === "kill" ? " on" : "")} onClick={() => go("kill")}>Drop it</button>
        <button className={"dbtn park" + (note.decision === "park" ? " on" : "")} onClick={() => setParking(true)}>Later</button>
        <button className={"dbtn do" + (note.decision === "do" ? " on" : "")} onClick={() => go("do")}>Start it</button>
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
  const put = async () => { await editNote(db, note.id, { nextStep: text }); requestSync() };
  const save = async () => { dropped.current = true; await put(); onDone?.(); dropped.current = false };
  // Leaving with a half-typed step keeps it; only Skip or Cancel throws it away.
  const dropped = useRef(false), leaving = useRef(() => {});
  leaving.current = () => { if (!dropped.current && text.trim() && text !== (note.nextStep || "")) put() };
  useEffect(() => () => leaving.current(), []);
  return (
    <form className="next" onSubmit={e => { e.preventDefault(); save() }}>
      <label className="next-label" htmlFor={"ns-" + note.id}>First small step</label>
      <textarea id={"ns-" + note.id} className="field next-field" rows={2} maxLength={300} placeholder="e.g. Ask two friends if they'd pay for it" value={text} onChange={e => setText(e.target.value)} />
      {err && <p className="warn-box">{err}</p>}
      <div className="row">
        <button className="btn primary">{inReview ? "Save and next" : "Save step"}</button>
        <button type="button" className="btn" onClick={ask} disabled={!canAsk || busy}>{busy ? "Thinking…" : "Suggest one"}</button>
        {onDone && <button type="button" className="linkish" onClick={() => { dropped.current = true; onDone() }}>{inReview ? "Skip" : "Cancel"}</button>}
      </div>
      {why && <p className="muted small">{why}</p>}
    </form>
  );
}
