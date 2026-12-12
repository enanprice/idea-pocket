// Review: one idea at a time, oldest first, until each has a verdict: Do, Park or Kill.
// Parked ideas come back here when their time is up. Killed ideas aren't deleted: they stay searchable in the Library.
// Below the queue: what you're doing (with its first step), what's parked, and what's killed.
import { useEffect, useMemo, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db, decide, displayTitle, editNote, isDue, isIdea, isResting, readyAt, type Decision, type Note } from "./db";
import { DecideButtons, NextStep } from "./Decide";
import { AddOnButtons, AddOnList } from "./AddOns";
import { requestSync } from "./syncManager";
import Player from "./Player";
import { Echo, EchoMark, useEchoes } from "./Echo";
import { oncePerEcho } from "./recurrence";
import { StepOut } from "./Reminders";

const clock = (ms: number) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` };
const date = (t: number) => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", ...(new Date(t).getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) });
const VERB: Record<Decision, string> = { do: "Started", park: "Saved for later", kill: "Dropped" };

// "back in 5 hours", "back in 20 minutes"
const readyIn = (ms: number) => { const h = Math.floor(ms / 3600e3); return h >= 1 ? `back in ${h} hour${h === 1 ? "" : "s"}` : `back in ${Math.max(1, Math.ceil(ms / 60e3))} min` };

export default function ReviewScreen() {
  const ideas = useLiveQuery(() => db.notes.orderBy("createdAt").filter(isIdea).toArray(), [], undefined);
  const topics = useLiveQuery(() => db.topics.toArray(), [], []);
  const topicName = (id: string | null) => (id && topics.find(t => t.id === id)?.name) || "Unsorted";
  const [later, setLater] = useState<string[]>([]);           // "Not now" this visit: goes to the back of the queue
  const [early, setEarly] = useState<string[]>([]);           // resting ideas you chose to look at now anyway
  const [planning, setPlanning] = useState<string | null>(null); // just said Do: ask for the first step before moving on
  const [undo, setUndo] = useState<{ before: Note; d: Decision; also: Note[] } | null>(null);
  const echoes = useEchoes();
  const undoTimer = useRef<number>(undefined);
  useEffect(() => () => clearTimeout(undoTimer.current), []);

  const now = Date.now();
  const due = useMemo(() => {
    const pulled = (ideas || []).filter(n => early.includes(n.id) && isResting(n, now));
    const list = oncePerEcho([...pulled, ...(ideas || []).filter(n => isDue(n, now))], echoes); // said it 3 times? one card, one verdict
    return [...list.filter(n => !later.includes(n.id)), ...later.map(id => list.find(n => n.id === id)).filter((n): n is Note => !!n)];
  }, [ideas, later, early, echoes]);
  if (!ideas) return <section className="review" />;

  const planNote = planning ? ideas.find(n => n.id === planning) : undefined;
  const current = planNote || due[0];
  const once = (l: Note[]) => oncePerEcho(l, echoes);
  const doing = once(ideas.filter(n => n.decision === "do" && !n.doneAt).reverse());
  const done = once(ideas.filter(n => n.decision === "do" && n.doneAt).sort((a, b) => b.doneAt! - a.doneAt!));
  const parked = once(ideas.filter(n => n.decision === "park" && !isDue(n, now)).sort((a, b) => (a.parkUntil ?? 0) - (b.parkUntil ?? 0)));
  const killed = once(ideas.filter(n => n.decision === "kill").reverse());
  const resting = once(ideas.filter(n => isResting(n, now) && !early.includes(n.id)).sort((a, b) => a.createdAt - b.createdAt));
  const group = current && echoes.get(current.id);
  const alsoDue = (group || []).filter(n => n.id !== current?.id && isDue(n, now));
  // Ideas you keep coming back to (3+ times), biggest first, once each.
  const knocking = [...new Set(echoes.values())].filter(g => g.length >= 3).sort((a, b) => b.length - a.length);
  // "Review now" / "Bring back" act on every mention with the same verdict, or the next one would just take its place.
  const reopen = async (n: Note) => { for (const x of (echoes.get(n.id) || [n]).filter(x => x.decision === n.decision)) await decide(db, x.id, undefined); requestSync() };
  const mark = (n: Note) => echoes.has(n.id) ? <EchoMark n={echoes.get(n.id)!.length} /> : null;

  const decided = (d: Decision, before: Note, also: Note[]) => {
    setLater(l => l.filter(id => id !== before.id));
    if (d === "do") setPlanning(before.id);
    clearTimeout(undoTimer.current);
    setUndo({ before, d, also });
    undoTimer.current = window.setTimeout(() => setUndo(null), 6000);
  };
  const undoIt = async () => {
    if (!undo) return;
    for (const b of [undo.before, ...undo.also])
      await editNote(db, b.id, { decision: b.decision, decidedAt: b.decidedAt, parkUntil: b.parkUntil, doneAt: b.doneAt, nextStep: b.nextStep });
    requestSync(); setPlanning(null); setUndo(null);
  };

  return (
    <section className="review">
      <h1>Second look</h1>
      <p className="muted review-sub">
        {due.length ? `${due.length} idea${due.length === 1 ? "" : "s"} waiting for a second look.`
          : resting.length ? `Nothing ready yet. ${resting.length === 1 ? "1 idea is" : `${resting.length} ideas are`} resting: each comes back here a day after you said it, when you can judge it with a clear head.`
          : ideas.length ? "Nothing waiting. You've given every idea its second look." : "Ideas you record come back here a day later, once you've slept on them, for a second look."}
      </p>

      {current && (
        <article className="rv-card" key={current.id}>
          {current.decision === "park" && !planNote && <p className="rv-back">Saved for later on {date(current.decidedAt ?? current.createdAt)} · back for another look</p>}
          <h2 className="rv-title">{displayTitle(current)}</h2>
          <p className="muted small">{date(current.createdAt)}{!current.noAudio && ` · ${clock(current.durationMs)}`} · {topicName(current.topicId)}</p>
          {group && <Echo note={current} group={group} timeline />}
          {!current.noAudio && <Player note={current} />}
          {current.transcript !== undefined && (
            <details className="said"><summary>What you said</summary><p>{current.transcript || "Nothing heard."}</p></details>
          )}
          {(current.idea || current.why) && <p className="rv-old">{current.idea}{current.why ? ` ${current.why}` : ""}</p>}
          <AddOnList parent={current} />
          <AddOnButtons parent={current} />

          {planNote ? (
            <>
              <p className="rv-verdict do">Started. What's the first small step?</p>
              <NextStep note={planNote} onDone={() => setPlanning(null)} inReview />
            </>
          ) : (
            <>
              <DecideButtons note={current} onDecided={decided} also={alsoDue} />
              {due.length > 1 && <button className="linkish rv-later" onClick={() => setLater(l => [...l.filter(id => id !== current.id), current.id])}>Not now: show me the next one</button>}
            </>
          )}
        </article>
      )}

      {undo && (
        <div className="toast" role="status">
          <span>{VERB[undo.d]}: {displayTitle(undo.before)}{undo.also.length ? ` (+${undo.also.length} more)` : ""}</span>
          <button onClick={undoIt}>Undo</button>
        </div>
      )}

      {knocking.length > 0 && (
        <details className="rv-section echo-section">
          <summary><h3>Keeps coming back <span>{knocking.length}</span></h3></summary>
          {knocking.map(g => { const last = g[g.length - 1]; return (
            <div key={g[0].id} className="echo-row"><b>{displayTitle(last)}</b><Echo note={last} group={g} /></div>
          ) })}
        </details>
      )}
      {resting.length > 0 && (
        <details className="rv-section">
          <summary><h3>Resting <span>{resting.length}</span></h3></summary>
          <p className="muted small">Said in the last day. Each one comes back on its own; you don't need to do anything.</p>
          {resting.map(n => <p key={n.id} className="rv-line"><b>{displayTitle(n)} {mark(n)}</b><span className="muted small">{readyIn(readyAt(n) - now)}</span><button className="linkish" onClick={() => setEarly(e => [...e, n.id])}>Look now</button></p>)}
        </details>
      )}
      {doing.length > 0 && (
        <div className="rv-section">
          <h3>Started <span>{doing.length}</span></h3>
          {doing.map(n => <DoingItem key={n.id} note={n} />)}
        </div>
      )}
      {parked.length > 0 && (
        <details className="rv-section">
          <summary><h3>Later <span>{parked.length}</span></h3></summary>
          {parked.map(n => <p key={n.id} className="rv-line"><b>{displayTitle(n)} {mark(n)}</b><span className="muted small">back {date(n.parkUntil ?? 0)}</span><button className="linkish" onClick={() => reopen(n)}>Look now</button></p>)}
        </details>
      )}
      {done.length > 0 && (
        <details className="rv-section">
          <summary><h3>Done <span>{done.length}</span></h3></summary>
          {done.map(n => <p key={n.id} className="rv-line"><b>{displayTitle(n)} {mark(n)}</b><span className="muted small">{n.nextStep ? `${n.nextStep} · ` : ""}{date(n.doneAt!)}</span></p>)}
        </details>
      )}
      {killed.length > 0 && (
        <details className="rv-section">
          <summary><h3>Dropped <span>{killed.length}</span></h3></summary>
          <p className="muted small">Still in the Library and search, in case one comes back to life.</p>
          {killed.map(n => <p key={n.id} className="rv-line"><b>{displayTitle(n)} {mark(n)}</b><button className="linkish" onClick={() => reopen(n)}>Bring back</button></p>)}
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
          <StepOut note={note} />
        </>
      )}
    </div>
  );
}
