// Straight after recording: "Where does this go?" Pick a topic, a subtopic inside one, make a new one, or leave the
// idea floating with no topic at all. The recording is already saved before this shows, so closing the app here loses nothing.
import { useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { addTopic, db, editNote, topicPath, type Note, type Topic } from "./db";
import { topicColours } from "./topicColors";
import { requestSync } from "./syncManager";
import { suggestTopic } from "./topicHint";
import { useSheet } from "./useSheet";

export const LAST_TOPIC = "pocket-last-topic";
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// `moving`: used from the Library to move an idea that already exists (no "saved", and the bottom link just cancels).
export default function TopicPicker({ note, heard, onDone, onUndo, moving }: { note: Note; heard?: string; onDone: (topicId: string | null) => void; onUndo: () => void; moving?: boolean }) {
  const hint = useRef<string | null | undefined>(undefined); // worked out once, with the first list, so nothing moves under your thumb
  const topics = useLiveQuery(async () => {
    const list = await db.topics.toArray();
    if (hint.current === undefined) {
      const all = await db.notes.toArray(), n = all.find(x => x.id === note.id) || note; // it may have been written out since
      hint.current = suggestTopic(heard || `${n.title || ""} ${n.transcript || ""}`, list, all, n.id);
    }
    return list;
  }, [], [] as Topic[]);
  const colours = useMemo(() => topicColours(topics), [topics]);
  const ref = useSheet<HTMLDivElement>(() => (moving ? onUndo() : onDone(note.topicId))); // Escape never deletes: the idea stays where it is
  const [q, setQ] = useState("");
  const [subFor, setSubFor] = useState<string | null>(null);
  const [subName, setSubName] = useState("");
  const last = localStorage.getItem(LAST_TOPIC);

  const lastMain = last ? topics.find(t => t.id === last)?.parentId || last : null; // the last topic you used goes first
  const mains = topics.filter(t => !t.parentId || !topics.some(p => p.id === t.parentId))
    .sort((a, b) => Number(b.id === lastMain) - Number(a.id === lastMain) || a.name.localeCompare(b.name));
  const subsOf = (id: string) => topics.filter(t => t.parentId === id).sort((a, b) => a.name.localeCompare(b.name));
  const f = fold(q.trim());
  const match = (t: Topic) => !f || fold(t.name).includes(f);
  const shown = mains.filter(m => match(m) || subsOf(m.id).some(match));
  const fits = !q.trim() && hint.current !== note.topicId ? topics.find(t => t.id === hint.current) : undefined;
  const exact = topics.some(t => fold(t.name) === f);

  const pick = async (id: string | null) => {
    if (id !== note.topicId) await editNote(db, note.id, { topicId: id });
    id ? localStorage.setItem(LAST_TOPIC, id) : localStorage.removeItem(LAST_TOPIC);
    requestSync(); onDone(id);
  };
  const create = async (name: string, parentId: string | null = null) => { if (name.trim()) await pick((await addTopic(db, name, parentId)).id) };
  const said = (heard || note.transcript || "").replace(/\s+/g, " ").trim();

  return createPortal(
    <div className="picker" ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="picker-h">
      <div className="picker-in">
        {!moving && <p className="picker-saved">Saved</p>}
        <h2 id="picker-h" className="picker-h">{moving ? "Move to…" : "Where does it go?"}</h2>
        {said && <p className="picker-said">“{said.length > 140 ? said.slice(0, 140) + "…" : said}”</p>}

        {fits && <button className="picker-main picker-hint" style={{ ["--c" as string]: colours.get(fits.id) }} onClick={() => pick(fits.id)}>
          <span className="dot" aria-hidden="true" />{topicPath(topics, fits.id)}<small>sounds like this one</small>
        </button>}

        <input className="field picker-q" type="search" enterKeyHint="done" placeholder={topics.length ? "Find or name a topic" : "Name a topic, e.g. Music"} value={q} onChange={e => setQ(e.target.value)}
          onKeyDown={e => { if (e.key !== "Enter" || !q.trim()) return;
            // Enter picks the topic you mean if there's only one it could be; it only makes a new one when nothing matches
            const same = topics.filter(t => fold(t.name) === f), like = same.length ? same : topics.filter(match);
            if (like.length === 1) pick(like[0].id); else if (!like.length) create(q) }} aria-label="Find or make a topic" />
        {q.trim() && !exact && <button className="picker-new" onClick={() => create(q)}>+ New topic “{q.trim()}”</button>}

        <ul className="picker-list">
          {shown.map(m => (
            <li key={m.id} className="picker-topic" style={{ ["--c" as string]: colours.get(m.id) }}>
              <div className="picker-row">
                <button className={"picker-main" + (note.topicId === m.id ? " on" : "")} onClick={() => pick(m.id)}>
                  <span className="dot" aria-hidden="true" />{m.name}
                  {m.id === lastMain && <small>last used</small>}
                </button>
                <button className="picker-addsub" aria-label={`New subtopic in ${m.name}`} onClick={() => { setSubFor(subFor === m.id ? null : m.id); setSubName("") }}>+ Subtopic</button>
              </div>
              {(subsOf(m.id).length > 0 || subFor === m.id) && (
                <div className="picker-subs">
                  {subsOf(m.id).filter(s => match(s) || match(m)).map(s => (
                    <button key={s.id} className={"picker-sub" + (note.topicId === s.id ? " on" : "")} style={{ ["--c" as string]: colours.get(s.id) }} onClick={() => pick(s.id)}>{s.name}</button>
                  ))}
                  {subFor === m.id && (
                    <form className="picker-subform" onSubmit={e => { e.preventDefault(); create(subName, m.id) }}>
                      <input className="field" autoFocus placeholder={`New subtopic in ${m.name}`} value={subName} onChange={e => setSubName(e.target.value)} maxLength={40} />
                      <button className="btn primary" disabled={!subName.trim()}>Add</button>
                    </form>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>

        <button className="picker-float" onClick={() => pick(null)}>
          <span className="float-dot" aria-hidden="true" />
          <span>No topic</span>
        </button>
        <button className="linkish picker-undo" onClick={onUndo}>{moving ? "Cancel" : note.noAudio ? "Delete this idea" : "Delete this recording"}</button>
      </div>
    </div>,
    document.body
  );
}
