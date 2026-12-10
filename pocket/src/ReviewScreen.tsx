// Review: one idea at a time, oldest first, until each has a verdict: Do, Park or Kill.
// Parked ideas come back here when their time is up. Killed ideas aren't deleted: they stay searchable in the Library.
// Below the queue: what you're doing (with its first step), what's parked, and what's killed.
import { useEffect, useMemo, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db, decide, displayTitle, editNote, isDue, isIdea, type Decision, type Note } from "./db";
import { DecideButtons, NextStep, Replies, ReplyButton } from "./Decide";
import { requestSync } from "./syncManager";
import Player from "./Player";

const clock = (ms: number) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` };
const date = (t: number) => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", ...(new Date(t).getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) });
const VERB: Record<Decision, string> = { do: "Doing", park: "Parked", kill: "Killed" };

export default function ReviewScreen() {
  const ideas = useLiveQuery(() => db.notes.orderBy("createdAt").filter(isIdea).toArray(), [], undefined);
  const topics = useLiveQuery(() => db.topics.toArray(), [], []);
  const topicName = (id: string | null) => (id && topics.find(t => t.id === id)?.name) || "Unsorted";
  const [later, setLater] = useState<string[]>([]);           // "Not now" this visit: goes to the back of the queue
  const [planning, setPlanning] = useState<string | null>(null); // just said Do: ask for the first step before moving on
  const [undo, setUndo] = useState<{ before: Note; d: Decision } | null>(null);
  const undoTimer = useRef<number>(undefined);
  useEffect(() => () => clearTimeout(undoTimer.current), []);

  const now = Date.now();
  const due = useMemo(() => {
    const list = (ideas || []).filter(n => isDue(n, now));
    return [...list.filter(n => !later.includes(n.id)), ...later.map(id => list.find(n => n.id === id)).filter((n): n is Note => !!n)];
  }, [ideas, later]);
  if (!ideas) return <section className="review" />;

  const planNote = planning ? ideas.find(n => n.id === planning) : undefined;
  const current = planNote || due[0];
  const doing = ideas.filter(n => n.decision === "do" && !n.doneAt).reverse();
  const done = ideas.filter(n => n.decision === "do" && n.doneAt).sort((a, b) => b.doneAt! - a.doneAt!);
  const parked = ideas.filter(n => n.decision === "park" && !isDue(n, now)).sort((a, b) => (a.parkUntil ?? 0) - (b.parkUntil ?? 0));
  const killed = ideas.filter(n => n.decision === "kill").reverse();

  const decided = (d: Decision, before: Note) => {
    setLater(l => l.filter(id => id !== before.id));
    if (d === "do") setPlanning(before.id);
    clearTimeout(undoTimer.current);
    setUndo({ before, d });
    undoTimer.current = window.setTimeout(() => setUndo(null), 6000);
  };
  const undoIt = async () => {
    if (!undo) return;
    const b = undo.before;
    await editNote(db, b.id, { decision: b.decision, decidedAt: b.decidedAt, parkUntil: b.parkUntil, doneAt: b.doneAt, nextStep: b.nextStep });
    requestSync(); setPlanning(null); setUndo(null);
  };

  return (
    <section className="review">
      <h1>Review</h1>
      <p className="muted review-sub">
        {due.length ? `${due.length} idea${due.length === 1 ? "" : "s"} waiting for a verdict.` : ideas.length ? "Nothing waiting. Every idea has a verdict." : "Ideas you record land here until you decide what to do with them."}
      </p>

      {current && (
        <article className="rv-card" key={current.id}>
          {current.decision === "park" && !planNote && <p className="rv-back">Back from parking · parked {date(current.decidedAt ?? current.createdAt)}</p>}
          <h2 className="rv-title">{displayTitle(current)}</h2>
          <p className="muted small">{date(current.createdAt)}{!current.noAudio && ` · ${clock(current.durationMs)}`} · {topicName(current.topicId)}</p>
          {!current.noAudio && <Player note={current} />}
          {current.transcript !== undefined && (
            <details className="said"><summary>What you said</summary><p>{current.transcript || "Nothing heard."}</p></details>
          )}
          {(current.idea || current.why) && <p className="rv-old">{current.idea}{current.why ? ` ${current.why}` : ""}</p>}
          <Replies parent={current} />
          <ReplyButton parent={current} />

          {planNote ? (
            <>
              <p className="rv-verdict do">Doing it.</p>
              <NextStep note={planNote} onDone={() => setPlanning(null)} inReview />
            </>
          ) : (
            <>
              <DecideButtons note={current} onDecided={decided} />
              {due.length > 1 && <button className="linkish rv-later" onClick={() => setLater(l => [...l.filter(id => id !== current.id), current.id])}>Not now: show me the next one</button>}
            </>
          )}
        </article>
      )}

      {undo && (
        <div className="toast" role="status">
          <span>{VERB[undo.d]}: {displayTitle(undo.before)}</span>
          <button onClick={undoIt}>Undo</button>
        </div>
      )}

      {doing.length > 0 && (
        <div className="rv-section">
          <h3>Doing <span>{doing.length}</span></h3>
          {doing.map(n => <DoingItem key={n.id} note={n} />)}
        </div>
      )}
      {parked.length > 0 && (
        <details className="rv-section">
          <summary><h3>Parked <span>{parked.length}</span></h3></summary>
          {parked.map(n => <p key={n.id} className="rv-line"><b>{displayTitle(n)}</b><span className="muted small">back {date(n.parkUntil ?? 0)}</span><button className="linkish" onClick={() => decide(db, n.id, undefined).then(() => requestSync())}>Review now</button></p>)}
        </details>
      )}
      {done.length > 0 && (
        <details className="rv-section">
          <summary><h3>Done <span>{done.length}</span></h3></summary>
          {done.map(n => <p key={n.id} className="rv-line"><b>{displayTitle(n)}</b><span className="muted small">{n.nextStep ? `${n.nextStep} · ` : ""}{date(n.doneAt!)}</span></p>)}
        </details>
      )}
      {killed.length > 0 && (
        <details className="rv-section">
          <summary><h3>Killed <span>{killed.length}</span></h3></summary>
          <p className="muted small">Still in the Library and search, in case one comes back to life.</p>
          {killed.map(n => <p key={n.id} className="rv-line"><b>{displayTitle(n)}</b><button className="linkish" onClick={() => decide(db, n.id, undefined).then(() => requestSync())}>Bring back</button></p>)}
        </details>
      )}
    </section>
  );
}

// An idea you're doing: its first step, a tick when it's done, and a way to set or change the step.
function DoingItem({ note }: { note: Note }) {
  const [editing, setEditing] = useState(false);
  const tick = async () => { await editNote(db, note.id, { doneAt: Date.now() }); requestSync() };
  return (
    <div className="doing">
      <p className="doing-title">{displayTitle(note)}</p>
      {editing ? <NextStep note={note} onDone={() => setEditing(false)} /> : (
        <>
          {note.nextStep ? <p className="doing-step">→ {note.nextStep}</p> : <p className="muted small">No first step yet.</p>}
          <div className="row">
            {note.nextStep && <button className="btn primary small-btn" onClick={tick}>Done ✓</button>}
            <button className="linkish" onClick={() => setEditing(true)}>{note.nextStep ? "Change step" : "Add a first step"}</button>
          </div>
        </>
      )}
    </div>
  );
}
