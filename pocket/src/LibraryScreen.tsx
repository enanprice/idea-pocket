// The Library: every idea, kept on the phone and searchable with no signal.
// Two ways to look: by topic (folders that open, with subtopics inside, and ideas that expand to show what you added later),
// or by date. Typing in search shows matches from everywhere.
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { BIN_DAYS, db, deleteTopic, displayTitle, editNote, editTopic, emptyBin, isIdea, topicPath, restoreNote, type Binned, type Note, type Topic, isResting } from "./db";
import { highlight, search, terms } from "./search";
import Player from "./Player";
import { DECISION_LABEL, DecideButtons, NextStep } from "./Decide";
import { AddOnButtons, AddOnList } from "./AddOns";
import { requestSync, useAi, useSyncState } from "./syncManager";
import { deleteWithUndo } from "./Undo";
import { useSheet } from "./useSheet";
import { Echo, EchoMark, useEchoes } from "./Echo";
import { StepOut } from "./Reminders";
import MoonSize, { importanceOf, setImportance } from "./MoonSize";
import TopicPicker from "./TopicPicker";
import DigDeeper from "./DigDeeper";
import { savedExpansion } from "./expand";
import { researchKey, runResearch, savedResearch } from "./research";
import { FLOATING, PALETTE, topicColours } from "./topicColors";

