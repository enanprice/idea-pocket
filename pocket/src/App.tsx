// The app shell: five screens and a bottom bar. No router, just a remembered tab.
import { lazy, Suspense, useEffect, useState } from "react";
import type { WebData } from "./web/types";
import RecordScreen from "./RecordScreen";
import SettingsScreen from "./SettingsScreen";
import LibraryScreen from "./LibraryScreen";
import ReviewScreen from "./ReviewScreen";
import { useLiveQuery } from "dexie-react-hooks";
import { db, isDue } from "./db";
import { runOldImport } from "./importOld";

// The 3D web is big (it brings a 3D engine), so it only loads the first time you open its tab.
const CosmicWeb = lazy(() => import("./web/CosmicWeb"));
// Empty for now: it fills from your real notes once transcription (step 3) and linking (step 6) exist.
const NO_IDEAS: WebData = { topics: [], ideas: [], links: [], constellations: [] };
const askLater = async () => { throw new Error("Answers arrive once Pocket is connected to Claude (step 3).") };

type Tab = "record" | "library" | "web" | "review" | "settings";
const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "record", label: "Record", icon: "M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4" },
  { id: "library", label: "Library", icon: "M4 5h16M4 12h16M4 19h10" },
  { id: "web", label: "Web", icon: "M12 4.5a1.5 1.5 0 1 0 0 .01M5 17a1.5 1.5 0 1 0 0 .01M19 15a1.5 1.5 0 1 0 0 .01M12 6l-6 9.5M12 6l6.5 7.5M6.5 17l11-1.8" },
  { id: "review", label: "Review", icon: "M5 12l4 4L19 6" },
  { id: "settings", label: "Settings", icon: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" }
];

export default function App() {
  const [tab, setTab] = useState<Tab>(() => (localStorage.getItem("pocket-tab") as Tab) || "record");
  const [online, setOnline] = useState(navigator.onLine);
  // How many ideas are waiting for a verdict (shown on the Review tab). Re-checked each minute for parked ones coming back.
  const [minute, setMinute] = useState(0);
  useEffect(() => { const t = setInterval(() => setMinute(m => m + 1), 60e3); return () => clearInterval(t) }, []);
  const due = useLiveQuery(() => db.notes.filter(n => isDue(n)).count(), [minute], 0);
  useEffect(() => { localStorage.setItem("pocket-tab", tab) }, [tab]);
  // First time this version opens: bring across notes from the old Idea Pocket, if this phone has any.
  useEffect(() => { if (!localStorage.getItem("pocket-old-import")) runOldImport().catch(() => {}) }, []);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    addEventListener("online", on); addEventListener("offline", off);
    return () => { removeEventListener("online", on); removeEventListener("offline", off) };
  }, []);

  return (
    <div className="app">
      {tab === "web" && (
        <div className="web-tab">
          <Suspense fallback={<p className="web-loading">Opening your web…</p>}>
            <CosmicWeb data={NO_IDEAS} ask={askLater} />
          </Suspense>
        </div>
      )}
      <main className="screen" hidden={tab === "web"}>
        {!online && <p className="offline">No signal. Everything still works on this phone.</p>}
        {tab === "record" && <RecordScreen />}
        {tab === "library" && <LibraryScreen />}
        {tab === "review" && <ReviewScreen />}
        {tab === "settings" && <SettingsScreen />}
      </main>
      <nav className="tabs" aria-label="Screens">
        {TABS.map(t => (
          <button key={t.id} className="tab" aria-current={tab === t.id ? "page" : undefined} onClick={() => setTab(t.id)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={t.icon} /></svg>
            {t.label}
            {t.id === "review" && due > 0 && <span className="badge" aria-label={`${due} waiting`}>{due > 99 ? "99+" : due}</span>}
          </button>
        ))}
      </nav>
    </div>
  );
}
