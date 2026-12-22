// Short messages that show whichever screen you're on: "Idea deleted · Undo", or "Saved" when you left mid-recording.
import { useEffect, useRef, useState } from "react";
import { db, deleteNote } from "./db";
import { requestSync } from "./syncManager";

const EVENT = "pocket-toast", SHOWN = 8000;
type Toast = { text: string; undo?: () => Promise<void>; gone?: number }; // gone: how many deleted things this Undo brings back
const show = (t: Toast) => dispatchEvent(new CustomEvent<Toast>(EVENT, { detail: t }));
export const say = (text: string) => show({ text });
export const offerUndo = (text: string, undo: () => Promise<void>) => show({ text, undo });

export async function deleteWithUndo(id: string, text = "Idea deleted") {
  const undo = await deleteNote(db, id, SHOWN + 1000); // the server isn't told until Undo has gone
  // Another delete keeps the earlier one undoable for as long as this one.
  await db.deletions.filter(x => !!x.after && x.after > Date.now()).modify({ after: Date.now() + SHOWN + 1000 });
  show({ text, undo, gone: 1 });
  setTimeout(() => requestSync(), SHOWN + 1500);
}

export function UndoToast() {
  const [toast, setToast] = useState<Toast | null>(null), timer = useRef<number>(undefined);
  useEffect(() => {
    const on = (e: Event) => {
      const next = (e as CustomEvent<Toast>).detail;
      setToast(now => {
        if (now?.undo && !next.undo) return now; // a plain message never takes an Undo away
        clearTimeout(timer.current); timer.current = window.setTimeout(() => setToast(null), SHOWN);
        return now?.gone && next.gone ? { text: `${now.gone + 1} deleted`, gone: now.gone + 1, undo: async () => { await next.undo!(); await now.undo!() } } : next;
      });
    };
    addEventListener(EVENT, on); return () => { removeEventListener(EVENT, on); clearTimeout(timer.current) };
  }, []);
  if (!toast) return null;
  const { text, undo } = toast;
  return <div className="toast" role="status"><span>{text}</span>{undo && <button onClick={async () => { setToast(null); await undo(); requestSync() }}>Undo</button>}</div>;
}
