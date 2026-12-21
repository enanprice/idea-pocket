// The Record screen: one big button. Tap to start, tap again to save to this phone. Works with no signal.
// As soon as it's saved, "Where does this go?" asks for a topic (or none: the idea floats on its own).
import { Echo, useEchoes } from "./Echo";
import { useEffect, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { addWritten, db, deleteNote, recoverDrafts, saveRecording, topicPath, type Note } from "./db";
import TopicPicker from "./TopicPicker";
import { MAX_MS, micErrorMessage, VoiceRecorder, WARN_MS } from "./recorder";
import { LiveWords, phoneWordsOn, speechAvailable } from "./speech";
import { compareLocally } from "./recurrence";
import { AI_OFF } from "./sync";
import { requestSync, useSyncState } from "./syncManager";

type Phase = "idle" | "starting" | "recording" | "saving";
const clock = (ms: number) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` };

export default function RecordScreen() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [ms, setMs] = useState(0);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<Note | null>(null);
  const [rescued, setRescued] = useState(0);
  const [picking, setPicking] = useState<{ note: Note; heard: string } | null>(null);
  const rec = useRef<VoiceRecorder | null>(null);
  const live = useRef<LiveWords | null>(null);
  const [heard, setHeard] = useState("");
  const finishing = useRef(false);
  const [writing, setWriting] = useState(false); // typing instead of talking: for places where saying it out loud is awkward
  const [text, setText] = useState("");

  const topics = useLiveQuery(() => db.topics.toArray(), [], []);
  const count = useLiveQuery(() => db.notes.filter(n => !n.replyTo).count(), [], 0); // ideas, not voice replies
  const waiting = useLiveQuery(() => db.notes.where("status").equals("local").count(), [], 0);
  const sync = useSyncState();
  const topicName = (id: string | null) => (id && topics.some(t => t.id === id) ? topicPath(topics, id) : "No topic · floating");

  // On open: rescue any recording that was cut off last time.
  useEffect(() => { recoverDrafts(db).then(n => n.length && setRescued(n.length)).catch(() => {}) }, []);

  const finish = async () => {
    const r = rec.current; if (!r || finishing.current) return;
    finishing.current = true; setPhase("saving");
    try {
      const f = await r.stop();
      const words = await live.current?.finish().catch(() => "") ?? "";
      const note = await saveRecording(db, { ...f, topicId: null, words });
      setSaved(note); setPicking({ note, heard: words });
      requestSync(); // upload it now if there's signal
      compareLocally(db).catch(() => {}); // free repeat-spotting, no signal needed
      // Ask the phone not to clear Twiceover's storage when space runs low. Safari may say no; it's still saved.
      navigator.storage?.persist?.().catch(() => {});
    } catch (e) {
      setError("Couldn't save that one: " + ((e as Error)?.message || e) + ". If the app is reopened, Twiceover will try to rescue it.");
    } finally { rec.current = null; live.current = null; finishing.current = false; setPhase("idle"); setLevel(0); setHeard("") }
  };

  const start = async () => {
    setError(""); setSaved(null); setPicking(null); setRescued(0); setMs(0); setPhase("starting");
    const r = new VoiceRecorder(db, null, { onTick: setMs, onLevel: setLevel, onLimit: () => finish() });
    try {
      await r.start(); rec.current = r; setPhase("recording");
      // Free writing-out, started only once the recording is safely running, so it can never stop a recording happening.
      if (phoneWordsOn() && speechAvailable()) { const w = new LiveWords(setHeard); if (w.start()) live.current = w }
    }
    catch (e) { setError(micErrorMessage(e)); setPhase("idle"); await r.cancel().catch(() => {}) }
  };

  const saveWritten = async () => {
    if (!text.trim()) return;
    const note = await addWritten(db, null, text);
    setText(""); setWriting(false); setError(""); setRescued(0);
    setSaved(note); setPicking({ note, heard: note.transcript || "" });
    requestSync(); compareLocally(db).catch(() => {});
  };

  const cancel = async () => { const r = rec.current; rec.current = null; live.current?.cancel(); live.current = null; setHeard(""); await r?.cancel(); setPhase("idle"); setLevel(0); setMs(0) };

  // iPhones cut the mic when you leave the app, so save what you've got the moment that happens.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === "hidden" && rec.current) finish() };
    document.addEventListener("visibilitychange", onHide); addEventListener("pagehide", onHide);
    return () => { document.removeEventListener("visibilitychange", onHide); removeEventListener("pagehide", onHide) };
  });

  const recording = phase === "recording", busy = phase === "starting" || phase === "saving";
  const left = MAX_MS - ms;
  const label = phase === "starting" ? "Starting…" : phase === "saving" ? "Saving…"
    : recording ? (ms >= WARN_MS ? `${clock(ms)} · ${Math.ceil(left / 1000)}s left` : `${clock(ms)} · tap to save`) : "Tap to record";

  return (
    <section className="rec">
      {writing ? (
        <form className="rec-main rec-write" onSubmit={e => { e.preventDefault(); saveWritten() }}>
          <textarea className="field" rows={5} autoFocus maxLength={4000} placeholder="Write your idea" aria-label="Write your idea" value={text} onChange={e => setText(e.target.value)} />
          <div className="row"><button className="btn primary" disabled={!text.trim()}>Save</button><button type="button" className="linkish" onClick={() => { setWriting(false); setText("") }}>Cancel</button></div>
        </form>
      ) : <div className="rec-main">
        <button
          className={"rec-btn" + (recording ? " on" : "")}
          style={{ ["--lvl" as string]: level.toFixed(3) }}
          onClick={recording ? finish : start}
          disabled={busy}
          aria-label={recording ? "Stop and save" : "Record an idea"}
        >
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
        {rescued > 0 && <p className="rec-rescued">Rescued {rescued} recording{rescued > 1 ? "s" : ""} that got cut off last time. {rescued > 1 ? "They're" : "It's"} saved.</p>}
        {saved && !recording && !picking && <SavedCard note={saved} topic={topicName(saved.topicId)} onMove={() => setPicking({ note: saved, heard: "" })} onUndo={async () => { await deleteNote(db, saved.id); setSaved(null) }} />}
        <p className="rec-count">
          {count === 0 ? "No ideas yet" : `${count} idea${count > 1 ? "s" : ""}`}
          {count > 0 && sync.configured && sync.signedIn && (waiting ? ` · ${waiting} waiting to upload` : " · all backed up")}
        </p>
      </div>
      {picking && <TopicPicker note={picking.note} heard={picking.heard} onDone={id => { setSaved(s => (s ? { ...s, topicId: id } : s)); setPicking(null) }} onUndo={async () => { await deleteNote(db, picking.note.id); setSaved(null); setPicking(null) }} />}
    </section>
  );
}

// "Saved on this phone", with a play button so you can check it really kept your voice.
function SavedCard({ note, topic, onUndo, onMove }: { note: Note; topic: string; onUndo: () => void; onMove: () => void }) {
  const [playing, setPlaying] = useState(false);
  const live = useLiveQuery(() => db.notes.get(note.id), [note.id]);
  const sync = useSyncState();
  const group = useEchoes().get(note.id); // appears a moment after it's written out, if you've said it before
  const where = !live || live.status === "local" ? (sync.configured && sync.signedIn ? (sync.running ? "uploading…" : "waiting to upload") : "only on this phone")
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
      <p className="saved-meta">{note.noAudio ? "written" : clock(note.durationMs)} · <button className="saved-topic" onClick={onMove}>{topic}</button> · {where} · back tomorrow</p>
      <div className="saved-row">
        {!note.noAudio && <button className="play" onClick={toggle}>{playing ? "Pause" : "Play it back"}</button>}
        <button className="undo" onClick={onUndo}>Undo</button>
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