const PAGE = 100;
const clock = (ms: number) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` };
const dayKey = (t: number) => new Date(t).toDateString();
// Made once: toLocaleDateString builds a new formatter on every call, which made long lists slow to open.
const F = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(undefined, o);
const WEEKDAY = F({ weekday: "long" }), DAY = F({ day: "numeric", month: "short" }), DAY_YEAR = F({ day: "numeric", month: "short", year: "numeric" }), TIME = F({ hour: "numeric", minute: "2-digit" });
function dayLabel(t: number) {
  const d = new Date(t), now = new Date();
  const days = Math.round((new Date(now.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86400e3);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return WEEKDAY.format(d);
  return (d.getFullYear() !== now.getFullYear() ? DAY_YEAR : DAY).format(d);
}
const time = (t: number) => TIME.format(t);
const FLOAT = "_float";

type View = "topics" | "recent";
type Ctx = { colours: Map<string, string>; topics: Topic[]; addOns: Map<string, number>; echoes: Map<string, Note[]>; ts: string[]; open: (id: string) => void };

export default function LibraryScreen() {
  // Deferred: the Library stays built in the background, and redrawing hundreds of ideas there must never hold up a tap.
  const all = useDeferredValue(useLiveQuery(() => db.notes.orderBy("createdAt").reverse().toArray(), [], undefined));
  const echoes = useEchoes();
  // Add-ons aren't ideas of their own: hide them, count them, and let search find an idea by what you added.
  const { notes, addOnText, addOns } = useMemo(() => {
    const addOnText = new Map<string, string>(), addOns = new Map<string, number>();
    for (const n of all || []) if (n.replyTo) {
      addOns.set(n.replyTo, (addOns.get(n.replyTo) || 0) + 1);
      if (n.transcript) addOnText.set(n.replyTo, (addOnText.get(n.replyTo) || "") + " " + n.transcript);
    }
    return { notes: all?.filter(isIdea), addOnText, addOns };
  }, [all]);
  const topics = useLiveQuery(() => db.topics.toArray(), [], [] as Topic[]);
  const colours = useMemo(() => topicColours(topics), [topics]);
  const [q, setQ] = useState(() => sessionStorage.getItem("pocket-lib-q") || "");
  const [view, setView] = useState<View>(() => (localStorage.getItem("pocket-lib-view") as View) || "topics");
  const [limit, setLimit] = useState(PAGE);
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Topic | null>(null);
  const [binOpen, setBinOpen] = useState(false);
  const bin = useLiveQuery(() => db.bin.orderBy("at").reverse().toArray(), [], [] as Binned[]);
  useEffect(() => { sessionStorage.setItem("pocket-lib-q", q); setLimit(PAGE) }, [q]);
  useEffect(() => { localStorage.setItem("pocket-lib-view", view) }, [view]);

  const known = useMemo(() => new Set(topics.map(t => t.id)), [topics]);
  const pathOf = useMemo(() => (id: string | null) => (id && known.has(id) ? topicPath(topics, id) : "No topic"), [topics, known]);
  const dq = useDeferredValue(q), ts = terms(dq); // the letters you type show at once; results follow
  const hits = useMemo(() => (notes ? search(notes, dq, pathOf, n => addOnText.get(n.id) || "") : []), [notes, dq, pathOf, addOnText]);

  // Opening a note adds a history step, so the iPhone's swipe-back closes it instead of leaving the app.
  const open = (id: string) => { history.pushState({ ...history.state, pocketNote: id }, ""); setOpenId(id) };
  const fromWeb = useRef(false); // opened from the web: closing it goes back there
  const leave = () => { if (fromWeb.current) { fromWeb.current = false; dispatchEvent(new CustomEvent("pocket-tab", { detail: "web" })) } };
  const close = () => { if (history.state?.pocketNote) history.back(); else { setOpenId(null); leave() } };
  const edit = (t: Topic) => { history.pushState({ ...history.state, pocketTopic: t.id }, ""); setEditing(t) };
  const closeEdit = () => { if (history.state?.pocketTopic) history.back(); else setEditing(null) };
  useEffect(() => { const onPop = () => { const id = history.state?.pocketNote ?? null; setOpenId(id); setEditing(null); if (!id) leave() }; addEventListener("popstate", onPop); return () => removeEventListener("popstate", onPop) }, []);
  // Sent here from the web's "Open in Library".
  useEffect(() => {
    const check = () => { const id = sessionStorage.getItem("pocket-open-note"); if (id) { sessionStorage.removeItem("pocket-open-note"); fromWeb.current = true; open(id) } };
    check(); addEventListener("pocket-tab", check); return () => removeEventListener("pocket-tab", check); // the Library may already be built
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const openNote = notes?.find(n => n.id === openId);
  useEffect(() => { if (openId && notes && !openNote) close() }, [openId, notes, openNote]); // eslint-disable-line react-hooks/exhaustive-deps

  // Open topic headings stick just under the search bar, however tall it is.
  const measure = useCallback((el: HTMLDivElement | null) => { if (!el) return; const ro = new ResizeObserver(() => el.offsetHeight && el.parentElement?.style.setProperty("--lib-top", el.offsetHeight + "px")); ro.observe(el); return () => ro.disconnect() }, []);
  if (!notes) return <section className="lib" />;
  const ctx: Ctx = { colours, topics, addOns, echoes, ts, open };
  const searching = ts.length > 0;

  return (
    <section className="lib">
      <div className="lib-top" ref={measure}>
        <h1>Library <span className="lib-n">{notes.length} idea{notes.length === 1 ? "" : "s"}</span></h1>
        <input className="field lib-q" type="search" enterKeyHint="search" placeholder="Search" aria-label="Search your ideas" value={q} onChange={e => setQ(e.target.value)} />
        {!searching && notes.length > 0 && (
          <div className="seg" role="tablist" aria-label="Show">
            <button role="tab" aria-selected={view === "topics"} onClick={() => setView("topics")}>By topic</button>
            <button role="tab" aria-selected={view === "recent"} onClick={() => setView("recent")}>By date</button>
          </div>
        )}
      </div>

      <ImportedNote />

      {notes.length === 0 ? (
        <div className="lib-empty"><b>No ideas yet</b><p>Everything you say or write ends up here.</p><button className="btn primary" onClick={() => dispatchEvent(new CustomEvent("pocket-tab", { detail: "record" }))}>Record your first idea</button></div>
      ) : searching ? (
        hits.length === 0 ? <div className="lib-empty"><b>Nothing matches “{q.trim()}”</b></div> : <>
          <p className="lib-count">{hits.length} match{hits.length === 1 ? "" : "es"}</p>
          <ul className="lib-list">{hits.slice(0, limit).map(h => <IdeaRow key={h.note.id} n={h.note} ctx={ctx} snippet={h.snippet} showPath />)}</ul>
          {hits.length > limit && <button className="btn lib-more" onClick={() => setLimit(l => l + PAGE)}>Show more ({hits.length - limit} left)</button>}
        </>
      ) : view === "recent" ? (
        <ul className="lib-list">
          {notes.slice(0, limit).map((n, i, arr) => [
            (i === 0 || dayKey(arr[i - 1].createdAt) !== dayKey(n.createdAt)) && <li key={"d" + n.id} className="lib-day">{dayLabel(n.createdAt)}</li>,
            <IdeaRow key={n.id} n={n} ctx={ctx} showPath />
          ])}
          {notes.length > limit && <li><button className="btn lib-more" onClick={() => setLimit(l => l + PAGE)}>Show more ({notes.length - limit} left)</button></li>}
        </ul>
      ) : (
        <TopicTree notes={notes} ctx={ctx} onEdit={edit} />
      )}

      {bin.length > 0 && !searching && <button className="linkish lib-bin" onClick={() => setBinOpen(true)}>Recently deleted ({bin.length})</button>}
      {binOpen && <BinSheet bin={bin} onClose={() => setBinOpen(false)} />}

      {openNote && <NoteSheet note={openNote} topics={topics} onClose={close} back={fromWeb.current ? "Web" : "Library"} group={echoes.get(openNote.id)} />}
      {editing && <TopicSheet topic={editing} topics={topics} onClose={closeEdit} />}
    </section>
  );
}

// Topics as folders. Open/closed is remembered. Ideas with no topic float at the bottom.
const CLOSED = "pocket-lib-closed";
function TopicTree({ notes, ctx, onEdit }: { notes: Note[]; ctx: Ctx; onEdit: (t: Topic) => void }) {
  const [chosen, setChosen] = useState<Set<string> | null>(() => { try { const s = localStorage.getItem(CLOSED); return s ? new Set(JSON.parse(s)) : null } catch { return null } });
  const { topics } = ctx;
  const known = new Set(topics.map(t => t.id));
  const by = new Map<string, Note[]>();
  for (const n of notes) { const k = n.topicId && known.has(n.topicId) ? n.topicId : FLOAT; by.set(k, [...(by.get(k) || []), n]) }
  const mains = topics.filter(t => !t.parentId || !known.has(t.parentId)).sort((a, b) => a.name.localeCompare(b.name));
  // Until you fold or open something yourself: more than three topics start folded, so you see the whole list at once.
  const mainIds = [...mains.map(t => t.id), FLOAT];
  const closed = chosen ?? new Set(mains.length > 3 ? mainIds : []);
  const set = (n: Set<string>) => { try { localStorage.setItem(CLOSED, JSON.stringify([...n])) } catch { /* it just won't be remembered */ } setChosen(n) };
  const toggle = (id: string, head?: HTMLElement) => {
    const n = new Set(closed), closing = !n.has(id); closing ? n.add(id) : n.delete(id); set(n);
    if (closing) requestAnimationFrame(() => head?.closest("section")?.scrollIntoView({ block: "nearest" })); // folding a long topic keeps its name in view
  };
  const anyOpen = mainIds.some(id => !closed.has(id));
  const subsOf = (id: string) => topics.filter(t => t.parentId === id).sort((a, b) => a.name.localeCompare(b.name));
  const total = (t: Topic) => (by.get(t.id)?.length || 0) + subsOf(t.id).reduce((s, x) => s + (by.get(x.id)?.length || 0), 0);
  const last = (t: Topic) => Math.max(0, ...(by.get(t.id) || []).map(n => n.createdAt), ...subsOf(t.id).flatMap(s => (by.get(s.id) || []).map(n => n.createdAt)));
  const floating = by.get(FLOAT) || [];

  // Called as a plain function, not <Head>: as a component made in here it was rebuilt on every tap, so the arrow never turned and focus was lost.
  const Head = ({ t, sub }: { t: Topic; sub?: boolean }) => {
    const n = sub ? by.get(t.id)?.length || 0 : total(t), subs = sub ? [] : subsOf(t.id), isOpen = !closed.has(t.id);
    return (
      <div className={"tree-head" + (sub ? " sub" : "")}>
        <button className="tree-toggle" aria-expanded={isOpen} onClick={e => toggle(t.id, e.currentTarget)}>
          <span className="tree-dot" aria-hidden="true" />
          <span className="tree-name">{t.name}</span>
          <span className="tree-meta">{n} idea{n === 1 ? "" : "s"}{subs.length ? ` · ${subs.length} subtopic${subs.length === 1 ? "" : "s"}` : ""}{!sub && last(t) ? ` · last ${dayLabel(last(t)).replace(/^(T|Y)/, c => c.toLowerCase()).replace(/^t(?=ue|hu)/, "T")}` : ""}</span>
          <svg className="tree-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 10l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
        <button className="tree-edit" aria-label={`Edit ${t.name}`} onClick={() => onEdit(t)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="18" cy="12" r="1.6" /></svg>
        </button>
      </div>
    );
  };

  return (
    <div className="tree">
      {mains.length > 1 && <button className="linkish tree-all" onClick={() => set(new Set(anyOpen ? mainIds : []))}>{anyOpen ? "Close all" : "Open all"}</button>}
      {mains.map(t => (
        <section key={t.id} className="tree-topic" style={{ ["--c" as string]: ctx.colours.get(t.id) }}>
          {Head({ t })}
          {!closed.has(t.id) && <div className="tree-body">
            {(by.get(t.id) || []).length > 0 && <ul className="lib-list">{by.get(t.id)!.map(n => <IdeaRow key={n.id} n={n} ctx={ctx} />)}</ul>}
            {subsOf(t.id).map(s => (
              <section key={s.id} className="tree-subtopic" style={{ ["--c" as string]: ctx.colours.get(s.id) }}>
                {Head({ t: s, sub: true })}
                {!closed.has(s.id) && <ul className="lib-list">{(by.get(s.id) || []).map(n => <IdeaRow key={n.id} n={n} ctx={ctx} />)}
                  {!(by.get(s.id) || []).length && <li className="tree-none">Nothing here yet.</li>}</ul>}
              </section>
            ))}
            {total(t) === 0 && <p className="tree-none">Empty</p>}
          </div>}
        </section>
      ))}
      {floating.length > 0 && (
        <section className="tree-topic floating" style={{ ["--c" as string]: FLOATING }}>
          <div className="tree-head">
            <button className="tree-toggle" aria-expanded={!closed.has(FLOAT)} onClick={e => toggle(FLOAT, e.currentTarget)}>
              <span className="tree-dot" aria-hidden="true" />
              <span className="tree-name">No topic</span>
              <span className="tree-meta">{floating.length} idea{floating.length === 1 ? "" : "s"}</span>
              <svg className="tree-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 10l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
          </div>
          {!closed.has(FLOAT) && <div className="tree-body"><ul className="lib-list">{floating.map(n => <IdeaRow key={n.id} n={n} ctx={ctx} />)}</ul></div>}
        </section>
      )}
    </div>
  );
}

// One idea. Tap it to open it fully; tap the arrow to unfold what you added later, and add more, right here.
function IdeaRow({ n, ctx, snippet, showPath }: { n: Note; ctx: Ctx; snippet?: string; showPath?: boolean }) {
  const [unfolded, setUnfolded] = useState(false);
  const more = ctx.addOns.get(n.id) || 0, group = ctx.echoes.get(n.id);
  const known = n.topicId && ctx.topics.some(t => t.id === n.topicId);
  const mark = (text: string) => highlight(text, ctx.ts).map((p, k) => (p.hit ? <mark key={k}>{p.text}</mark> : p.text));
  return (
    <li className={"idea" + (unfolded ? " unfolded" : "") + (n.decision === "kill" ? " killed" : "")} style={{ ["--c" as string]: known ? ctx.colours.get(n.topicId!) : FLOATING }}>
      <div className="idea-row">
        <button className="idea-main" onClick={() => ctx.open(n.id)}>
          <span className="idea-title">{mark(displayTitle(n))}</span>
          {snippet && <span className="idea-snip">{mark(snippet)}</span>}
          <span className="idea-meta">
            {showPath && <span className="idea-path"><i />{known ? topicPath(ctx.topics, n.topicId) : "No topic"}</span>}
            <span>{dayLabel(n.createdAt)}, {time(n.createdAt)}{!n.noAudio ? ` · ${clock(n.durationMs)}` : ""}</span>
            {n.decision && <span className={"tag " + n.decision}>{DECISION_LABEL[n.decision]}</span>}
            {group && <EchoMark n={group.length} />}
            {n.status === "local" && <span className="pip wait" title="Not backed up yet" />}
          </span>
        </button>
        <button className="idea-fold" aria-expanded={unfolded} aria-label={unfolded ? "Fold away" : more ? `Show ${more} added later` : "Add to this idea"} onClick={() => setUnfolded(u => !u)}>
          {more > 0 && <span className="idea-more">+{more}</span>}
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 10l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
      </div>
      {unfolded && (
        <div className="idea-unfold">
          {n.transcript ? <p className="idea-said">{n.transcript.length > 280 ? n.transcript.slice(0, 280) + "…" : n.transcript}</p> : null}
          <AddOnList parent={n} compact />
          <AddOnButtons parent={n} />
          <button className="linkish" onClick={() => ctx.open(n.id)}>Open the full idea ›</button>
        </div>
      )}
    </li>
  );
}

// Rename a topic, put it inside another, change its colour, or delete it.
function TopicSheet({ topic, topics, onClose }: { topic: Topic; topics: Topic[]; onClose: () => void }) {
  const [name, setName] = useState(topic.name);
  const live = topics.find(t => t.id === topic.id) || topic;
  const hasSubs = topics.some(t => t.parentId === topic.id);
  const homes = topics.filter(t => t.id !== topic.id && !t.parentId).sort((a, b) => a.name.localeCompare(b.name));
  const current = topicColours(topics).get(topic.id);
  const save = async (patch: Parameters<typeof editTopic>[2]) => { await editTopic(db, topic.id, patch); requestSync() };
  const taken = topics.some(t => t.id !== live.id && (t.parentId || null) === (live.parentId || null) && t.name.toLowerCase() === name.replace(/\s+/g, " ").trim().toLowerCase());
  // The new name is saved however you leave: Done, Escape or a swipe back.
  const ref = useSheet<HTMLDivElement>(onClose, false), leaving = useRef(() => {}), deleted = useRef(false);
  leaving.current = () => { if (!deleted.current && !taken && name.trim() && name !== live.name) save({ name }) };
  useEffect(() => () => leaving.current(), []);
  const remove = async () => {
    const home = live.parentId ? topics.find(t => t.id === live.parentId) : undefined;
    if (!confirm(`Delete the topic “${live.name}”? Its ideas aren't deleted: ${home ? `they move up into “${home.name}”` : "they float with no topic"}${hasSubs ? ", and its subtopics become topics of their own" : ""}.`)) return;
    deleted.current = true; await deleteTopic(db, topic.id); requestSync(); onClose();
  };
  return (
    <div className="sheet" ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={"Edit " + live.name} style={{ ["--c" as string]: current }}>
      <div className="sheet-in">
        <button className="sheet-back" onClick={onClose}>‹ Done</button>
        <h2 className="sheet-title">Edit topic</h2>
        <label className="form-label">Name<input className="field" value={name} maxLength={40} onChange={e => setName(e.target.value)} />{taken && <small className="warn">You already have a topic called “{name.trim()}” here. Pick another name, or move the ideas there.</small>}</label>
        <label className="form-label">Sits inside
          <select className="field" value={live.parentId || ""} disabled={hasSubs} onChange={e => save({ parentId: e.target.value || null })}>
            <option value="">Nothing: it's a main topic</option>
            {homes.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          {hasSubs && <small className="muted">It has subtopics of its own, so it stays a main topic.</small>}
        </label>
        {!live.parentId && <div className="form-label">Colour
          <div className="swatches">{Object.entries(PALETTE).map(([k, c]) => (
            <button key={k} className="swatch" aria-label={k} aria-pressed={current === c} style={{ ["--c" as string]: c }} onClick={() => save({ color: c, colorBy: "you" })} />
          ))}</div>
          <small className="muted">{live.colorBy === "ai" ? "Picked by the AI from what this topic is about." : live.colorBy === "guess" ? "Guessed from the topic's name." : live.colorBy === "you" ? "Picked by you." : "The next free colour. Turn on “Colour topics by meaning” in Settings to have them chosen for you."}</small>
        </div>}
                <button className="btn danger" onClick={remove}>Delete this topic</button>
      </div>
    </div>
  );
}

