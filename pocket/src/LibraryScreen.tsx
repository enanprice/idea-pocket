// The Library: every idea, kept on the phone and searchable with no signal.
// Two ways to look: by topic (folders that open, with subtopics inside, and ideas that expand to show what you added later),
// or by date. Typing in search shows matches from everywhere.
import { useEffect, useMemo, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db, deleteNote, deleteTopic, displayTitle, editNote, editTopic, isIdea, topicPath, type Note, type Topic, isResting } from "./db";
import { highlight, search, terms } from "./search";
import Player from "./Player";
import { DECISION_LABEL, DecideButtons, NextStep } from "./Decide";
import { AddOnButtons, AddOnList } from "./AddOns";
import { requestSync, useSyncState } from "./syncManager";
import { Echo, EchoMark, useEchoes } from "./Echo";
import { StepOut } from "./Reminders";
import TopicPicker from "./TopicPicker";
import DigDeeper from "./DigDeeper";
import { researchKey, runResearch, savedResearch } from "./research";
import { FLOATING, PALETTE, topicColours } from "./topicColors";

const PAGE = 100;
const clock = (ms: number) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` };
const dayKey = (t: number) => new Date(t).toDateString();
function dayLabel(t: number) {
  const d = new Date(t), now = new Date();
  const days = Math.round((new Date(now.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86400e3);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return d.toLocaleDateString(undefined, { weekday: "long" });
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) });
}
const time = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const FLOAT = "_float";

type View = "topics" | "recent";
type Ctx = { colours: Map<string, string>; topics: Topic[]; addOns: Map<string, number>; echoes: Map<string, Note[]>; ts: string[]; open: (id: string) => void };

export default function LibraryScreen() {
  const all = useLiveQuery(() => db.notes.orderBy("createdAt").reverse().toArray(), [], undefined);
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
  useEffect(() => { sessionStorage.setItem("pocket-lib-q", q); setLimit(PAGE) }, [q]);
  useEffect(() => { localStorage.setItem("pocket-lib-view", view) }, [view]);

  const known = useMemo(() => new Set(topics.map(t => t.id)), [topics]);
  const pathOf = useMemo(() => (id: string | null) => (id && known.has(id) ? topicPath(topics, id) : "No topic"), [topics, known]);
  const ts = terms(q);
  const hits = useMemo(() => (notes ? search(notes, q, pathOf, n => addOnText.get(n.id) || "") : []), [notes, q, pathOf, addOnText]);

  // Opening a note adds a history step, so the iPhone's swipe-back closes it instead of leaving the app.
  const open = (id: string) => { history.pushState({ pocketNote: id }, ""); setOpenId(id) };
  const close = () => { if (history.state?.pocketNote) history.back(); else setOpenId(null) };
  useEffect(() => { const onPop = () => setOpenId(history.state?.pocketNote ?? null); addEventListener("popstate", onPop); return () => removeEventListener("popstate", onPop) }, []);
  // Sent here from the web's "Open in Library".
  useEffect(() => { const id = sessionStorage.getItem("pocket-open-note"); if (id) { sessionStorage.removeItem("pocket-open-note"); open(id) } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const openNote = notes?.find(n => n.id === openId);
  useEffect(() => { if (openId && notes && !openNote) close() }, [openId, notes, openNote]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!notes) return <section className="lib" />;
  const ctx: Ctx = { colours, topics, addOns, echoes, ts, open };
  const searching = ts.length > 0;

  return (
    <section className="lib">
      <div className="lib-top">
        <h1>Library <span className="lib-n">{notes.length} idea{notes.length === 1 ? "" : "s"}</span></h1>
        <input className="field lib-q" type="search" enterKeyHint="search" placeholder="Search everything you've said or written" aria-label="Search your ideas" value={q} onChange={e => setQ(e.target.value)} />
        {!searching && notes.length > 0 && (
          <div className="seg" role="tablist" aria-label="Show">
            <button role="tab" aria-selected={view === "topics"} onClick={() => setView("topics")}>By topic</button>
            <button role="tab" aria-selected={view === "recent"} onClick={() => setView("recent")}>By date</button>
          </div>
        )}
      </div>

      <ImportedNote />

      {notes.length === 0 ? (
        <div className="lib-empty"><b>No ideas yet</b><p>Record one and it lands here, searchable even with no signal.</p></div>
      ) : searching ? (
        hits.length === 0 ? <div className="lib-empty"><b>Nothing matches “{q.trim()}”</b><p>Try fewer words, or the start of a word.</p></div> : <>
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
        <TopicTree notes={notes} ctx={ctx} onEdit={setEditing} />
      )}

      {openNote && <NoteSheet note={openNote} topics={topics} onClose={close} group={echoes.get(openNote.id)} />}
      {editing && <TopicSheet topic={editing} topics={topics} onClose={() => setEditing(null)} />}
    </section>
  );
}

// Topics as folders. Open/closed is remembered. Ideas with no topic float at the bottom.
const CLOSED = "pocket-lib-closed";
function TopicTree({ notes, ctx, onEdit }: { notes: Note[]; ctx: Ctx; onEdit: (t: Topic) => void }) {
  const [closed, setClosed] = useState<Set<string>>(() => { try { return new Set(JSON.parse(localStorage.getItem(CLOSED) || "[]")) } catch { return new Set() } });
  const toggle = (id: string) => setClosed(c => { const n = new Set(c); n.has(id) ? n.delete(id) : n.add(id); localStorage.setItem(CLOSED, JSON.stringify([...n])); return n });
  const { topics } = ctx;
  const known = new Set(topics.map(t => t.id));
  const by = new Map<string, Note[]>();
  for (const n of notes) { const k = n.topicId && known.has(n.topicId) ? n.topicId : FLOAT; by.set(k, [...(by.get(k) || []), n]) }
  const mains = topics.filter(t => !t.parentId || !known.has(t.parentId)).sort((a, b) => a.name.localeCompare(b.name));
  const subsOf = (id: string) => topics.filter(t => t.parentId === id).sort((a, b) => a.name.localeCompare(b.name));
  const total = (t: Topic) => (by.get(t.id)?.length || 0) + subsOf(t.id).reduce((s, x) => s + (by.get(x.id)?.length || 0), 0);
  const last = (t: Topic) => Math.max(0, ...(by.get(t.id) || []).map(n => n.createdAt), ...subsOf(t.id).flatMap(s => (by.get(s.id) || []).map(n => n.createdAt)));
  const floating = by.get(FLOAT) || [];

  const Head = ({ t, sub }: { t: Topic; sub?: boolean }) => {
    const n = sub ? by.get(t.id)?.length || 0 : total(t), subs = sub ? [] : subsOf(t.id), isOpen = !closed.has(t.id);
    return (
      <div className={"tree-head" + (sub ? " sub" : "")}>
        <button className="tree-toggle" aria-expanded={isOpen} onClick={() => toggle(t.id)}>
          <span className="tree-dot" aria-hidden="true" />
          <span className="tree-name">{t.name}</span>
          <span className="tree-meta">{n} idea{n === 1 ? "" : "s"}{subs.length ? ` · ${subs.length} subtopic${subs.length === 1 ? "" : "s"}` : ""}{!sub && last(t) ? ` · last ${dayLabel(last(t)).toLowerCase()}` : ""}</span>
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
      {mains.map(t => (
        <section key={t.id} className="tree-topic" style={{ ["--c" as string]: ctx.colours.get(t.id) }}>
          <Head t={t} />
          {!closed.has(t.id) && <div className="tree-body">
            {(by.get(t.id) || []).length > 0 && <ul className="lib-list">{by.get(t.id)!.map(n => <IdeaRow key={n.id} n={n} ctx={ctx} />)}</ul>}
            {subsOf(t.id).map(s => (
              <section key={s.id} className="tree-subtopic" style={{ ["--c" as string]: ctx.colours.get(s.id) }}>
                <Head t={s} sub />
                {!closed.has(s.id) && <ul className="lib-list">{(by.get(s.id) || []).map(n => <IdeaRow key={n.id} n={n} ctx={ctx} />)}
                  {!(by.get(s.id) || []).length && <li className="tree-none">Nothing here yet.</li>}</ul>}
              </section>
            ))}
            {total(t) === 0 && <p className="tree-none">Nothing here yet. Pick this topic after your next recording.</p>}
          </div>}
        </section>
      ))}
      {floating.length > 0 && (
        <section className="tree-topic floating" style={{ ["--c" as string]: FLOATING }}>
          <div className="tree-head">
            <button className="tree-toggle" aria-expanded={!closed.has(FLOAT)} onClick={() => toggle(FLOAT)}>
              <span className="tree-dot" aria-hidden="true" />
              <span className="tree-name">Floating</span>
              <span className="tree-meta">{floating.length} with no topic</span>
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
            {showPath && <span className="idea-path"><i />{known ? topicPath(ctx.topics, n.topicId) : "Floating"}</span>}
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
  const done = async () => { if (name.trim() && name !== live.name) await save({ name }); onClose() };
  const remove = async () => {
    const home = live.parentId ? topics.find(t => t.id === live.parentId) : undefined;
    if (!confirm(`Delete the topic “${live.name}”? Its ideas aren't deleted: ${home ? `they move up into “${home.name}”` : "they float with no topic"}${hasSubs ? ", and its subtopics become topics of their own" : ""}.`)) return;
    await deleteTopic(db, topic.id); requestSync(); onClose();
  };
  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-label={"Edit " + live.name} style={{ ["--c" as string]: current }}>
      <div className="sheet-in">
        <button className="sheet-back" onClick={done}>‹ Done</button>
        <h2 className="sheet-title">Edit topic</h2>
        <label className="form-label">Name<input className="field" value={name} maxLength={40} onChange={e => setName(e.target.value)} /></label>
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
        {live.parentId && <p className="muted small">Subtopics use a lighter shade of their main topic's colour.</p>}
        <button className="btn danger" onClick={remove}>Delete this topic</button>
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
function NoteSheet({ note, topics, onClose, group }: { note: Note; topics: Topic[]; onClose: () => void; group?: Note[] }) {
  const sync = useSyncState();
  const [renaming, setRenaming] = useState(false);
  const [moving, setMoving] = useState(false);
  const [digging, setDigging] = useState(false);
  const [draft, setDraft] = useState("");
  const status = note.status === "local" ? (sync.configured && sync.signedIn ? "Waiting to upload" : "Only on this phone")
    : note.status === "uploaded" ? (note.tError ? "Backed up · will be written out later" : "Backed up · writing it out…") : "Backed up";
  const when = new Date(note.createdAt).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.focus() }, [note.id]);
  const known = !!note.topicId && topics.some(t => t.id === note.topicId);
  const colour = known ? topicColours(topics).get(note.topicId!) : FLOATING;
  const blocked = digBlocked(sync, note);

  const saveName = async () => { await editNote(db, note.id, { title: draft }); setRenaming(false) };
  const remove = async () => {
    if (!confirm("Delete this idea? Its recording and everything added to it go too" + (note.status !== "local" ? ", here and on the server." : "."))) return;
    await deleteNote(db, note.id); onClose();
  };

  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-label={displayTitle(note)} ref={ref} tabIndex={-1} style={{ ["--c" as string]: colour }}>
      <div className="sheet-in">
        <button className="sheet-back" onClick={onClose}>‹ Library</button>
        <button className="sheet-path" onClick={() => setMoving(true)}><span className="tree-dot" aria-hidden="true" />{known ? topicPath(topics, note.topicId) : "Floating, no topic"}<small>change</small></button>
        {renaming ? (
          <form className="rename" onSubmit={e => { e.preventDefault(); saveName() }}>
            <input className="field" value={draft} onChange={e => setDraft(e.target.value)} maxLength={90} autoFocus aria-label="Title" />
            <div className="row"><button className="btn primary">Save</button><button type="button" className="btn" onClick={() => setRenaming(false)}>Cancel</button></div>
          </form>
        ) : (
          <h2 className="sheet-title">{displayTitle(note)} <button className="linkish small" onClick={() => { setDraft(note.title || ""); setRenaming(true) }}>Rename</button></h2>
        )}
        <p className="muted">{when}{!note.noAudio && ` · ${clock(note.durationMs)}`} · {status}</p>
        {note.recovered && <p className="muted small">Rescued after the app was cut off mid-recording.</p>}

        {!note.noAudio && <Player note={note} />}

        {note.transcript !== undefined && (
          <details className="said" open>
            <summary>What you said</summary>
            <p>{note.transcript || "Nothing heard."}</p>
            {note.wordsBy === "phone" && <p className="muted small">Written down by your iPhone while you spoke (free), so expect the odd wrong word.</p>}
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

        <button className="dig-open" onClick={() => setDigging(true)}>
          <span className="dig-open-icon" aria-hidden="true" />
          <span><b>Dig deeper</b><small>Research on the web: who does this already, real numbers, where it could go.</small></span>
        </button>

        <div className="sheet-decide">
          <p className="sheet-label">{note.decision ? <>Second look: <b className={"tag " + note.decision}>{DECISION_LABEL[note.decision]}</b>{note.decision === "park" && note.parkUntil ? ` · back ${new Date(note.parkUntil).toLocaleDateString(undefined, { day: "numeric", month: "short" })}` : ""}{note.doneAt ? " · first step done ✓" : ""}</> : isResting(note) ? "Resting: back in Look again a day after you said it (you can decide now if you like)" : "Not given its second look yet"}</p>
          <DecideButtons note={note} />
          {note.decision === "do" && <><NextStep note={note} /><StepOut note={note} /></>}
          {note.decision && <button className="linkish" onClick={async () => { await editNote(db, note.id, { decision: undefined, decidedAt: undefined, parkUntil: undefined, doneAt: undefined }); requestSync() }}>Undo the verdict (back to Look again)</button>}
        </div>

        <button className="btn danger" onClick={remove}>Delete this idea</button>
      </div>
      {moving && <TopicPicker note={note} moving onDone={() => setMoving(false)} onUndo={() => setMoving(false)} />}
      {digging && <DigDeeper title={displayTitle(note)} sub={known ? topicPath(topics, note.topicId) : undefined} runKey={researchKey(note.id)}
        load={() => savedResearch(researchKey(note.id))} run={() => runResearch(note.id)} blocked={blocked}
        onUseStep={async step => { await editNote(db, note.id, { nextStep: step }); requestSync() }} onClose={() => setDigging(false)} />}
    </div>
  );
}

// Why "Dig deeper" can't run right now, if it can't.
export function digBlocked(sync: { configured: boolean; signedIn: boolean }, ...notes: Note[]): string | undefined {
  if (!sync.configured || !sync.signedIn) return "Sign in to backup (in Settings) first: the research runs on Twiceover's server.";
  if (!navigator.onLine) return "Digging deeper needs signal.";
  if (notes.some(n => n.status !== "transcribed" || !n.transcript)) return "This needs the idea written out first (it happens after it backs up).";
  return undefined;
}
