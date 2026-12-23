// The Cosmic Web screen: the 3D web plus everything on top of it: search, the three views (everything, one topic,
// only links across topics), the zoom buttons and key, and the card for whatever you tap.
// Cards show facts from your own notes (when you said it, how often, what you added, what it's linked to and why).
// "Dig deeper" opens real research on the web, not a chat.
import type { Importance } from "../db";
import MoonSize from "../MoonSize";
import { useEffect, useMemo, useRef, useState } from "react";
import { CosmicScene } from "./scene";
import { FLOAT, rootOf, type Constellation, type Idea, type Link, type Selection, type View, type WebData } from "./types";
import DigDeeper from "../DigDeeper";
import { Layer } from "../useSheet";
import type { Report } from "../research";
import "./web.css";

export type DigTarget = { ideaId?: string; title: string; sub?: string; runKey: string; load: () => Promise<{ at: number; report: Report } | undefined>; run: () => Promise<Report>; blocked?: string };
type Props = {
  sizes?: Map<string, Importance>; onSize?: (ideaId: string, v: Importance) => void; // how important each idea is (the app only)
  landing?: string | null; onLanded?: () => void; // a new idea to fly into its place
  data: WebData;
  dig?: (ideaIds: string[]) => DigTarget;  // research one idea, or two linked ones together
  active?: boolean; // false while its tab is hidden in the app
  onOpen?: (ideaId: string) => void;       // "Open in Library" (the app only)
  notifyAfterMs?: number;
};

