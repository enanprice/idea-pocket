// The Cosmic Web screen: the 3D web plus everything you tap on top of it
// (topic chips, zoom buttons, the popups, the saved chats and the "Twiceover connected the dots" notice).
import { useEffect, useMemo, useRef, useState } from "react";
import { CosmicScene } from "./scene";
import type { ChatMessage, Constellation, Idea, Link, Selection, WebData } from "./types";
import "./web.css";

export type AskContext = { titles: string[]; whys: string[]; steps: string[]; reason: string };
type Props = {
  data: WebData;
  ask: (question: string, ctx: AskContext) => Promise<string>; // the real app will send this to Claude
  notifyAfterMs?: number;
};
type ChatTarget = { key: string; title: string; reason: string; ideas: Idea[] };

// Chats are kept on this phone, one thread per link or per connected group.
const CHAT_KEY = "pocket-web-chats";
const loadChats = (): Record<string, ChatMessage[]> => { try { return JSON.parse(localStorage.getItem(CHAT_KEY) || "{}") } catch { return {} } };
const saveChat = (key: string, msgs: ChatMessage[]) => { const all = loadChats(); all[key] = msgs; localStorage.setItem(CHAT_KEY, JSON.stringify(all)) };

export default function CosmicWeb({ data, ask, notifyAfterMs = 7000 }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<CosmicScene | null>(null);
  const [sel, setSel] = useState<Selection | null>(null);
  const [chat, setChat] = useState<ChatTarget | null>(null);
  const [notice, setNotice] = useState<Constellation | null>(null);
  const [hint, setHint] = useState(true);
  const [legend, setLegend] = useState(false);

  const idea = useMemo(() => new Map(data.ideas.map(i => [i.id, i])), [data]);
  const topic = useMemo(() => new Map(data.topics.map(t => [t.id, t])), [data]);
  const empty = data.ideas.length === 0;

  useEffect(() => {
    if (!host.current) return;
    const s = new CosmicScene(host.current, data);
    s.onPick = x => setSel(x);
    s.onMove = () => setHint(false);
    scene.current = s; setSel(null); setNotice(null);
    return () => { s.dispose(); scene.current = null };
  }, [data]);

  // In the real app this arrives as a phone notification when the AI finds a group of ideas that fit together.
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

  const go = (s: Selection | null) => { setSel(s); setHint(false); scene.current?.select(s) };
  const focusTopic = sel?.kind === "topic" ? sel.id : sel?.kind === "idea" ? idea.get(sel.id)?.topicId : null;
  const linksOf = (id: string) => data.links.filter(l => l.a === id || l.b === id);
  const other = (l: Link, id: string) => idea.get(l.a === id ? l.b : l.a)!;
  const colorOf = (i?: Idea) => (i ? topic.get(i.topicId)?.color : undefined) || "#fff";

  const openChat = (s: Selection) => {
    if (s.kind === "link") {
      const l = data.links.find(x => x.id === s.id)!, a = idea.get(l.a)!, b = idea.get(l.b)!;
      setChat({ key: "link:" + l.id, title: `${a.title} ↔ ${b.title}`, reason: l.reason, ideas: [a, b] });
    } else if (s.kind === "constellation") {
      const c = data.constellations.find(x => x.id === s.id)!;
      setChat({ key: c.id, title: c.title, reason: c.text, ideas: c.ideaIds.map(i => idea.get(i)!) });
    }
  };

  const Pill = ({ i, onClick, hideTopic }: { i: Idea; onClick: () => void; hideTopic?: boolean }) => (
    <button className="cw-pill" onClick={onClick} style={{ ["--c" as string]: colorOf(i) }}>
      <span className="cw-dot" />{i.title}{!hideTopic && <small>{topic.get(i.topicId)?.name}</small>}
    </button>
  );

  let sheet: React.ReactNode = null;
  if (sel?.kind === "topic") {
    const t = topic.get(sel.id)!, mine = data.ideas.filter(i => i.topicId === t.id);
    const ls = data.links.filter(l => mine.some(i => i.id === l.a || i.id === l.b)), cross = ls.filter(l => l.cross).length;
    sheet = (<>
      <p className="cw-kicker" style={{ color: t.color }}>Topic</p>
      <h2>{t.name}</h2>
      <p className="cw-muted">{mine.length} ideas · {ls.length} links, {cross} of them to other topics</p>
      <div className="cw-list">{mine.map(i => <Pill key={i.id} i={i} hideTopic onClick={() => go({ kind: "idea", id: i.id })} />)}</div>
    </>);
  } else if (sel?.kind === "idea") {
    const i = idea.get(sel.id)!, ls = linksOf(i.id);
    sheet = (<>
      <button className="cw-kicker cw-linkish" style={{ color: colorOf(i) }} onClick={() => go({ kind: "topic", id: i.topicId })}>{topic.get(i.topicId)?.name} ›</button>
      <h2>{i.title}</h2>
      <p>{i.idea}</p>
      {i.why && <p className="cw-muted"><b>Why it matters:</b> {i.why}</p>}
      {i.step && <p className="cw-step"><b>First step:</b> {i.step}</p>}
      <p className="cw-sub">{ls.length ? `Connected to ${ls.length}` : "Not connected to anything yet"}</p>
      <div className="cw-list">{ls.map(l => (
        <button key={l.id} className="cw-pill" style={{ ["--c" as string]: l.cross ? "#f3f0ff" : colorOf(i) }} onClick={() => go({ kind: "link", id: l.id })}>
          <span className="cw-line" />{other(l, i.id).title}<small>{l.cross ? `across to ${topic.get(other(l, i.id).topicId)?.name}` : "same topic"}</small>
        </button>))}</div>
    </>);
  } else if (sel?.kind === "link") {
    const l = data.links.find(x => x.id === sel.id)!, a = idea.get(l.a)!, b = idea.get(l.b)!;
    sheet = (<>
      <p className="cw-kicker">{l.cross ? "Link across topics" : "Link"}</p>
      <div className="cw-pair"><Pill i={a} onClick={() => go({ kind: "idea", id: a.id })} /><span className="cw-joint" aria-hidden="true">↕</span><Pill i={b} onClick={() => go({ kind: "idea", id: b.id })} /></div>
      <p>{l.reason}</p>
      {l.person && <p className="cw-you"><b>What this says about you</b>{l.person}</p>}
      <button className="cw-deeper" onClick={() => openChat(sel)}>Go deeper: ask about this link →</button>
    </>);
  } else if (sel?.kind === "constellation") {
    const c = data.constellations.find(x => x.id === sel.id)!;
    sheet = (<>
      <p className="cw-kicker cw-spark">✦ Twiceover connected {c.ideaIds.length} ideas</p>
      <h2>{c.title}</h2>
      <p>{c.text}</p>
      <div className="cw-list">{c.ideaIds.map(id => <Pill key={id} i={idea.get(id)!} onClick={() => go({ kind: "idea", id })} />)}</div>
      <p className="cw-step"><b>First step:</b> {c.step}</p>
      <button className="cw-deeper" onClick={() => openChat(sel)}>Go deeper: ask about this →</button>
    </>);
  }

  return (
    <div className="cw">
      <div className="cw-host" ref={host} />

      {!empty && <header className="cw-top">
        <div className="cw-chips" role="tablist" aria-label="Topics">
          <button className="cw-chip" aria-selected={!focusTopic} onClick={() => { setSel(null); scene.current?.overview() }}>All</button>
          {data.topics.map(t => (
            <button key={t.id} className="cw-chip" aria-selected={focusTopic === t.id} style={{ ["--c" as string]: t.color }} onClick={() => go({ kind: "topic", id: t.id })}>
              <span className="cw-dot" />{t.name}
            </button>))}
        </div>
      </header>}

      {!empty && <div className="cw-tools">
        <button aria-label="Zoom in" onClick={() => scene.current?.zoom(0.6)}>+</button>
        <button aria-label="Zoom out" onClick={() => scene.current?.zoom(1.6)}>−</button>
        <button aria-label="See the whole web" onClick={() => { setSel(null); scene.current?.overview() }}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="3" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4" /></svg>
        </button>
        <button aria-label="What the lines mean" aria-pressed={legend} onClick={() => setLegend(v => !v)}>?</button>
      </div>}

      {legend && <div className="cw-legend" onClick={() => setLegend(false)}>
        <p><span className="big" /> A topic</p>
        <p><span className="small" /> An idea. Bigger means more links.</p>
        <p><span className="ln col" /> Link inside one topic</p>
        <p><span className="ln white" /> Link across topics</p>
        <p><span className="ln faint" /> Idea belongs to this topic</p>
      </div>}

      {notice && !sel && <button className="cw-notice" onClick={() => { go({ kind: "constellation", id: notice.id }); setNotice(null) }}>
        <b>✦ Twiceover connected the dots</b>
        <span>{notice.ideaIds.length} of your ideas from different topics fit together. Tap to see the bigger idea.</span>
      </button>}

      {hint && !empty && !sel && <p className="cw-hint">Drag to spin · Pinch to zoom · Tap a star or a line</p>}

      {empty && <div className="cw-empty">
        <h2>Your web is empty</h2>
        <p>Every idea you record becomes a star here, grouped by topic. When two ideas connect, Twiceover draws a line between them.</p>
      </div>}

      {sheet && <section className="cw-sheet" ref={sheetRef} aria-live="polite">
        <button className="cw-close" aria-label="Close" onClick={() => go(null)}>×</button>
        {sheet}
      </section>}

      {chat && <Chat target={chat} ask={ask} onClose={() => setChat(null)} />}
    </div>
  );
}

