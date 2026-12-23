// "How important is it?": the more it matters, the bigger the idea's moon in the Web.
import { db, editNote, type Importance, type Note } from "./db";
import { requestSync } from "./syncManager";

const NAMES = ["Normal", "Big", "Huge"] as const;
// An idea said several times is one moon, so all of its mentions share the size (the biggest you've given any of them).
export const importanceOf = (mentions: Note[]) => Math.max(0, ...mentions.map(n => n.importance ?? 0)) as Importance;
export async function setImportance(mentions: Note[], importance: Importance) { for (const n of mentions) await editNote(db, n.id, { importance }); requestSync() }

export default function MoonSize({ value, onChange }: { value: Importance; onChange: (v: Importance) => void }) {
  return (
    <div className="moon-size" role="group" aria-label="How important is it?">
      <span className="moon-q">How important?</span>
      {NAMES.map((name, i) => <button key={name} type="button" aria-pressed={value === i} onClick={() => onChange(i as Importance)}><i style={{ ["--s" as string]: `${[8, 14, 22][i]}px` }} aria-hidden="true" />{name}</button>)}
    </div>
  );
}