const VERDICT = { do: "Started", park: "Later", kill: "Dropped" } as const;
const FLOAT_COLOR = "#9a9482";
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const day = (t?: number) => (t ? new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", ...(new Date(t).getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) }) : "");
const len = (ms?: number) => (ms ? `${Math.floor(ms / 60000)}:${String(Math.round(ms / 1000) % 60).padStart(2, "0")}` : "written");

export default function CosmicWeb({ data, dig, onOpen, notifyAfterMs = 8000, active = true, landing, onLanded, sizes, onSize }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLElement>(null);
  const scene = useRef<CosmicScene | null>(null);
  const cam = useRef<ReturnType<CosmicScene["where"]>>(undefined);
  const [sel, setSel] = useState<Selection | null>(null);
  const [view, setView] = useState<View>({ mode: "all" });
  const [digging, setDigging] = useState<DigTarget | null>(null);
  const [notice, setNotice] = useState<Constellation | null>(null);
  const [legend, setLegend] = useState(false);
  const [broken, setBroken] = useState("");
  const [tries, setTries] = useState(0);
  const [away, setAway] = useState(false); // zoomed or turned away from the whole view: offer the way back
  const [landed, setLanded] = useState<Idea | null>(null); // the caption while it arrives, and a few seconds after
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
    let s: CosmicScene;
    try { s = new CosmicScene(host.current, data, cam.current) } catch { host.current.replaceChildren(); setBroken("This phone can't draw the 3D view. Your ideas are all in the Library."); return }
    setBroken("");
    s.onLost = () => setBroken("The picture stopped. Your ideas are fine.");
    s.onMove = () => setAway(true);
    s.onPick = x => { if (x) setAway(true); setSel(x) };
    scene.current = s; setSel(null); setNotice(null);
    // A new idea redraws the web: stay in the view you had, looking from where you were.
    if (view.mode === "topic" && !data.topics.some(t => t.id === view.id)) setView({ mode: "all" }); else if (view.mode !== "all") s.setView(view, false);
    if (top.current) s.setTop(top.current.offsetHeight);
    return () => { cam.current = s.where(); s.dispose(); scene.current = null };
  }, [data, tries]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const s = scene.current, i = landing ? idea.get(landing) : undefined; if (!active || !i || !onLanded) return;
    if (!s) { onLanded(); return }
    if (view.mode !== "all") { setView({ mode: "all" }); s.setView({ mode: "all" }) }
    setSel(null); setNotice(null); setAway(true); setLanded(i); s.land(i.id, onLanded);
    const t = setTimeout(onLanded, 15000); return () => clearTimeout(t); // never wait on it for ever
  }, [landing, data, tries, active]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!landed || landing) return; const t = setTimeout(() => setLanded(null), 7000); return () => clearTimeout(t) }, [landed, landing]);
  useEffect(() => { if (sizes) scene.current?.sizes(sizes) }, [sizes, data, tries]);
  useEffect(() => { if (scene.current) scene.current.paused = !active }, [active, data]); // hidden tab: stop drawing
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

  const sheetRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = sheetRef.current, s = scene.current; if (!s) return;
    if (!el) { s.setInset(0); return }
    const ro = new ResizeObserver(() => s.setInset(innerWidth >= 720 ? 0 : el.offsetHeight)); ro.observe(el);
    return () => ro.disconnect();
  }, [sel]);

  const go = (s: Selection | null) => { setLanded(null); if (s) setAway(true); setSel(s); setNotice(null); scene.current?.select(s) };
  const pickView = (v: View) => { setLanded(null); setAway(false); setView(v); setSel(null); scene.current?.setView(v) };
  const whole = () => { setLanded(null); setSel(null); setAway(false); scene.current?.overview() };
  const topicName = (id: string) => (id === FLOAT || id.startsWith(FLOAT) ? "No topic" : topic.get(id)?.name || "");
  const pathOf = (i: Idea) => { if (i.topicId === FLOAT) return "No topic"; const t = topic.get(i.topicId); const p = t?.parentId ? topic.get(t.parentId) : null; return p ? `${p.name} › ${t!.name}` : t?.name || "" };
  const colorOf = (i?: Idea) => (i ? (i.topicId === FLOAT ? FLOAT_COLOR : topic.get(i.topicId)?.color) : undefined) || "#fff";
  const linksOf = (id: string) => data.links.filter(l => l.a === id || l.b === id);
  const other = (l: Link, id: string) => idea.get(l.a === id ? l.b : l.a)!;
  const root = (i: Idea) => (i.topicId === FLOAT ? FLOAT : rootOf(data.topics, i.topicId));

  // ---- search: every word must appear in the idea's title, what you said, what you added, or its topic ----
  const results = useMemo(() => {
    const f = fold(q.trim()); if (!f) return [];
    const words = f.split(/\s+/);
    return data.ideas.map(i => {
      const title = fold(i.title), body = fold([i.idea, ...(i.addOns || []).map(a => a.text)].join(" ")), path = fold(pathOf(i));
      if (!words.every(w => title.includes(w) || body.includes(w) || path.includes(w))) return null;
      // only its topic matches: those come last
      return { i, score: words.reduce((n, w) => n + (title.includes(w) ? 10 : body.includes(w) ? 5 : 0), 0) + (i.createdAt || 0) / 1e13 };
    }).filter((x): x is { i: Idea; score: number } => !!x).sort((a, b) => b.score - a.score).slice(0, 8).map(x => x.i);
  }, [q, data]); // eslint-disable-line react-hooks/exhaustive-deps
  const jump = (i: Idea) => {
    setQ(""); setSearching(false); (document.activeElement as HTMLElement)?.blur?.();
    if (view.mode !== "all" && !(view.mode === "topic" && family(view.id).has(i.topicId))) pickView({ mode: "all" });
    setTimeout(() => go({ kind: "idea", id: i.id }), 30);
  };

  const Pill = ({ i, onClick, note }: { i: Idea; onClick: () => void; note?: string }) => (
    <button className="cw-row" onClick={onClick} style={{ ["--c" as string]: colorOf(i) }}>
      <span className="cw-dot" />
      <span className="cw-row-text"><b>{i.title}</b><small>{note ?? pathOf(i)}</small></span>
    </button>
  );
  const DigButton = ({ ids, label }: { ids: string[]; label: string }) => dig ? (
    <button className="cw-dig" onClick={() => setDigging(dig(ids))}>{label}</button>
  ) : null;

  let sheet: React.ReactNode = null;
  if (sel?.kind === "topic" && topic.get(sel.id)) {
    const t = topic.get(sel.id)!, fam = family(t.id), mine = data.ideas.filter(i => fam.has(i.topicId)).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const parent = t.parentId ? topic.get(t.parentId) : undefined, subs = subsOf(t.id);
    const inside = data.links.filter(l => fam.has(idea.get(l.a)!.topicId) && fam.has(idea.get(l.b)!.topicId)).length;
    const out = data.links.filter(l => fam.has(idea.get(l.a)!.topicId) !== fam.has(idea.get(l.b)!.topicId));
    const reach = [...new Set(out.map(l => { const o = fam.has(idea.get(l.a)!.topicId) ? idea.get(l.b)! : idea.get(l.a)!; return topicName(root(o)) }))];
    const counts = { do: 0, park: 0, none: 0 }; for (const i of mine) counts[i.verdict === "do" ? "do" : i.verdict === "park" ? "park" : "none"]++;
    const times = mine.reduce((n, i) => n + (i.said || 1), 0); // the Library counts each time you said it; this shows one moon per idea
    const repeats = mine.filter(i => (i.said || 1) > 1).length, deg = (i: Idea) => linksOf(i.id).length;
    const hub = mine.slice().sort((a, b) => deg(b) - deg(a))[0];
    sheet = (<>
      <p className="cw-kicker" style={{ color: t.color }}>{parent && <><button className="cw-linkish" onClick={() => go({ kind: "topic", id: parent.id })}>{parent.name}</button> › </>}{parent ? "Subtopic" : "Topic"}</p>
      <h2>{t.name}</h2>
      <p className="cw-facts">{[`${mine.length} idea${mine.length === 1 ? "" : "s"}${times > mine.length ? `, said ${times} times` : ""}`, !parent && subs.length ? `${subs.length} subtopic${subs.length === 1 ? "" : "s"}` : "", `${inside} link${inside === 1 ? "" : "s"} inside`, out.length ? `${out.length} to ${reach.join(", ")}` : ""].filter(Boolean).join(" · ")}</p>
      {mine.length > 0 && <div className="cw-verdicts" aria-label="Where these ideas stand">
        <div className="cw-vbar">{(["do", "park", "none"] as const).map(k => counts[k] ? <i key={k} className={k} style={{ flex: counts[k] }} /> : null)}</div>
        <p><span className="do">{counts.do} started</span> · <span className="park">{counts.park} later</span> · {counts.none} to look at{repeats ? ` · ${repeats} said again` : ""}</p>
      </div>}
      {subs.length > 0 && <p className="cw-subs">{subs.map((s, k) => <span key={s.id}>{k > 0 && ", "}<button className="cw-inline" onClick={() => go({ kind: "topic", id: s.id })}>{s.name}</button></span>)}</p>}
      {hub && deg(hub) > 2 && <p className="cw-muted">Most linked: <button className="cw-inline" onClick={() => go({ kind: "idea", id: hub.id })}>{hub.title}</button></p>}
      <p className="cw-sub">Ideas</p>
      <div className="cw-list">{mine.slice(0, 12).map(i => <Pill key={i.id} i={i} note={[day(i.createdAt), i.verdict ? VERDICT[i.verdict] : "", i.topicId !== t.id ? topicName(i.topicId) : ""].filter(Boolean).join(" · ")} onClick={() => go({ kind: "idea", id: i.id })} />)}</div>
      {mine.length > 12 && <p className="cw-muted">and {mine.length - 12} more</p>}
      {view.mode !== "topic" && <button className="cw-text" onClick={() => pickView({ mode: "topic", id: parent ? parent.id : t.id })}>Show only {parent ? parent.name : t.name}</button>}
    </>);
  } else if (sel?.kind === "idea" && idea.get(sel.id)) {
    const i = idea.get(sel.id)!, ls = linksOf(i.id).sort((a, b) => (b.sim || 0) - (a.sim || 0)), t = topic.get(i.topicId), parent = t?.parentId ? topic.get(t.parentId) : undefined;
    sheet = (<>
      <p className="cw-kicker" style={{ color: colorOf(i) }}>
        {i.topicId === FLOAT ? "No topic" : <>{parent && <><button className="cw-linkish" onClick={() => go({ kind: "topic", id: parent.id })}>{parent.name}</button> › </>}<button className="cw-linkish" onClick={() => go({ kind: "topic", id: i.topicId })}>{t?.name}</button></>}
      </p>
      <h2>{i.title}</h2>
      <p className="cw-facts">
        {[day(i.createdAt), len(i.lengthMs)].filter(Boolean).join(" · ")}
        {(i.said || 1) > 1 && <> · <span className="amber">said {i.said} times</span></>}
        {i.verdict && <> · <span className={i.verdict}>{VERDICT[i.verdict]}</span></>}
      </p>
      {onSize && <MoonSize value={sizes?.get(i.id) ?? 0} onChange={v => onSize(i.id, v)} />}
      {i.idea && <blockquote className="cw-said">{i.idea}</blockquote>}
      {i.why && <p className="cw-muted">{i.why}</p>}
      {i.step && <p className="cw-step"><span>First step:</span> {i.step}</p>}
      {(i.addOns?.length || 0) > 0 && <>
        <p className="cw-sub">Added later</p>
        <ol className="cw-addons">{i.addOns!.map((a, k) => <li key={k}><p>{a.text || "Voice note, not written out yet"} <small>{a.kind === "text" ? "written" : "said"} {day(a.at)}</small></p></li>)}</ol>
      </>}
      {ls.length > 0 && <p className="cw-sub">Linked to</p>}
      <div className="cw-list">{ls.map(l => { const o = other(l, i.id); return (
        <button key={l.id} className="cw-row" style={{ ["--c" as string]: colorOf(o) }} onClick={() => go({ kind: "link", id: l.id })}>
          <span className={"cw-line" + (l.cross ? " cross" : "")} />
          <span className="cw-row-text"><b>{o.title}</b><small>{l.shared?.length ? `both mention ${l.shared.join(", ")}` : "alike in meaning"}{l.cross ? ` · ${topicName(root(o))}` : ""}</small></span>
          {l.sim ? <span className="cw-pct">{Math.round(l.sim * 100)}%</span> : null}
        </button>) })}</div>
      <div className="cw-acts">
        <DigButton ids={[i.id]} label="Dig deeper" />
        {onOpen && <button className="cw-text" onClick={() => onOpen(i.id)}>Open in Library</button>}
      </div>
    </>);
  } else if (sel?.kind === "link" && data.links.some(x => x.id === sel.id)) {
    const l = data.links.find(x => x.id === sel.id)!, a = idea.get(l.a)!, b = idea.get(l.b)!;
    sheet = (<>
      <p className="cw-kicker">{l.cross ? <>{topicName(root(a))} and {topicName(root(b))}</> : <>Inside {topicName(root(a))}</>}</p>
      <div className="cw-pair"><Pill i={a} onClick={() => go({ kind: "idea", id: a.id })} /><span className="cw-joint" aria-hidden="true" /><Pill i={b} onClick={() => go({ kind: "idea", id: b.id })} /></div>
      <p className="cw-reason">{l.reason}</p>
      <p className="cw-muted">{[l.sim ? `${Math.round(l.sim * 100)}% alike in meaning` : "", l.shared?.length ? `both mention ${l.shared.join(", ")}` : ""].filter(Boolean).join(" · ")}</p>
      <div className="cw-acts"><DigButton ids={[a.id, b.id]} label="Dig deeper into both" /></div>
    </>);
  } else if (sel?.kind === "constellation" && data.constellations.some(x => x.id === sel.id)) {
    const c = data.constellations.find(x => x.id === sel.id)!;
    sheet = (<>
      <p className="cw-kicker cw-spark">Cluster of {c.ideaIds.length}</p>
      <h2>{c.title}</h2>
      <p>{c.text}</p>
      <div className="cw-list">{c.ideaIds.map(id => idea.get(id) && <Pill key={id} i={idea.get(id)!} onClick={() => go({ kind: "idea", id })} />)}</div>
    </>);
  }

  const topicView = () => {
    const from = sel?.kind === "topic" ? sel.id : sel?.kind === "idea" && idea.get(sel.id)?.topicId !== FLOAT ? idea.get(sel.id)?.topicId : undefined;
    return from ? rootOf(data.topics, from) : mains[0]?.id;
  };

  return (
    <div className="cw">
      <div className="cw-host" ref={host} role="img" aria-label={`Your ideas as a galaxy: ${data.ideas.length} ideas in ${mains.length} topics. Use the search box to reach any of them.`} />

      {!empty && <header className="cw-top" ref={top} onFocus={() => setSearching(true)} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setTimeout(() => setSearching(false), 150) }}>
        <div className="cw-search" role="search">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6" fill="none" stroke="currentColor" strokeWidth="1.3" /><path d="M15.5 15.5l4.5 4.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></svg>
          <input type="search" placeholder="Find an idea" value={q} onChange={e => setQ(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter" && results[0]) jump(results[0]) }} aria-label="Find an idea" enterKeyHint="search" />
          {q && <button className="cw-clear" aria-label="Clear" onClick={() => setQ("")}>×</button>}
        </div>
        {searching && q.trim() && <ul className="cw-results">
          {results.length ? results.map(i => (
            <li key={i.id}><button onMouseDown={e => e.preventDefault()} onClick={() => jump(i)} style={{ ["--c" as string]: colorOf(i) }}><span className="cw-dot" /><span><b>{i.title}</b><small>{pathOf(i)}{i.createdAt ? ` · ${day(i.createdAt)}` : ""}</small></span></button></li>
          )) : <li className="cw-noresult">No idea matches “{q.trim()}”{data.hidden ? `. This shows your newest ${data.ideas.length}; the Library searches all of them` : ""}</li>}
        </ul>}
        {(mains.length > 1 || view.mode !== "all") && <div className="cw-views" role="tablist" aria-label="What to show">
          <button role="tab" aria-selected={view.mode === "all"} onClick={() => pickView({ mode: "all" })}>All</button>
          <button role="tab" aria-selected={view.mode === "topic"} disabled={!mains.length} onClick={() => { const id = view.mode === "topic" ? view.id : topicView(); if (id) pickView({ mode: "topic", id }) }}>One topic</button>
          {(crossCount > 0 || view.mode === "cross") && <button role="tab" aria-selected={view.mode === "cross"} onClick={() => pickView({ mode: "cross" })}>Links</button>}
        </div>}
        {view.mode === "topic" && <select className="cw-pick" aria-label="Topic to show" value={view.id} onChange={e => pickView({ mode: "topic", id: e.target.value })}>
          {mains.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>}
        {view.mode === "cross" && <p className="cw-viewnote">{crossCount ? `${crossCount} link${crossCount === 1 ? "" : "s"} between topics` : "No links between topics yet"}</p>}
      </header>}

      {!empty && <div className="cw-tools">
        <button aria-label="Zoom in" onClick={() => scene.current?.zoom(0.6)}>+</button>
        <button aria-label="Zoom out" onClick={() => scene.current?.zoom(1.6)}>−</button>
        <button aria-label="See the whole view" onClick={() => { whole() }}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"><circle cx="12" cy="12" r="7" /><path d="M12 2v5M12 17v5M2 12h5M17 12h5" /></svg>
        </button>
        <button aria-label="What things mean" aria-pressed={legend} onClick={() => setLegend(v => !v)}>?</button>
      </div>}

      {legend && <div className="cw-legend" onClick={() => setLegend(false)}>
        <p><span className="big" /> Big planet: a topic</p>
        <p><span className="mid" /> Smaller planet: a subtopic</p>
        <p><span className="small" /> Moon: an idea (you choose its size)</p>
        <p><span className="moons"><i /><i /></span> Specks: things added later</p>
        <p><span className="halo" /> Rings: said again, one each time</p>
        <p><span className="float" /> Near the middle: no topic</p>
        <p><span className="ln col" /> Alike, same topic</p>
        <p><span className="ln mix" /> Alike, across topics</p>
        <p className="cw-credit">Real photos: ESO/S. Brunier, ESO, ESO/Igor Chekalin, Solar System Scope. Full credits in Settings.</p>
      </div>}

      {away && !sel && !landed && !broken && <button className="cw-back" onClick={whole}>‹ {view.mode === "all" ? "Whole web" : "Whole view"}</button>}

      {broken && <div className="cw-empty"><p>{broken}</p><button className="cw-dig" onClick={() => setTries(n => n + 1)}>Try again</button></div>}

      {notice && !sel && !away && !broken && <button className="cw-notice" onClick={() => go({ kind: "constellation", id: notice.id })}>
        <b>A cluster has formed</b> <span>{notice.ideaIds.length} ideas</span>
      </button>}

      {landed && !sel && !broken && <button className="cw-notice" role="status" onClick={() => go({ kind: "idea", id: landed.id })}>
        <b>{landed.title}</b> <span>{landed.topicId === FLOAT ? "floats free" : `joins ${topicName(landed.topicId)}`}</span>
      </button>}

      {empty && <div className="cw-empty">
        <h2>Your web is empty</h2>
        <p>Each idea you record appears here as a moon of its topic.</p>
      </div>}

      {sheet && <Layer onClose={() => { setSel(null); scene.current?.select(null) }} />}
      {sheet && <section className="cw-sheet" ref={sheetRef} aria-live="polite">
        <button className="cw-close" aria-label="Close" onClick={() => go(null)}>×</button>
        {sheet}
      </section>}

      {digging && <DigDeeper {...digging} onClose={() => setDigging(null)} />}
    </div>
  );
}
