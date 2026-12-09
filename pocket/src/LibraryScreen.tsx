// The Library: every idea, newest first, with search and topic filters. All of it works with no signal,
// because everything (titles and what you said) is kept on the phone.
import { useEffect, useMemo, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { addTopic, db, deleteNote, displayTitle, editNote, type Note } from "./db";
import { highlight, search, terms } from "./search";
import { playableAudio } from "./audio";
import { downloadAudio } from "./cloud";
import { useSyncState } from "./syncManager";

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

type Filter = "all" | "unsorted" | string;

export default function LibraryScreen() {
  const notes = useLiveQuery(() => db.notes.orderBy("createdAt").reverse().toArray(), [], undefined);
  const topics = useLiveQuery(() => db.topics.orderBy("name").toArray(), [], []);
  const [q, setQ] = useState(() => sessionStorage.getItem("pocket-lib-q") || "");
  const [filter, setFilter] = useState<Filter>(() => localStorage.getItem("pocket-lib-filter") || "all");
  const [limit, setLimit] = useState(PAGE);
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => { sessionStorage.setItem("pocket-lib-q", q); setLimit(PAGE) }, [q]);
  useEffect(() => { localStorage.setItem("pocket-lib-filter", filter); setLimit(PAGE) }, [filter]);
  // A filter for a topic that no longer exists falls back to All.
  useEffect(() => { if (filter !== "all" && filter !== "unsorted" && topics.length && !topics.some(t => t.id === filter)) setFilter("all") }, [topics, filter]);

  const topicName = useMemo(() => { const m = new Map(topics.map(t => [t.id, t.name])); return (id: string | null) => (id && m.get(id)) || "Unsorted" }, [topics]);
  const inFilter = (n: Note) => filter === "all" || (filter === "unsorted" ? !n.topicId || !topics.some(t => t.id === n.topicId) : n.topicId === filter);
  const ts = terms(q);
  const hits = useMemo(() => (notes ? search(notes.filter(inFilter), q, topicName) : []), [notes, q, filter, topicName]);
  const counts = useMemo(() => {
    const c = new Map<string, number>(); let unsorted = 0;
    for (const n of notes || []) { if (n.topicId && topics.some(t => t.id === n.topicId)) c.set(n.topicId, (c.get(n.topicId) || 0) + 1); else unsorted++ }
    return { c, unsorted };
  }, [notes, topics]);

  // Opening a note adds a history step, so the iPhone's swipe-back closes it instead of leaving the app.
  const open = (id: string) => { history.pushState({ pocketNote: id }, ""); setOpenId(id) };
  const close = () => { if (history.state?.pocketNote) history.back(); else setOpenId(null) };
  useEffect(() => { const onPop = () => setOpenId(history.state?.pocketNote ?? null); addEventListener("popstate", onPop); return () => removeEventListener("popstate", onPop) }, []);
  const openNote = notes?.find(n => n.id === openId);
  useEffect(() => { if (openId && notes && !openNote) close() }, [openId, notes, openNote]);

  if (!notes) return <section className="lib" />;
  const shown = hits.slice(0, limit);

  return (
    <section className="lib">
      <div className="lib-top">
        <h1>Library <span className="lib-n">{notes.length}</span></h1>
        <input className="field lib-q" type="search" enterKeyHint="search" placeholder="Search your ideas" aria-label="Search your ideas" value={q} onChange={e => setQ(e.target.value)} />
        <div className="chips" role="tablist" aria-label="Topics">
          <Chip on={filter === "all"} onClick={() => setFilter("all")} label="All" n={notes.length} />
          {topics.map(t => <Chip key={t.id} on={filter === t.id} onClick={() => setFilter(t.id)} label={t.name} n={counts.c.get(t.id) || 0} />)}
          {counts.unsorted > 0 && topics.length > 0 && <Chip on={filter === "unsorted"} onClick={() => setFilter("unsorted")} label="Unsorted" n={counts.unsorted} />}
        </div>
      </div>

      <ImportedNote />

      {notes.length === 0 ? (
        <div className="lib-empty"><b>No ideas yet</b><p>Record one and it lands here, searchable even with no signal.</p></div>
      ) : hits.length === 0 ? (
        <div className="lib-empty"><b>Nothing matches{q.trim() ? ` “${q.trim()}”` : ""}</b><p>{filter !== "all" ? "Try All topics, or fewer words." : "Try fewer words, or the start of a word."}</p></div>
      ) : (
        <>
          {ts.length > 0 && <p className="lib-count">{hits.length} match{hits.length === 1 ? "" : "es"}</p>}
          <ul className="lib-list">
            {shown.map((h, i) => {
              const n = h.note, newDay = !ts.length && (i === 0 || dayKey(shown[i - 1].note.createdAt) !== dayKey(n.createdAt));
              return [
                newDay && <li key={"d" + n.id} className="lib-day">{dayLabel(n.createdAt)}</li>,
                <li key={n.id}>
                  <button className="lib-item" onClick={() => open(n.id)}>
                    <span className="lib-title">{highlight(displayTitle(n), ts).map((p, k) => p.hit ? <mark key={k}>{p.text}</mark> : p.text)}</span>
                    {h.snippet && <span className="lib-snip">{highlight(h.snippet, ts).map((p, k) => p.hit ? <mark key={k}>{p.text}</mark> : p.text)}</span>}
                    <span className="lib-meta">
                      {ts.length ? dayLabel(n.createdAt) + " · " : ""}{time(n.createdAt)}
                      {!n.noAudio && ` · ${clock(n.durationMs)}`}
                      {filter === "all" && ` · ${topicName(n.topicId)}`}
                      {n.status === "local" && <span className="pip wait" title="Not backed up yet" />}
                    </span>
                  </button>
                </li>
              ];
            })}
          </ul>
          {hits.length > limit && <button className="btn lib-more" onClick={() => setLimit(l => l + PAGE)}>Show more ({hits.length - limit} left)</button>}
        </>
      )}

      {openNote && <NoteSheet note={openNote} topics={topics} onClose={close} />}
    </section>
  );
}

