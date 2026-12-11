// The Cosmic Web tab, drawn from your own ideas. Loaded only when you open the tab (the 3D part is big).
import { useMemo } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db, displayTitle, topicPath } from "../db";
import { useEchoes } from "../Echo";
import { digBlocked } from "../LibraryScreen";
import { researchKey, runResearch, savedResearch } from "../research";
import { useSyncState } from "../syncManager";
import CosmicWeb, { type DigTarget } from "./CosmicWeb";
import { buildWeb } from "./fromNotes";

export const OPEN_NOTE = "pocket-open-note"; // the Library opens this idea when it next shows

export default function RealWeb() {
  const echoes = useEchoes();
  const sync = useSyncState();
  const src = useLiveQuery(async () => ({ notes: await db.notes.toArray(), topics: await db.topics.toArray(), links: await db.links.toArray() }), []);
  const built = useMemo(() => (src ? buildWeb(src.notes, src.topics, src.links, echoes) : null), [src, echoes]);
  // Only hand the scene a new web when something it draws changed; otherwise every sync would reset the view.
  const sig = built ? JSON.stringify(built) : "";
  const data = useMemo(() => built, [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data || !src) return <p className="web-loading">Opening your web…</p>;

  const dig = (ids: string[]): DigTarget => {
    const notes = ids.map(id => src.notes.find(n => n.id === id)!).filter(Boolean);
    const [a, b] = notes, key = researchKey(a.id, b?.id);
    return {
      title: notes.map(displayTitle).join(" + "), sub: b ? "Two linked ideas, researched together" : a.topicId ? topicPath(src.topics, a.topicId) : undefined,
      runKey: key, load: () => savedResearch(key), run: () => runResearch(a.id, b?.id), blocked: digBlocked(sync, ...notes)
    };
  };
  const open = (id: string) => { sessionStorage.setItem(OPEN_NOTE, id); dispatchEvent(new CustomEvent("pocket-tab", { detail: "library" })) };
  return <CosmicWeb data={data} dig={dig} onOpen={open} />;
}
