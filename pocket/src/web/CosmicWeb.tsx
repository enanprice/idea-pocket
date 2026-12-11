// The Cosmic Web screen: the 3D web plus everything on top of it: search, the three views (everything, one topic,
// only links across topics), the zoom buttons and key, and the card for whatever you tap.
// Cards show facts from your own notes (when you said it, how often, what you added, what it's linked to and why).
// "Dig deeper" opens real research on the web, not a chat.
import { useEffect, useMemo, useRef, useState } from "react";
import { CosmicScene } from "./scene";
import { FLOAT, rootOf, type Constellation, type Idea, type Link, type Selection, type View, type WebData } from "./types";
import DigDeeper from "../DigDeeper";
import type { Report } from "../research";
import "./web.css";

export type DigTarget = { title: string; sub?: string; runKey: string; load: () => Promise<{ at: number; report: Report } | undefined>; run: () => Promise<Report>; blocked?: string };
type Props = {
  data: WebData;
  dig?: (ideaIds: string[]) => DigTarget;  // research one idea, or two linked ones together
  onOpen?: (ideaId: string) => void;       // "Open in Library" (the app only)
  notifyAfterMs?: number;
};

const VERDICT = { do: "Started", park: "Later", kill: "Dropped" } as const;
const FLOAT_COLOR = "#9fb0a8";
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const day = (t?: number) => (t ? new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", ...(new Date(t).getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) }) : "");
const len = (ms?: number) => (ms ? `${Math.floor(ms / 60000)}:${String(Math.round(ms / 1000) % 60).padStart(2, "0")}` : "written");

export default function CosmicWeb({ data, dig, onOpen, notifyAfterMs = 8000 }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLElement>(null);
  const scene = useRef<CosmicScene | null>(null);
  const [sel, setSel] = useState<Selection | null>(null);
  const [view, setView] = useState<View>({ mode: "all" });
  const [digging, setDigging] = useState<DigTarget | null>(null);
  const [notice, setNotice] = useState<Constellation | null>(null);
  const [hint, setHint] = useState(true);
  const [legend, setLegend] = useState(false);
  const [q, setQ] = useState("");
  const [searching, setSearching] = useState(false);

  const idea = useMemo(() => new Map(data.ideas.map(i => [i.id, i])), [data]);
  const topic = useMemo(() => new Map(data.topics.map(t => [t.id, t])), [data]);
  const mains = useMemo(() => data.topics.filter(t => !t.parentId), [data]);
  const subsOf = (id: string) => data.topics.filter(t => t.parentId === id);
  const family = (id: string) => new Set([id, ...subsOf(id).map(t => t.id)]);
  const empty = data.ideas.length === 0;
  const crossCount = data.links.filter(l => l.cross).length;

  useEffect(() => {
    if (!host.current) return;
    const s = new CosmicScene(host.current, data);
    s.onPick = x => setSel(x);
    s.onMove = () => setHint(false);
    scene.current = s; setSel(null); setNotice(null); setView({ mode: "all" });
    if (top.current) s.setTop(top.current.offsetHeight);
    return () => { s.dispose(); scene.current = null };
  }, [data]);
  useEffect(() => {
    const el = top.current; if (!el) return;
    const ro = new ResizeObserver(() => scene.current?.setTop(el.offsetHeight)); ro.observe(el);
    return () => ro.disconnect();
  }, [data, empty]);

  // In the app this also arrives as a notification when a new cluster forms.
  useEffect(() => {
    if (!data.constellations.length) return;
    const t = setTimeout(() => setNotice(data.constellations[0]), notifyAfterMs);
    return () => clearTimeout(t);
  }, [data, notifyAfterMs]);
  useEffect(() => { const t = setTimeout(() => setHint(false), 9000); return () => clearTimeout(t) }, []);

  const sheetRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = sheetRef.current, s = scene.current; if (!s) return;
    if (!el) { s.setInset(0); return }
    const ro = new ResizeObserver(() => s.setInset(innerWidth >= 720 ? 0 : el.offsetHeight)); ro.observe(el);
    return () => ro.disconnect();
  }, [sel]);

  const go = (s: Selection | null) => { setSel(s); setHint(false); setNotice(null); scene.current?.select(s) };
  const pickView = (v: View) => { setView(v); setSel(null); setHint(false); scene.current?.setView(v) };
  const topicName = (id: string) => (id === FLOAT || id.startsWith(FLOAT) ? "Floating" : topic.get(id)?.name || "");
  const pathOf = (i: Idea) => { if (i.topicId === FLOAT) return "Floating, no topic"; const t = topic.get(i.topicId); const p = t?.parentId ? topic.get(t.parentId) : null; return p ? `${p.name} › ${t!.name}` : t?.name || "" };
  const colorOf = (i?: Idea) => (i ? (i.topicId === FLOAT ? FLOAT_COLOR : topic.get(i.topicId)?.color) : undefined) || "#fff";
  const linksOf = (id: string) => data.links.filter(l => l.a === id || l.b === id);
  const other = (l: Link, id: string) => idea.get(l.a === id ? l.b : l.a)!;
  const root = (i: Idea) => (i.topicId === FLOAT ? FLOAT : rootOf(data.topics, i.topicId));

  // ---- search: every word must appear in the idea's title, what you said, what you added, or its topic ----
  const results = useMemo(() => {
    const f = fold(q.trim()); if (!f) return [];
    const words = f.split(/\s+/);
    return data.ideas.map(i => {
      const title = fold(i.title), body = fold([i.idea, ...(i.addOns || []).map(a => a.text), pathOf(i)].join(" "));
      if (!words.every(w => title.includes(w) || body.includes(w))) return null;
      return { i, score: words.filter(w => title.includes(w)).length * 10 + (i.createdAt || 0) / 1e13 };
    }).filter((x): x is { i: Idea; score: number } => !!x).sort((a, b) => b.score - a.score).slice(0, 8).map(x => x.i);
  }, [q, data]); // eslint-disable-line react-hooks/exhaustive-deps
  const jump = (i: Idea) => {
    setQ(""); setSearching(false); (document.activeElement as HTMLElement)?.blur?.();
    if (view.mode !== "all" && !(view.mode === "topic" && family(view.id).has(i.topicId))) pickView({ mode: "all" });
    setTimeout(() => go({ kind: "idea", id: i.id }), 30);
  };

  const Pill = ({ i, onClick, note }: { i: Idea; onClick: () => void; note?: string }) => (
    <button className="cw-pill" onClick={onClick} style={{ ["--c" as string]: colorOf(i) }}>
      <span className="cw-dot" />
      <span className="cw-pill-text"><b>{i.title}</b><small>{note ?? pathOf(i)}</small></span>
    </button>
  );
  const DigButton = ({ ids, label }: { ids: string[]; label: string }) => dig ? (
    <button className="cw-dig" onClick={() => setDigging(dig(ids))}>
      <span className="cw-dig-icon" aria-hidden="true" />
      <span><b>{label}</b><small>Research on the web: who does this already, real numbers, where it could go</small></span>
    </button>
  ) : null;

  let sheet: React.ReactNode = null;
  if (sel?.kind === "topic" && topic.get(sel.id)) {
    const t = topic.get(sel.id)!, fam = family(t.id), mine = data.ideas.filter(i => fam.has(i.topicId)).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const parent = t.parentId ? topic.get(t.parentId) : undefined, subs = subsOf(t.id);
    const inside = data.links.filter(l => fam.has(idea.get(l.a)!.topicId) && fam.has(idea.get(l.b)!.topicId)).length;
    const out = data.links.filter(l => fam.has(idea.get(l.a)!.topicId) !== fam.has(idea.get(l.b)!.topicId));
    const reach = [...new Set(out.map(l => { const o = fam.has(idea.get(l.a)!.topicId) ? idea.get(l.b)! : idea.get(l.a)!; return topicName(root(o)) }))];
    const counts = { do: 0, park: 0, none: 0 }; for (const i of mine) counts[i.verdict === "do" ? "do" : i.verdict === "park" ? "park" : "none"]++;
    const repeats = mine.filter(i => (i.said || 1) > 1).length, deg = (i: Idea) => linksOf(i.id).length;
    const hub = mine.slice().sort((a, b) => deg(b) - deg(a))[0];
    sheet = (<>
      <p className="cw-kicker" style={{ color: t.color }}>{parent && <><button className="cw-linkish" onClick={() => go({ kind: "topic", id: parent.id })}>{parent.name}</button> › </>}{parent ? "Subtopic" : "Topic"}</p>
      <h2>{t.name}</h2>
      <div className="cw-stats">
        <span><b>{mine.length}</b>idea{mine.length === 1 ? "" : "s"}</span>
        {!parent && <span><b>{subs.length}</b>subtopic{subs.length === 1 ? "" : "s"}</span>}
        <span><b>{inside}</b>link{inside === 1 ? "" : "s"} inside</span>
        <span><b>{out.length}</b>to other topics</span>
      </div>
      {mine.length > 0 && <div className="cw-verdicts" aria-label="Where these ideas stand">
        <div className="cw-vbar">{(["do", "park", "none"] as const).map(k => counts[k] ? <i key={k} className={k} style={{ flex: counts[k] }} /> : null)}</div>
        <p><b className="do">{counts.do} started</b> · <b className="park">{counts.park} later</b> · {counts.none} waiting for a second look{repeats ? ` · ${repeats} said more than once` : ""}</p>
      </div>}
      {reach.length > 0 && <p className="cw-muted">Links out to {reach.join(", ")}.</p>}
      {hub && deg(hub) > 1 && <p className="cw-muted">Most linked: <button className="cw-inline" onClick={() => go({ kind: "idea", id: hub.id })}>{hub.title}</button> ({deg(hub)} links)</p>}
      {subs.length > 0 && <div className="cw-subchips">{subs.map(s => <button key={s.id} className="cw-subchip" style={{ ["--c" as string]: s.color }} onClick={() => go({ kind: "topic", id: s.id })}><span className="cw-dot" />{s.name}</button>)}</div>}
      <p className="cw-sub">Newest first</p>
      <div className="cw-list">{mine.slice(0, 12).map(i => <Pill key={i.id} i={i} note={[day(i.createdAt), i.verdict ? VERDICT[i.verdict] : "", i.topicId !== t.id ? topicName(i.topicId) : ""].filter(Boolean).join(" · ")} onClick={() => go({ kind: "idea", id: i.id })} />)}</div>
      {mine.length > 12 && <p className="cw-muted">and {mine.length - 12} more</p>}
      {view.mode !== "topic" && <button className="cw-secondary" onClick={() => pickView({ mode: "topic", id: parent ? parent.id : t.id })}>Show only {parent ? parent.name : t.name}</button>}
    </>);
  } else if (sel?.kind === "idea" && idea.get(sel.id)) {
    const i = idea.get(sel.id)!, ls = linksOf(i.id).sort((a, b) => (b.sim || 0) - (a.sim || 0)), t = topic.get(i.topicId), parent = t?.parentId ? topic.get(t.parentId) : undefined;
    sheet = (<>
      <p className="cw-kicker" style={{ color: colorOf(i) }}>
        {i.topicId === FLOAT ? "Floating · no topic" : <>{parent && <><button className="cw-linkish" onClick={() => go({ kind: "topic", id: parent.id })}>{parent.name}</button> › </>}<button className="cw-linkish" onClick={() => go({ kind: "topic", id: i.topicId })}>{t?.name}</button></>}
      </p>
      <h2>{i.title}</h2>
      <p className="cw-facts">
        {i.createdAt && <span>{day(i.createdAt)}</span>}
        <span>{len(i.lengthMs)}</span>
        {(i.said || 1) > 1 && <span className="amber">said {i.said} times</span>}
        {i.verdict && <span className={"v " + i.verdict}>{VERDICT[i.verdict]}</span>}
      </p>
      {i.idea && <blockquote className="cw-said">{i.idea}</blockquote>}
      {i.why && <p className="cw-muted">{i.why}</p>}
      {i.step && <p className="cw-step"><b>First step</b>{i.step}</p>}
      {(i.addOns?.length || 0) > 0 && <>
        <p className="cw-sub">Added later · {i.addOns!.length}</p>
        <ol className="cw-addons">{i.addOns!.map((a, k) => <li key={k}><span aria-hidden="true">{a.kind === "text" ? "✎" : "◉"}</span><p>{a.text || "Voice note, not written out yet"}<small>{a.kind === "text" ? "Written" : "Said"} {day(a.at)}</small></p></li>)}</ol>
      </>}
      <p className="cw-sub">{ls.length ? `Linked to ${ls.length}` : "Not linked to anything yet"}</p>
      <div className="cw-list">{ls.map(l => { const o = other(l, i.id); return (
        <button key={l.id} className="cw-pill" style={{ ["--c" as string]: l.cross ? "#f3f0ff" : colorOf(i) }} onClick={() => go({ kind: "link", id: l.id })}>
          <span className="cw-line" />
          <span className="cw-pill-text"><b>{o.title}</b><small>{l.shared?.length ? `both mention ${l.shared.join(", ")}` : "alike in meaning"}{l.cross ? ` · in ${topicName(root(o))}` : ""}</small></span>
          {l.sim ? <span className="cw-pct">{Math.round(l.sim * 100)}%</span> : null}
        </button>) })}</div>
      <DigButton ids={[i.id]} label="Dig deeper into this idea" />
      {onOpen && <button className="cw-secondary" onClick={() => onOpen(i.id)}>Open in Library to add to it</button>}
    </>);
  } else if (sel?.kind === "link" && data.links.some(x => x.id === sel.id)) {
    const l = data.links.find(x => x.id === sel.id)!, a = idea.get(l.a)!, b = idea.get(l.b)!;
    sheet = (<>
      <p className="cw-kicker">{l.cross ? <>Across topics · {topicName(root(a))} ↔ {topicName(root(b))}</> : <>Inside {topicName(root(a))}</>}</p>
      <div className="cw-pair"><Pill i={a} onClick={() => go({ kind: "idea", id: a.id })} /><span className="cw-joint" aria-hidden="true" /><Pill i={b} onClick={() => go({ kind: "idea", id: b.id })} /></div>
      <p className="cw-sub">Why they're linked</p>
      <p>{l.reason}</p>
      {l.sim ? <div className="cw-meter"><div><i style={{ width: `${Math.round(l.sim * 100)}%` }} /></div><p><b>{Math.round(l.sim * 100)}% alike</b> in meaning. Twiceover compares what you actually said, not just matching words.</p></div> : null}
      {l.shared && l.shared.length > 0 && <div className="cw-words">{l.shared.map(w => <span key={w}>{w}</span>)}</div>}
      <DigButton ids={[a.id, b.id]} label="Dig deeper into both together" />
    </>);
  } else if (sel?.kind === "constellation" && data.constellations.some(x => x.id === sel.id)) {
    const c = data.constellations.find(x => x.id === sel.id)!;
    sheet = (<>
      <p className="cw-kicker cw-spark">Cluster · {c.ideaIds.length} ideas</p>
      <h2>{c.title}</h2>
      <p>{c.text}</p>
      <div className="cw-list">{c.ideaIds.map(id => idea.get(id) && <Pill key={id} i={idea.get(id)!} onClick={() => go({ kind: "idea", id })} />)}</div>
      <p className="cw-muted">Several small ideas that keep landing together can be one bigger idea. Tap one to dig into it.</p>
    </>);
  }

  const topicView = () => {
    const from = sel?.kind === "topic" ? sel.id : sel?.kind === "idea" && idea.get(sel.id)?.topicId !== FLOAT ? idea.get(sel.id)?.topicId : undefined;
    return from ? rootOf(data.topics, from) : mains[0]?.id;
  };

  return (
    <div className="cw">
      <div className="cw-host" ref={host} />

      {!empty && <header className="cw-top" ref={top}>
        <div className="cw-search" role="search">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M16 16l4.5 4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
          <input type="search" placeholder={`Find an idea (${data.ideas.length})`} value={q} onChange={e => setQ(e.target.value)} onFocus={() => setSearching(true)} onBlur={() => setTimeout(() => setSearching(false), 150)}
            onKeyDown={e => { if (e.key === "Enter" && results[0]) jump(results[0]) }} aria-label="Find an idea" enterKeyHint="search" />
          {q && <button className="cw-clear" aria-label="Clear" onClick={() => setQ("")}>×</button>}
        </div>
        {searching && q.trim() && <ul className="cw-results" role="listbox">
          {results.length ? results.map(i => (
            <li key={i.id}><button onMouseDown={e => e.preventDefault()} onClick={() => jump(i)} style={{ ["--c" as string]: colorOf(i) }}><span className="cw-dot" /><span><b>{i.title}</b><small>{pathOf(i)}{i.createdAt ? ` · ${day(i.createdAt)}` : ""}</small></span></button></li>
          )) : <li className="cw-noresult">No idea matches “{q.trim()}”</li>}
        </ul>}
        <div className="cw-views" role="tablist" aria-label="What to show">
          <button role="tab" aria-selected={view.mode === "all"} onClick={() => pickView({ mode: "all" })}>Everything</button>
          <button role="tab" aria-selected={view.mode === "topic"} disabled={!mains.length} onClick={() => { const id = view.mode === "topic" ? view.id : topicView(); if (id) pickView({ mode: "topic", id }) }}>One topic</button>
          <button role="tab" aria-selected={view.mode === "cross"} onClick={() => pickView({ mode: "cross" })}>Across topics</button>
        </div>
        {view.mode === "topic" && <div className="cw-chips" aria-label="Topics">
          {mains.map(t => (
            <button key={t.id} className="cw-chip" aria-pressed={view.id === t.id} style={{ ["--c" as string]: t.color }} onClick={() => pickView({ mode: "topic", id: t.id })}>
              <span className="cw-dot" />{t.name}<small>{data.ideas.filter(i => family(t.id).has(i.topicId)).length}</small>
            </button>))}
        </div>}
        {view.mode === "cross" && <p className="cw-viewnote">{crossCount ? `${crossCount} link${crossCount === 1 ? "" : "s"} between different topics: where your interests meet.` : "No links between different topics yet."}</p>}
      </header>}

      {!empty && <div className="cw-tools">
        <button aria-label="Zoom in" onClick={() => scene.current?.zoom(0.6)}>+</button>
        <button aria-label="Zoom out" onClick={() => scene.current?.zoom(1.6)}>−</button>
        <button aria-label="See the whole view" onClick={() => { setSel(null); scene.current?.overview() }}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="3" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4" /></svg>
        </button>
        <button aria-label="What things mean" aria-pressed={legend} onClick={() => setLegend(v => !v)}>?</button>
      </div>}

      {legend && <div className="cw-legend" onClick={() => setLegend(false)}>
        <p><span className="big" /> A topic</p>
        <p><span className="mid" /> A subtopic, circling its topic</p>
        <p><span className="small" /> An idea. Bigger means more links</p>
        <p><span className="moons"><i /><i /></span> Moons: things you added later</p>
        <p><span className="halo" /> Amber ring: you've said it more than once</p>
        <p><span className="float" /> Grey, at the edge: no topic, floating</p>
        <p><span className="ln col" /> Alike in meaning, same topic</p>
        <p><span className="ln white" /> Alike in meaning, across topics</p>
      </div>}

      {notice && !sel && <button className="cw-notice" onClick={() => go({ kind: "constellation", id: notice.id })}>
        <b>Cluster spotted</b>
        <span>{notice.ideaIds.length} of your ideas keep landing close together. Tap to see which.</span>
      </button>}

      {hint && !empty && !sel && <p className="cw-hint">Drag to spin · pinch to zoom · tap anything</p>}

      {empty && <div className="cw-empty">
        <h2>Your web is empty</h2>
        <p>Every idea you record becomes a planet here, circling its topic. When two ideas mean similar things, a line joins them.</p>
      </div>}

      {sheet && <section className="cw-sheet" ref={sheetRef} aria-live="polite">
        <button className="cw-close" aria-label="Close" onClick={() => go(null)}>×</button>
        {sheet}
      </section>}

      {digging && <DigDeeper {...digging} onClose={() => setDigging(null)} />}
    </div>
  );
}