// Ideas you deleted in the last 30 days, newest first.
function BinSheet({ bin, onClose }: { bin: Binned[]; onClose: () => void }) {
  const ref = useSheet<HTMLDivElement>(onClose);
  const left = (at: number) => { const n = Math.max(1, Math.ceil(BIN_DAYS - (Date.now() - at) / 86400e3)); return `${n} day${n === 1 ? "" : "s"} left` };
  const about = ({ id, at, notes }: Binned) => {
    const added = notes.length - 1, head = notes.find(n => n.id === id)!;
    return [head.replyTo && "Added to an idea", `Deleted ${dayLabel(at).toLowerCase().replace(/^\w+day$/, w => (w === "today" || w === "yesterday" ? w : w[0].toUpperCase() + w.slice(1)))}`, left(at), added > 0 && `${added} added later`].filter(Boolean).join(" · ");
  };
  const gone = async (ids: string[], what: string) => { if (confirm(`Delete ${what} for good? This can't be undone.`)) await emptyBin(db, ids) };
  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-label="Recently deleted" ref={ref} tabIndex={-1}>
      <div className="sheet-in">
        <button className="sheet-back" onClick={onClose}>‹ Library</button>
        <h2 className="sheet-title">Recently deleted</h2>
        <p className="muted">Kept on this phone for {BIN_DAYS} days, then gone for good.</p>
        {bin.length === 0 ? <p className="muted">Nothing here now.</p> : (
          <ul className="bin">{bin.map(b => { const n = b.notes.find(x => x.id === b.id)!, name = displayTitle(n); return (
            <li key={b.id}>
              <b>{name}</b><small>{about(b)}</small>
              {n.transcript && n.transcript !== name && <p>{n.transcript}</p>}
              <div className="row">
                <button className="btn" aria-label={`Put back ${name}`} onClick={async () => { await restoreNote(db, b.id); requestSync(); ref.current?.focus({ preventScroll: true }) }}>Put back</button>
                <button className="linkish danger" aria-label={`Delete ${name} for good`} onClick={async () => { await gone([b.id], `“${name}”`); ref.current?.focus({ preventScroll: true }) }}>Delete for good</button>
              </div>
            </li>) })}</ul>)}
        {bin.length > 1 && <button className="linkish danger" onClick={() => gone(bin.map(b => b.id), `all ${bin.length}`)}>Delete all for good</button>}
      </div>
    </div>
  );
}

