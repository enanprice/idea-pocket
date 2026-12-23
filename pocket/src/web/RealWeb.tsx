// The Cosmic Web tab, drawn from your own ideas. Loaded only when you open the tab (the 3D part is big).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db, displayTitle, LANDING, topicPath } from "../db";
import { useEchoes } from "../Echo";
import { digBlocked } from "../LibraryScreen";
import { researchKey, runResearch, savedResearch } from "../research";
import { importanceOf, setImportance } from "../MoonSize";
import { useAi, useSyncState } from "../syncManager";
import CosmicWeb, { type DigTarget } from "./CosmicWeb";
import { buildWeb } from "./fromNotes";

export const OPEN_NOTE = "pocket-open-note"; // the Library opens this idea when it next shows

export default function RealWeb({ active = true }: { active?: boolean }) {
  const echoes = useEchoes();
  const ai = useAi(), sync = useSyncState();
  const src = useLiveQuery(async () => ({ notes: await db.notes.toArray(), topics: await db.topics.toArray(), links: await db.links.toArray() }), []);
  const built = useMemo(() => (src ? buildWeb(src.notes, src.topics, src.links, echoes) : null), [src, echoes]);
  // Only hand the scene a new web when something it draws changed; otherwise every sync would reset the view.
  const sig = built ? JSON.stringify(built) : "";
  const fresh = useMemo(() => built, [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  // While the tab is hidden the scene keeps what it had: rebuilding it then would stutter the screen you're on.
  const kept = useRef(fresh);
  // An idea you've just saved flies in. While it does, later changes wait, or they'd redraw the web under it.
  const [landing, setLanding] = useState<string | null>(null);
  useEffect(() => { if (active) setLanding(localStorage.getItem(LANDING)) }, [active]);
  const landed = useCallback(() => { localStorage.removeItem(LANDING); setLanding(null) }, []);
  if (!kept.current || (active && !(landing && kept.current.ideas.some(i => i.id === landing)))) kept.current = fresh;
  const data = kept.current;
  // Kept apart from the rest, so choosing a size grows the moon instead of redrawing the web.
  const sizes = useMemo(() => new Map((src?.notes || []).filter(n => !n.replyTo).map(n => [n.id, importanceOf(echoes.get(n.id) || [n])])), [src, echoes]);
  if (!data || !src) return <p className="web-loading">Opening your web…</p>;

  const dig = (ids: string[]): DigTarget => {
    const notes = ids.map(id => src.notes.find(n => n.id === id)!).filter(Boolean);
    const [a, b] = notes, key = researchKey(a.id, b?.id);
    return {
      ideaId: b ? undefined : a.id, title: notes.map(displayTitle).join(" + "), sub: b ? "Two linked ideas, researched together" : a.topicId ? topicPath(src.topics, a.topicId) : undefined,
      runKey: key, load: () => savedResearch(key), run: () => runResearch(a.id, b?.id), blocked: digBlocked(sync, ...notes)
    };
  };
  const open = (id: string) => { sessionStorage.setItem(OPEN_NOTE, id); dispatchEvent(new CustomEvent("pocket-tab", { detail: "library" })) };
  return <CosmicWeb data={data} dig={ai ? dig : undefined} onOpen={open} active={active} landing={landing} onLanded={landed}
    sizes={sizes} onSize={(id, v) => { const n = src.notes.find(x => x.id === id); if (n) setImportance(echoes.get(id) || [n], v) }} />;
}
