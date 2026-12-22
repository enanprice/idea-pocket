// The first half of "Dig deeper" for one idea: questions, then a plan. (The web research below it is optional.)
import { useEffect, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { askAbout, planFor } from "./cloud";
import { db, editNote } from "./db";
import { ANSWER_MAX, answered, getQuestions, makePlan, savedExpansion, setAnswer, type Expansion } from "./expand";
import { LiveWords, phoneWordsOn, speechAvailable } from "./speech";
import { requestSync } from "./syncManager";

// These carry on if you leave the page; coming back picks them up.
const running = new Map<string, { what: "ask" | "plan"; p: Promise<unknown> }>();

export default function Expand({ id, blocked }: { id: string; blocked?: string }) {
  const got = useLiveQuery(async () => ({ e: await savedExpansion(db, id), note: await db.notes.get(id) }), [id]);
  const [busy, setBusy] = useState(running.get(id)?.what);
  const [editing, setEditing] = useState(false);
  const [err, setErr] = useState("");
  const here = useRef(true);
  const follow = (r: { what: "ask" | "plan"; p: Promise<unknown> }) => {
    setBusy(r.what); setErr("");
    r.p.then(() => { if (here.current) setEditing(false) }, e => { if (here.current) setErr((e as Error)?.message || String(e)) })
      .finally(() => { if (running.get(id) === r) running.delete(id); if (here.current) setBusy(undefined) });
  };
  useEffect(() => { here.current = true; const r = running.get(id); if (r) follow(r); return () => { here.current = false } }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = (what: "ask" | "plan", p: Promise<unknown>) => { const r = { what, p }; running.set(id, r); follow(r) };

  if (!got?.note) return null;
  const { e, note } = got;
  const ask = () => {
    if (e && answered(e).length && !e.addOn && !confirm("Get new questions? Your answers to these go.")) return;
    go("ask", getQuestions(db, id, askAbout));
  };

  if (busy) return (
    <div className="dig-busy" aria-live="polite">
      <span className="dig-orbit" aria-hidden="true"><i /><i /><i /></span>
      <p>{busy === "ask" ? "Thinking about what to ask…" : "Writing your plan…"}</p>
      <p className="dig-muted">A few seconds. You can leave; it carries on.</p>
    </div>);
  const problem = err && <p className="dig-err" role="alert">{err}</p>;

  if (!e) return (
    <div className="dig-intro">
      <p>Two or three questions about this idea, then a short plan made from your answers.</p>
      {problem}
      {blocked ? <p className="dig-blocked">{blocked}</p> : <button className="dig-go" onClick={ask}>Ask me</button>}
    </div>);

  if (!e.plan || editing) return <Questions id={id} e={e} blocked={blocked} problem={problem} onAsk={ask}
    onPlan={() => go("plan", makePlan(db, note, planFor).finally(() => requestSync()))} onCancel={e.plan ? () => setEditing(false) : undefined} />;

  const { plan } = e, first = plan.steps[0], mine = note.nextStep === first;
  const use = async () => {
    if (note.nextStep && !confirm(`Replace your first step? It's now “${note.nextStep}”`)) return;
    await editNote(db, id, { nextStep: first }); requestSync();
  };
  return (
    <article className="dig-report">
      <p className="dig-summary">{plan.what}</p>
      <section>
        <h2>First steps</h2>
        <ol className="dig-dirs">{plan.steps.map((s, i) => <li key={i}><b>{s}</b>{i === 0 && <><br /><button className="dig-use" onClick={use} disabled={mine}>{mine ? "Saved as your first step ✓" : "Make this my first step"}</button></>}</li>)}</ol>
      </section>
      {plan.sink && <section>
        <h2>Most likely to sink it</h2>
        <ul className="dig-risks"><li><p>{plan.sink}</p>{plan.check && <p className="dig-check"><span>Check it:</span> {plan.check}</p>}</li></ul>
      </section>}
      {problem}
      <button className="linkish" onClick={() => { setErr(""); setEditing(true) }}>Change my answers</button>
    </article>);
}

function Questions({ id, e, blocked, problem, onAsk, onPlan, onCancel }: { id: string; e: Expansion; blocked?: string; problem: React.ReactNode; onAsk: () => void; onPlan: () => void; onCancel?: () => void }) {
  const [text, setText] = useState(e.answers);
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const change = (i: number, t: string) => { const v = t.slice(0, ANSWER_MAX); setText(all => all.map((x, k) => (k === i ? v : x))); saving.current = setAnswer(db, id, i, v) }; // kept at every letter
  // Speaking an answer uses the phone's own dictation, one box at a time.
  const [mic, setMic] = useState<number | null>(null);
  const [micErr, setMicErr] = useState("");
  const live = useRef<{ w: LiveWords; i: number; before: string } | null>(null);
  const stop = async () => { const l = live.current; if (!l) return; live.current = null; setMic(null); const t = await l.w.finish(); if (t) change(l.i, `${l.before}${t}`); if (l.w.problem) setMicErr("Couldn't listen: " + l.w.problem + " You can type instead.") };
  const speak = async (i: number) => {
    const same = live.current?.i === i; void stop(); if (same) return;
    setMicErr("");
    const before = text[i] ? text[i].trim() + " " : "", w = new LiveWords(t => { if (live.current?.w === w) change(i, before + t) });
    if (w.start()) { live.current = { w, i, before }; setMic(i) } else setMicErr("Couldn't start listening. You can type instead.");
  };
  const leaving = useRef(stop); leaving.current = stop;
  useEffect(() => {
    const hide = () => { if (document.visibilityState === "hidden") void leaving.current() };
    document.addEventListener("visibilitychange", hide);
    return () => { document.removeEventListener("visibilitychange", hide); void leaving.current() };
  }, []);
  const some = text.some(t => t.trim());
  return (
    <form className="dig-ask" onSubmit={async ev => { ev.preventDefault(); await stop(); await saving.current; onPlan() }}>
      <p className="dig-muted">Skip any you like. A few words is enough.</p>
      <ol>{e.questions.map((q, i) => (
        <li key={q}>
          <label htmlFor={"dig-a" + i}>{q}</label>
          <textarea id={"dig-a" + i} rows={3} maxLength={ANSWER_MAX} value={text[i] || ""} readOnly={mic === i} onChange={ev => change(i, ev.target.value)} />
          {speechAvailable() && phoneWordsOn() && <button type="button" className={"dig-mic" + (mic === i ? " on" : "")} aria-pressed={mic === i} aria-label={(mic === i ? "Stop: " : "Say your answer: ") + q} onClick={() => speak(i)}>{mic === i ? "Listening… tap to stop" : "Say it"}</button>}
        </li>))}</ol>
      {micErr && <p className="dig-err" role="alert">{micErr}</p>}
      {problem}
      {blocked ? <p className="dig-blocked">{blocked} Your answers are kept.</p> : <button className="dig-go" disabled={!some}>Make my plan</button>}
      <div className="dig-links">
        {onCancel && <button type="button" className="linkish" onClick={onCancel}>Back to the plan</button>}
        {!blocked && <button type="button" className="linkish" onClick={onAsk}>Ask me something else</button>}
      </div>
    </form>);
}
