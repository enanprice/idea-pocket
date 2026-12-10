// Plays a note's recording, with a position bar. A note from another phone downloads its recording the first time.
import { useEffect, useRef, useState } from "react";
import type { Note } from "./db";
import { playableAudio } from "./audio";
import { downloadAudio } from "./cloud";

const clock = (ms: number) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` };

export default function Player({ note, compact }: { note: Note; compact?: boolean }) {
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
    <div className={"player" + (compact ? " compact" : "")}>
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