function Chat({ target, ask, onClose }: { target: ChatTarget; ask: Props["ask"]; onClose: () => void }) {
  const [msgs, setMsgs] = useState<ChatMessage[]>(() => loadChats()[target.key] || []);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth" }) }, [msgs, busy]);

  const send = async (q: string) => {
    q = q.trim(); if (!q || busy) return;
    const next = [...msgs, { role: "you" as const, text: q, at: Date.now() }];
    setMsgs(next); saveChat(target.key, next); setText(""); setBusy(true);
    try {
      const a = await ask(q, { titles: target.ideas.map(i => i.title), whys: target.ideas.map(i => i.why || ""), steps: target.ideas.map(i => i.step || ""), reason: target.reason });
      const done = [...next, { role: "pocket" as const, text: a, at: Date.now() }];
      setMsgs(done); saveChat(target.key, done);
    } catch {
      const done = [...next, { role: "pocket" as const, text: "Couldn't answer just now. Your question is saved; try again when you have signal.", at: Date.now() }];
      setMsgs(done); saveChat(target.key, done);
    } finally { setBusy(false) }
  };

  return (
    <div className="cw-chat" role="dialog" aria-label="Ask about this">
      <header>
        <button className="cw-back" onClick={onClose}>‹ Web</button>
        <h3>{target.title}</h3>
      </header>
      <div className="cw-msgs">
        <div className="cw-context">{target.reason}</div>
        {msgs.length === 0 && <p className="cw-muted cw-center">Ask anything about how these ideas connect. This chat is saved.</p>}
        {msgs.map((m, i) => <p key={i} className={"cw-msg " + m.role}>{m.text}</p>)}
        {busy && <p className="cw-msg pocket cw-typing"><span /><span /><span /></p>}
        <div ref={end} />
      </div>
      <div className="cw-suggest">
        {["How would I start?", "Why does this matter?", "Could this make money?"].map(s => <button key={s} onClick={() => send(s)} disabled={busy}>{s}</button>)}
      </div>
      <form className="cw-ask" onSubmit={e => { e.preventDefault(); send(text) }}>
        <input value={text} onChange={e => setText(e.target.value)} placeholder="Ask about this link" aria-label="Your question" enterKeyHint="send" />
        <button disabled={busy || !text.trim()}>Send</button>
      </form>
    </div>
  );
}
