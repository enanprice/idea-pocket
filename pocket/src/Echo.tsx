// Step 6 on screen: "echoes", ideas you've said more than once.
// Looks and sounds different from the rest of Twiceover on purpose: warm amber, a serif voice, a ring that ripples outward.
// Everywhere else the app is plain and practical; here it's a friend saying "you've mentioned this before".
import { createContext, useContext, useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db, displayTitle, type Note } from "./db";
import { echoGroups, echoLine, sameCutoff, separate } from "./recurrence";

export const ECHO_EVENT = "pocket-echo-change"; // Settings fires this when you make echoes stricter or looser

// Every echo group, live: idea id -> all the times you said it (oldest first). Empty while loading.
// Worked out once for the whole app (App.tsx shares it), not once per screen: each run reads every idea.
const Shared = createContext<Map<string, Note[]>>(new Map());
export const EchoesProvider = Shared.Provider;
export const useEchoes = () => useContext(Shared);
export function useLiveEchoes(): Map<string, Note[]> {
  const [cut, setCut] = useState(sameCutoff);
  useEffect(() => { const f = () => setCut(sameCutoff()); window.addEventListener(ECHO_EVENT, f); return () => window.removeEventListener(ECHO_EVENT, f) }, []);
  return useLiveQuery(async () => echoGroups(await db.notes.toArray(), await db.links.toArray(), cut), [cut], new Map());
}

export function Rings({ size = 18 }: { size?: number }) {
  return (
    <svg className="rings" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="2.6" fill="currentColor" />
      <circle cx="12" cy="12" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.6" opacity=".7" />
      <circle cx="12" cy="12" r="10.5" fill="none" stroke="currentColor" strokeWidth="1.4" opacity=".35" />
    </svg>
  );
}

// Small "×3" mark for lists.
export function EchoMark({ n }: { n: number }) {
  return <span className="echo-mark" title={`Said ${n} times`} aria-label={`said ${n} times`}><Rings size={13} />×{n}</span>;
}

const day = (t: number) => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", ...(new Date(t).getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) });
const VERDICT = { do: "started", park: "saved for later", kill: "dropped" } as const;

// The echo card. `timeline` adds every other time you said it, and a way to say Twiceover got it wrong.
export function Echo({ note, group, timeline, compact }: { note: Note; group: Note[]; timeline?: boolean; compact?: boolean }) {
  const others = group.filter(n => n.id !== note.id);
  return (
    <div className={"echo" + (compact ? " compact" : "")}>
      <p className="echo-line"><Rings size={compact ? 15 : 18} /> <span>{echoLine(note, group)}</span></p>
      {timeline && (
        <>
          <ol className="echo-times">
            {group.map(n => (
              <li key={n.id} className={n.id === note.id ? "this" : ""}>
                <span className="echo-when">{day(n.createdAt)}</span>
                <span className="echo-what">{n.id === note.id ? "this one" : displayTitle(n)}{n.decision && <i> · {n.doneAt ? "done" : VERDICT[n.decision]}</i>}</span>
              </li>
            ))}
          </ol>
          <button className="linkish echo-wrong" onClick={() => separate(db, note.id, others.map(o => o.id))}>Not the same idea</button>
        </>
      )}
    </div>
  );
}
