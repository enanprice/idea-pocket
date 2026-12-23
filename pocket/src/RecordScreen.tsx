// The Record screen: one big button. Tap to start, tap again to save to this phone. Works with no signal.
// As soon as it's saved, "Where does this go?" asks for a topic (or none: the idea floats on its own).
import { Echo, useEchoes } from "./Echo";
import { useEffect, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { addWritten, countWaiting, db, editNote, LANDING, saveRecording, topicPath, type Note } from "./db";
import TopicPicker from "./TopicPicker";
import { suggestTopic } from "./topicHint";
import { deleteWithUndo, say } from "./Undo";
import { type Finished, MAX_MS, micErrorMessage, VoiceRecorder, WARN_MS } from "./recorder";
import { LiveWords, phoneWordsOn, speechAvailable } from "./speech";
import { compareLocally } from "./recurrence";
import { AI_OFF } from "./sync";
import { requestSync, useSyncState } from "./syncManager";

type Phase = "idle" | "starting" | "recording" | "saving";
const clock = (ms: number) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` };

const DRAFT = "pocket-writing"; // what you're typing, kept until you save or cancel

export default function RecordScreen({ rescued, onSeen }: { rescued: number; onSeen: () => void }) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [ms, setMs] = useState(0);
  const btn = useRef<HTMLButtonElement>(null), setLevel = (v: number) => btn.current?.style.setProperty("--lvl", v.toFixed(3)); // straight to the button: redrawing the screen for it would stutter
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<Note | null>(null);
  const [picking, setPicking] = useState<{ note: Note; heard: string } | null>(null);
  const rec = useRef<VoiceRecorder | null>(null);
  const live = useRef<LiveWords | null>(null);
  const [heard, setHeard] = useState("");
  const finishing = useRef(false);
  const here = useRef(true);
  const [unsaved, setUnsaved] = useState<{ f: Finished; words: string } | null>(null); // couldn't be stored: held here so it isn't lost
  const [writing, setWriting] = useState(() => !!localStorage.getItem(DRAFT)); // typing instead of talking: for places where saying it out loud is awkward
  const [text, setTextOnly] = useState(() => localStorage.getItem(DRAFT) || "");
  const setText = (t: string) => { setTextOnly(t); try { t ? localStorage.setItem(DRAFT, t) : localStorage.removeItem(DRAFT) } catch { /* full: it's still on screen */ } };

  const topics = useLiveQuery(() => db.topics.toArray(), [], []);
  const count = useLiveQuery(() => db.notes.filter(n => !n.replyTo).count(), []); // ideas, not voice replies
  const waiting = useLiveQuery(() => countWaiting(db), [], 0);
  const sync = useSyncState();
  const topicName = (id: string | null) => (id && topics.some(t => t.id === id) ? topicPath(topics, id) : "No topic");

  // On open: rescue any recording that was cut off last time.

  const finish = async () => {
    const r = rec.current; if (!r || finishing.current) return;
    finishing.current = true; setPhase("saving");
    let f: Finished | undefined, words = "";
    try {
      f = await r.stop();
      words = await live.current?.finish().catch(() => "") ?? "";
      await keep(f, words);
      if (!here.current) say("Recording saved in your Library");
      // Ask the phone not to clear Twiceover's storage when space runs low. Safari may say no; it's still saved.
      navigator.storage?.persist?.().catch(() => {});
    } catch (e) {
      if (f) { setUnsaved({ f, words }); setError("This phone has no room to save that recording. It's still here for now: don't close the app. Free some space and try again, or send the recording somewhere safe.") }
      else setError("Couldn't save that one: " + ((e as Error)?.message || e));
    } finally { rec.current = null; live.current = null; finishing.current = false; setPhase("idle"); setLevel(0); setHeard("") }
  };

  const keep = async (f: Finished, words: string) => {
    const note = await saveRecording(db, { ...f, topicId: null, words });
    setUnsaved(null); setError(""); setSaved(note); setPicking({ note, heard: words });
    requestSync(); // upload it now if there's signal
    compareLocally(db).catch(() => {}); // free repeat-spotting, no signal needed
  };
  const sendAway = async (f: Finished) => {
    const file = new File([f.blob], `Twiceover recording.${/mp4/.test(f.mime) ? "m4a" : "webm"}`, { type: f.mime.split(";")[0] });
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }).catch(() => {}); return }
    const url = URL.createObjectURL(file); Object.assign(document.createElement("a"), { href: url, download: file.name }).click(); setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const start = async () => {
    if (unsaved && !confirm("Your last recording isn't saved yet. Record a new one and lose it?")) return;
    setUnsaved(null); setError(""); setSaved(null); setPicking(null); onSeen(); setMs(0); setPhase("starting");
    const r = new VoiceRecorder(db, null, { onTick: setMs, onLevel: setLevel, onLimit: () => finish(), onCut: () => finish(),
      onNoRoom: () => setError("This phone is almost out of space, so this recording has no safety copy. Save it soon.") });
    try {
      await r.start(); if (!here.current) { await r.cancel(); return } // left before the mic was ready
      rec.current = r; setPhase("recording");
      // Free writing-out, started only once the recording is safely running, so it can never stop a recording happening.
      if (phoneWordsOn() && speechAvailable()) { const w = new LiveWords(setHeard); if (w.start()) live.current = w }
    }
    catch (e) { setError(micErrorMessage(e)); setPhase("idle"); await r.cancel().catch(() => {}) }
  };

  const saveWritten = async () => {
    if (!text.trim() || finishing.current) return;
    finishing.current = true; let note: Note;
    try { note = await addWritten(db, null, text) }
    catch { setError("Couldn't save that: this phone may be out of space. Your words are still here."); return }
    finally { finishing.current = false }
    setText(""); setWriting(false); setError(""); onSeen();
    setSaved(note); setPicking({ note, heard: note.transcript || "" });
    requestSync(); compareLocally(db).catch(() => {});
  };

  const cancel = async () => { if (ms > 3000 && !confirm("Throw this recording away?")) return; const r = rec.current; rec.current = null; live.current?.cancel(); live.current = null; setHeard(""); await r?.cancel(); setPhase("idle"); setLevel(0); setMs(0) };

  // iPhones cut the mic when you leave the app, so save what you've got the moment that happens.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === "hidden" && rec.current) finish() };
    document.addEventListener("visibilitychange", onHide); addEventListener("pagehide", onHide);
    return () => { document.removeEventListener("visibilitychange", onHide); removeEventListener("pagehide", onHide) };
  });

  // Leaving this screen mid-recording saves it too, and lets go of the mic.
  const finishNow = useRef(finish); finishNow.current = finish;
  useEffect(() => { here.current = true; return () => { here.current = false; if (rec.current) finishNow.current() } }, []);

  const recording = phase === "recording", busy = phase === "starting" || phase === "saving";
  const left = MAX_MS - ms;
  const label = phase === "starting" ? "Starting…" : phase === "saving" ? "Saving…"
    : recording ? (ms >= WARN_MS ? `${clock(ms)} · ${Math.ceil(left / 1000)}s left` : `${clock(ms)} · tap to save`) : "Tap to record";

  return (
    <section className="rec">
      {writing ? (
        <form className="rec-main rec-write" onSubmit={e => { e.preventDefault(); saveWritten() }}>
          <textarea className="field" rows={5} autoFocus maxLength={4000} placeholder="Write your idea" aria-label="Write your idea" value={text} onChange={e => setText(e.target.value)} />
          {text.length > 3500 && <p className="muted small">{text.length >= 4000 ? "That's the most one idea can hold (4,000 letters). Anything past it isn't kept." : `${4000 - text.length} letters left`}</p>}
          <div className="row"><button className="btn primary" disabled={!text.trim()}>Save</button><button type="button" className="linkish" onClick={() => { if (text.trim().length > 20 && !confirm("Throw these words away?")) return; setWriting(false); setText("") }}>Cancel</button></div>
        </form>
      ) : <div className="rec-main">
        <button
          className={"rec-btn" + (recording ? " on" : "")}
          ref={btn}
          onClick={recording ? finish : start}
          disabled={busy}
          aria-label={recording ? "Stop and save" : "Record an idea"}
        >
          <span className="rec-light" aria-hidden="true" />
          {recording
            ? <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor" /></svg>
            : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6" /></svg>}
        </button>
        <p className={"rec-label" + (recording && ms >= WARN_MS ? " warn" : "")} aria-live="polite">{label}</p>
        {recording && live.current && <p className="rec-heard" aria-live="off">{heard ? heard.slice(-120) : "Listening…"}</p>}
        {recording && <button className="rec-cancel" onClick={cancel}>Cancel this one</button>}
        {phase === "idle" && <button className="rec-cancel" onClick={() => { setSaved(null); setWriting(true) }}>or write it</button>}
      </div>}

      <div className="rec-foot">
        {error && <p className="rec-error" role="alert">{error}</p>}
        {unsaved && <div className="row"><button className="btn primary" onClick={() => keep(unsaved.f, unsaved.words).catch(() => setError("Still no room. Free some space, or send the recording somewhere safe."))}>Try again</button><button className="btn" onClick={() => sendAway(unsaved.f)}>Send it somewhere</button></div>}
        {rescued > 0 && <p className="rec-rescued">Rescued {rescued} recording{rescued > 1 ? "s" : ""} that got cut off last time. {rescued > 1 ? "They're" : "It's"} saved.</p>}
        {saved && !recording && !picking && <SavedCard note={saved} topic={topicName(saved.topicId)} onMove={() => setPicking({ note: saved, heard: "" })} onPut={async id => { await editNote(db, saved.id, { topicId: id }); setSaved({ ...saved, topicId: id }); requestSync() }} onDelete={async () => { await deleteWithUndo(saved.id); setSaved(null) }} />}
        {count === 0 && phase === "idle" && !error && <p className="rec-intro">Say an idea before you lose it. Tomorrow it comes back, so you can decide with a clear head.</p>}
        <p className="rec-count">
          {!count ? "" : `${count} idea${count > 1 ? "s" : ""}`}
          {!!count && sync.configured && sync.signedIn && (waiting ? ` · ${waiting} waiting to upload` : " · all backed up")}
        </p>
      </div>
      {picking && <TopicPicker note={picking.note} heard={picking.heard} onDone={id => { localStorage.setItem(LANDING, picking.note.id); setSaved(s => (s ? { ...s, topicId: id } : s)); setPicking(null) }} onUndo={async () => { await deleteWithUndo(picking.note.id); setSaved(null); setPicking(null) }} />}
    </section>
  );
}

// "Saved on this phone", with a play button so you can check it really kept your voice.
function SavedCard({ note, topic, onDelete, onMove, onPut }: { note: Note; topic: string; onDelete: () => void; onMove: () => void; onPut: (topicId: string) => void }) {
  const [playing, setPlaying] = useState(false);
  const live = useLiveQuery(() => db.notes.get(note.id), [note.id]);
  // You were asked for a topic before there were any words to go on. Now that they've arrived, offer the one that fits.
  const late = !note.transcript && !note.topicId ? live?.transcript : "";
  const fits = useLiveQuery(async () => {
    if (!late) return null;
    const topics = await db.topics.toArray(), id = suggestTopic(`${live?.title || ""} ${late}`, topics, await db.notes.toArray(), note.id);
    return id ? { id, name: topicPath(topics, id) } : null;
  }, [late, note.id]);
  const sync = useSyncState();
  const group = useEchoes().get(note.id); // appears a moment after it's written out, if you've said it before
  const where = !live || live.status === "local" ? (sync.configured && sync.signedIn ? (sync.running ? "uploading…" : "waiting to upload") : live?.title ? "only on this phone" : "")
    : live.status === "uploaded" ? (live.tError === AI_OFF ? "backed up ✓ · audio only" : live.tError ? "backed up ✓ · will write it out later" : "backed up ✓ · writing it out…")
    : "backed up ✓";
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => { audio.current?.pause(); if (audio.current?.src) URL.revokeObjectURL(audio.current.src) }, []);
  const toggle = async () => {
    if (playing) { audio.current?.pause(); return }
    if (!audio.current) {
      const row = await db.audio.get(note.id); if (!row) return;
      const a = new Audio(URL.createObjectURL(row.blob));
      a.onended = a.onpause = () => setPlaying(false); a.onplay = () => setPlaying(true);
      audio.current = a;
    }
    audio.current.currentTime = audio.current.ended ? 0 : audio.current.currentTime;
    await audio.current.play().catch(() => setPlaying(false));
  };
  return (
    <div className="saved" role="status">
      {/* Once the server has written it out, the title takes the place of "Saved on this phone". */}
      <p className="saved-head"><span className="tick" aria-hidden="true">✓</span> {live?.title || "Saved on this phone"}</p>
      <p className="saved-meta">{note.noAudio ? "written" : clock(note.durationMs)} · <button className="saved-topic" onClick={onMove}>{topic}</button> · {where && <>{where} · </>}back tomorrow</p>
      {fits && !note.topicId && <div className="saved-row"><button onClick={() => onPut(fits.id)}>Put it in {fits.name}</button></div>}
      <div className="saved-row">
        {!note.noAudio && <button className="play" onClick={toggle}>{playing ? "Pause" : "Play it back"}</button>}
        <button className="play" onClick={() => dispatchEvent(new CustomEvent("pocket-tab", { detail: "web" }))}>Watch it land</button>
        <button className="undo" onClick={onDelete}>Delete</button>
      </div>
      {live && group && <Echo note={live} group={group} compact />}
      {(live?.status === "transcribed" || live?.transcript) && (
        <details className="said">
          <summary>{note.noAudio ? "What you wrote" : "What you said"}</summary>
          <p>{live.transcript || "Nothing heard."}</p>
        </details>
      )}
    </div>
  );
}
