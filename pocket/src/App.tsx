// The app shell: four screens and a bottom bar. No router, just a remembered tab.
import { useEffect, useState } from "react";

type Tab = "record" | "library" | "review" | "settings";
const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "record", label: "Record", icon: "M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4" },
  { id: "library", label: "Library", icon: "M4 5h16M4 12h16M4 19h10" },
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
      <main className="screen">
        {!online && <p className="offline">No signal. Everything still works on this phone.</p>}
        {tab === "record" && <Placeholder title="Record" step={1} text="The big record button goes here." />}
        {tab === "library" && <Placeholder title="Library" step={4} text="All your ideas, searchable, even offline." />}
        {tab === "review" && <Placeholder title="Review" step={5} text="Ideas due a decision: do, park or kill." />}
        {tab === "settings" && <Placeholder title="Settings" step={2} text="Sign-in, sync, privacy and export." />}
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

function Placeholder({ title, step, text }: { title: string; step: number; text: string }) {
  return (
    <section className="placeholder">
      <h1>{title}</h1>
      <p>{text}</p>
      <p className="muted">Arrives in step {step}.</p>
    </section>
  );
}
