// The Cosmic Web tab, drawn from your own ideas. Loaded only when you open the tab (the 3D part is big).
import { useMemo } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db";
import { useEchoes } from "../Echo";
import CosmicWeb from "./CosmicWeb";
import { buildWeb } from "./fromNotes";

const askLater = async () => { throw new Error("Asking about your web isn't switched on yet. It's coming in a later step.") };

export default function RealWeb() {
  const echoes = useEchoes();
  const src = useLiveQuery(async () => ({ notes: await db.notes.toArray(), topics: await db.topics.toArray(), links: await db.links.toArray() }), []);
  const built = useMemo(() => (src ? buildWeb(src.notes, src.topics, src.links, echoes) : null), [src, echoes]);
  // Only hand the scene a new web when something it draws changed; otherwise every sync would reset the view.
  const sig = built ? JSON.stringify(built) : "";
  const data = useMemo(() => built, [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data) return <p className="web-loading">Opening your web…</p>;
  return <CosmicWeb data={data} ask={askLater} />;
}
