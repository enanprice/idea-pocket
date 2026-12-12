// The "Dig deeper" page: what the AI found on the web about an idea, laid out as a short report with real charts.
// Used from the Library (one idea) and from the web (an idea, or the link between two).
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ChartView } from "./Charts";
import { COST_NOTE, type Report } from "./research";
import "./dig.css";

type Saved = { at: number; report: Report };
type Props = {
  title: string;                       // the idea, or "A ↔ B" for a link
  sub?: string;                        // e.g. the topic
  load: () => Promise<Saved | undefined>;
  run: () => Promise<Report>;
  blocked?: string;                    // why it can't run right now (not signed in, no signal, not written out…)
  runKey: string;                      // the same idea/link → the same run, even if you leave and come back
  onUseStep?: (step: string) => void;  // "Use as my first step"
  onClose: () => void;
};

// Runs carry on if you leave the page; coming back shows the same run.
const running = new Map<string, Promise<Report>>();

const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, "") } catch { return u } };
const when = (t: number) => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

export default function DigDeeper({ title, sub, load, run, blocked, runKey, onUseStep, onClose }: Props) {
  const [saved, setSaved] = useState<Saved | null | undefined>(undefined);
  const [busy, setBusy] = useState(running.has(runKey));
  const [err, setErr] = useState("");
  const [used, setUsed] = useState<number | null>(null);

  useEffect(() => { load().then(s => setSaved(s ?? null)).catch(() => setSaved(null)) }, [runKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const p = running.get(runKey); if (p) follow(p) }, [runKey]); // eslint-disable-line react-hooks/exhaustive-deps

  function follow(p: Promise<Report>) {
    setBusy(true); setErr("");
    p.then(report => setSaved({ at: Date.now(), report }))
      .catch(e => setErr((e as Error)?.message || String(e)))
      .finally(() => { running.delete(runKey); setBusy(false) });
  }
  const start = () => { const p = run(); running.set(runKey, p); follow(p) };

  const r = saved?.report;
  const src = (n: number) => (r && n > 0 ? r.sources[n - 1] : undefined);
  const Ref = ({ n }: { n: number }) => { const s = src(n); return s ? <a className="ref" href={s.url} target="_blank" rel="noopener noreferrer" title={s.title}>{n}</a> : null };

  // Drawn straight onto the page, not inside whatever opened it: a sliding sheet would otherwise trap it (and cut it short).
  return createPortal(
    <div className="dig" role="dialog" aria-modal="true" aria-label={"Dig deeper: " + title}>
      <header className="dig-top">
        <button className="dig-back" onClick={onClose}>‹ Back</button>
        <span className="dig-kicker">Dig deeper</span>
      </header>
      <div className="dig-in">
        <h1 className="dig-title">{title}</h1>
        {sub && <p className="dig-sub">{sub}</p>}

        {saved === undefined ? null : busy ? (
          <div className="dig-busy" aria-live="polite">
            <span className="dig-orbit" aria-hidden="true"><i /><i /><i /></span>
            <p><b>Searching the web and reading sources…</b></p>
            <p className="dig-muted">This usually takes one to two minutes. You can leave this page; it keeps going and the report will be here when you come back.</p>
          </div>
        ) : !r ? (
          <div className="dig-intro">
            <p>Twiceover's AI looks this idea up on the web and reads what it finds. It comes back with:</p>
            <ul>
              <li><b>Who already does something like it</b>, and what they charge</li>
              <li><b>Real numbers</b> that show how big it could be, drawn as charts</li>
              <li><b>Where it could go</b>, each with a first step you can take this week</li>
              <li><b>What would have to be true</b> for it to work, and how to check cheaply</li>
            </ul>
            <p className="dig-muted">Every fact links to where it came from. If it can't find a number, it says so rather than guessing.</p>
            {err && <p className="dig-err">{err}</p>}
            {blocked ? <p className="dig-blocked">{blocked}</p> : <button className="dig-go" onClick={start}>Dig deeper</button>}
            <p className="dig-cost">{COST_NOTE}</p>
          </div>
        ) : (
          <article className="dig-report">
            {r.demo && <p className="dig-demo">Example layout with made-up numbers. In the app, this is filled from real sources.</p>}
            <p className="dig-summary">{r.summary}</p>

            {r.found.length > 0 && <section>
              <h2>Already out there</h2>
              <ul className="dig-found">{r.found.map((f, i) => <li key={i}>{f.point} <Ref n={f.source} /></li>)}</ul>
            </section>}

            {r.similar.length > 0 && <section>
              <h2>Closest to yours</h2>
              <div className="dig-similar">{r.similar.map((s, i) => <div key={i} className="dig-card"><b>{s.name} <Ref n={s.source} /></b><p>{s.what}</p></div>)}</div>
            </section>}

            {r.numbers.length > 0 && <section>
              <h2>The numbers</h2>
              {r.numbers.map((c, i) => <ChartView key={i} c={c} source={src(c.source)} />)}
            </section>}

            {r.directions.length > 0 && <section>
              <h2>Where it could go</h2>
              <ol className="dig-dirs">{r.directions.map((d, i) => (
                <li key={i}>
                  <b>{d.title}</b>
                  <p>{d.why}</p>
                  {d.first_step && <p className="dig-step"><span>This week:</span> {d.first_step}</p>}
                  {onUseStep && d.first_step && <button className="dig-use" onClick={() => { onUseStep(d.first_step); setUsed(i) }} disabled={used === i}>{used === i ? "Saved as your first step ✓" : "Make this my first step"}</button>}
                </li>))}</ol>
            </section>}

            {r.risks.length > 0 && <section>
              <h2>What would have to be true</h2>
              <ul className="dig-risks">{r.risks.map((k, i) => <li key={i}><p>{k.risk}</p>{k.check && <p className="dig-check"><span>Check it:</span> {k.check}</p>}</li>)}</ul>
            </section>}

            {r.questions.length > 0 && <section>
              <h2>Only you can answer</h2>
              <ul className="dig-qs">{r.questions.map((q, i) => <li key={i}>{q}</li>)}</ul>
            </section>}

            {r.sources.length > 0 && <section>
              <h2>Sources</h2>
              <ol className="dig-sources">{r.sources.map((s, i) => <li key={i}><a href={s.url} target="_blank" rel="noopener noreferrer">{s.title || host(s.url)}</a> <span>{host(s.url)}</span></li>)}</ol>
            </section>}

            <footer className="dig-foot">
              <span>{r.demo ? "Demo report" : `Researched ${when(saved!.at)}`}</span>
              {!blocked && !r.demo && <button className="linkish" onClick={start}>Dig again</button>}
            </footer>
            {err && <p className="dig-err">{err}</p>}
          </article>
        )}
      </div>
    </div>,
    document.body
  );
}