function Chip({ on, onClick, label, n }: { on: boolean; onClick: () => void; label: string; n: number }) {
  return <button className="chip" role="tab" aria-selected={on} onClick={onClick}>{label} <span>{n}</span></button>;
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

// The full view of one note: play it, read what you said, rename, move, delete.
function NoteSheet({ note, topics, onClose }: { note: Note; topics: { id: string; name: string }[]; onClose: () => void }) {
  const sync = useSyncState();
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState("");
  const status = note.status === "local" ? (sync.configured && sync.signedIn ? "Waiting to upload" : "Only on this phone")
    : note.status === "uploaded" ? (note.tError ? "Backed up · will be written out later" : "Backed up · writing it out…") : "Backed up";
  const when = new Date(note.createdAt).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.focus() }, [note.id]);

  const move = async (v: string) => {
    if (v !== "__new") return editNote(db, note.id, { topicId: v || null });
    const name = prompt("Name the new topic (e.g. Business, Music)")?.trim();
    if (name) await editNote(db, note.id, { topicId: (await addTopic(db, name)).id });
  };
  const saveName = async () => { await editNote(db, note.id, { title: draft }); setRenaming(false) };
  const remove = async () => {
    if (!confirm("Delete this idea? Its recording goes too" + (note.status !== "local" ? ", here and on the server." : "."))) return;
    await deleteNote(db, note.id); onClose();
  };

  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-label={displayTitle(note)} ref={ref} tabIndex={-1}>
      <div className="sheet-in">
        <button className="sheet-back" onClick={onClose}>‹ Library</button>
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
          <details className="said">
            <summary>What you said</summary>
            <p>{note.transcript || "Nothing heard."}</p>
          </details>
        )}

        {(note.idea || note.why || note.nextStep) && (
          <div className="old-sum">
            <p className="muted small">From the old Idea Pocket</p>
            {note.idea && <p>{note.idea}</p>}
            {note.why && <p><b>Why:</b> {note.why}</p>}
            {note.nextStep && <p><b>Next:</b> {note.nextStep}</p>}
          </div>
        )}

        <label className="sheet-topic">
          <span>Topic</span>
          <select value={note.topicId && topics.some(t => t.id === note.topicId) ? note.topicId : ""} onChange={e => move(e.target.value)}>
            <option value="">Unsorted</option>
            {topics.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            <option value="__new">+ New topic…</option>
          </select>
        </label>

        <button className="btn danger" onClick={remove}>Delete this idea</button>
      </div>
    </div>
  );
}

function Player({ note }: { note: Note }) {
  const [state, setState] = useState<"idle" | "loading" | "playing" | "paused">("idle");
  const [pos, setPos] = useState(0);
  const [err, setErr] = useState("");
  const a = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => { a.current?.pause(); if (a.current?.src) URL.revokeObjectURL(a.current.src) }, [note.id]);
  const total = note.durationMs / 1000 || a.current?.duration || 0;
  const toggle = async () => {
    setErr("");
    if (state === "playing") { a.current?.pause(); return }
    if (!a.current) {
      setState("loading");
      try {
        const blob = await playableAudio(note, downloadAudio);
        const el = new Audio(URL.createObjectURL(blob));
        el.ontimeupdate = () => setPos(el.currentTime);
        el.onplay = () => setState("playing"); el.onpause = () => setState("paused"); el.onended = () => { setState("paused"); setPos(0) };
        a.current = el;
      } catch (e) { setErr((e as Error)?.message || String(e)); setState("idle"); return }
    }
    if (a.current.ended) a.current.currentTime = 0;
    await a.current.play().catch(e => { setErr((e as Error)?.message || "Couldn't play it."); setState("paused") });
  };
  const seek = (v: number) => { if (a.current) { a.current.currentTime = v; setPos(v) } };
  return (
    <div className="player">
      <button className="play-btn" onClick={toggle} aria-label={state === "playing" ? "Pause" : "Play"} disabled={state === "loading"}>
        {state === "playing"
          ? <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
          : <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>}
      </button>
      <input type="range" min={0} max={total || 1} step={0.1} value={Math.min(pos, total || 1)} onChange={e => seek(Number(e.target.value))} aria-label="Position" disabled={!a.current} />
      <span className="player-t">{state === "loading" ? "Loading…" : `${clock(pos * 1000)} / ${clock(total * 1000)}`}</span>
      {err && <p className="warn-box player-err">{err}</p>}
    </div>
  );
}
