// The app shell: five screens and a bottom bar. No router, just a remembered tab.
import { lazy, Suspense, useEffect, useState } from "react";
import type { WebData } from "./web/types";
import RecordScreen from "./RecordScreen";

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
  useEffect(() => { localStorage.setItem("pocket-tab", tab) }, [tab]);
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
        {tab === "library" && <Placeholder title="Library" step={4} text="All your ideas, searchable, even offline." />}
        {tab === "review" && <Placeholder title="Review" step={5} text="Ideas due a decision: do, park or kill." />}
        {tab === "settings" && <Placeholder title="Settings" step={2} text="Sign-in, sync, privacy and export.">
          <a className="demo-link" href={import.meta.env.BASE_URL + "web-demo.html"}>See the Cosmic Web demo with made-up ideas</a>
          <a className="demo-link" href={import.meta.env.BASE_URL + "old/"}>Open the old Idea Pocket (your earlier notes)</a>
        </Placeholder>}
      </main>
      <nav className="tabs" aria-label="Screens">
        {TABS.map(t => (
          <button key={t.id} className="tab" aria-current={tab === t.id ? "page" : undefined} onClick={() => setTab(t.id)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={t.icon} /></svg>
            {t.label}
          </button>
        ))}
      </nav>
    </div>
  );
}

function Placeholder({ title, step, text, children }: { title: string; step: number; text: string; children?: React.ReactNode }) {
  return (
    <section className="placeholder">
      <h1>{title}</h1>
      <p>{text}</p>
      <p className="muted">Arrives in step {step}.</p>
      {children}
    </section>
  );
}