// One-time note after old notes were brought across.
function ImportedNote() {
  const [r, setR] = useState(() => { try { return JSON.parse(localStorage.getItem("pocket-old-import") || "null") as { added: number; seen?: boolean } | null } catch { return null } });
  if (!r || !r.added || r.seen) return null;
  const dismiss = () => { const next = { ...r, seen: true }; localStorage.setItem("pocket-old-import", JSON.stringify(next)); setR(next) };
  return (
    <p className="lib-imported">
      Brought in {r.added} note{r.added === 1 ? "" : "s"} from the old Idea Pocket, with their recordings and words. The old app still has its copy.
      <button className="linkish" onClick={dismiss}>OK</button>
    </p>
  );
}

// The full view of one idea: play it, read what you said, everything added later, research, the verdict, its topic.
function NoteSheet({ note, topics, onClose, back, group }: { note: Note; topics: Topic[]; onClose: () => void; back: string; group?: Note[] }) {
  const sync = useSyncState();
  const [renaming, setRenaming] = useState(false);
  const [moving, setMoving] = useState(false);
  const [digging, setDigging] = useState(false);
  const [draft, setDraft] = useState("");
  const status = note.status === "local" ? (sync.configured && sync.signedIn ? "Waiting to upload" : "Only on this phone")
    : note.status === "uploaded" ? (note.tError ? "Backed up · will be written out later" : "Backed up · writing it out…") : note.dirty ? "Latest change waiting to back up" : "Backed up";
  const when = new Date(note.createdAt).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
  const ref = useSheet<HTMLDivElement>(onClose, false);
  const known = !!note.topicId && topics.some(t => t.id === note.topicId);
  const colour = known ? topicColours(topics).get(note.topicId!) : FLOATING;
  const blocked = digBlocked(sync, note);
  // Needs the server's AI. A plan or report you already have can always be read.
  const ai = useAi(), dug = useLiveQuery(async () => !!(await savedExpansion(db, note.id)) || !!(await savedResearch(researchKey(note.id))), [note.id]), canDig = ai || dug;

  const saveName = async () => { await editNote(db, note.id, { title: draft }); setRenaming(false); requestSync() };
  // Leaving while renaming keeps the new name; only Cancel throws it away.
  const leaving = useRef(() => {}); leaving.current = () => { if (renaming && draft.trim() && draft !== note.title) editNote(db, note.id, { title: draft }).then(() => requestSync()) };
  useEffect(() => () => leaving.current(), []);
  const remove = async () => {
    await deleteWithUndo(note.id); onClose();
  };

  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-label={displayTitle(note)} ref={ref} tabIndex={-1} style={{ ["--c" as string]: colour }}>
      <div className="sheet-in">
        <button className="sheet-back" onClick={onClose}>‹ {back}</button>
        <button className="sheet-path" onClick={() => setMoving(true)}><span className="tree-dot" aria-hidden="true" />{known ? topicPath(topics, note.topicId) : "No topic"}<small>change</small></button>
        {renaming ? (
          <form className="rename" onSubmit={e => { e.preventDefault(); saveName() }}>
            <input className="field" value={draft} onChange={e => setDraft(e.target.value)} maxLength={90} autoFocus aria-label="Title" />
            <div className="row"><button className="btn primary">Save</button><button type="button" className="btn" onClick={() => setRenaming(false)}>Cancel</button></div>
          </form>
        ) : (
          <h2 className="sheet-title">{displayTitle(note)} <button className="linkish small" onClick={() => { setDraft(note.title || ""); setRenaming(true) }}>Rename</button></h2>
        )}
        <p className="muted">{when}{!note.noAudio && ` · ${clock(note.durationMs)}`} · {status}</p>
        <MoonSize value={importanceOf(group || [note])} onChange={v => setImportance(group || [note], v)} />
        {note.recovered && <p className="muted small">Rescued after the app was cut off mid-recording.</p>}

        {!note.noAudio && <Player note={note} />}

        {note.transcript !== undefined && (
          <details className="said" open>
            <summary>What you said</summary>
            <p>{note.transcript || "Nothing heard."}</p>
            {note.wordsBy === "phone" && <p className="muted small">Written down by your iPhone, so expect the odd wrong word.</p>}
          </details>
        )}

        {group && <Echo note={note} group={group} timeline />}

        {(note.idea || note.why) && (
          <div className="old-sum">
            <p className="muted small">From the old Idea Pocket</p>
            {note.idea && <p>{note.idea}</p>}
            {note.why && <p><b>Why:</b> {note.why}</p>}
          </div>
        )}

        <div className="sheet-block">
          <p className="sheet-label">Added later</p>
          <AddOnList parent={note} />
          <AddOnButtons parent={note} />
        </div>

        {canDig && <button className="dig-open" onClick={() => setDigging(true)}>
          <span>Dig deeper</span>
        </button>}

        <div className="sheet-decide">
          <p className="sheet-label">{note.decision ? <>Second look: <b className={"tag " + note.decision}>{DECISION_LABEL[note.decision]}</b>{note.decision === "park" && note.parkUntil ? ` · back ${new Date(note.parkUntil).toLocaleDateString(undefined, { day: "numeric", month: "short" })}` : ""}{note.doneAt ? " · first step done ✓" : ""}</> : isResting(note) ? "Resting until tomorrow. You can decide now." : "Not looked at again yet"}</p>
          <DecideButtons note={note} />
          {note.decision === "do" && <><NextStep note={note} /><StepOut note={note} /></>}
          {note.decision && <button className="linkish" onClick={async () => { await editNote(db, note.id, { decision: undefined, decidedAt: undefined, parkUntil: undefined, doneAt: undefined }); requestSync() }}>Undo this</button>}
        </div>

        <button className="btn danger" onClick={remove}>Delete this idea</button>
      </div>
      {moving && <TopicPicker note={note} moving onDone={() => setMoving(false)} onUndo={() => setMoving(false)} />}
      {digging && <DigDeeper ideaId={note.id} title={displayTitle(note)} sub={known ? topicPath(topics, note.topicId) : undefined} runKey={researchKey(note.id)}
        load={() => savedResearch(researchKey(note.id))} run={() => runResearch(note.id)} blocked={blocked}
        onUseStep={async step => { await editNote(db, note.id, { nextStep: step }); requestSync() }} onClose={() => setDigging(false)} />}
    </div>
  );
}

// Why "Dig deeper" can't run right now, if it can't.
export function digBlocked(sync: { configured: boolean; signedIn: boolean }, ...notes: Note[]): string | undefined {
  if (!sync.configured || !sync.signedIn) return "Sign in to backup (in Settings) first: this runs on Twiceover's server.";
  if (!navigator.onLine) return "Digging deeper needs signal.";
  if (notes.some(n => n.status !== "transcribed" || !n.transcript)) return "This needs the idea written out first (it happens after it backs up).";
  return undefined;
}
