// The app shell: five screens and a bottom bar. No router, just a remembered tab.
import { Component, type ReactNode, lazy, memo, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import RecordScreen from "./RecordScreen";
import SettingsScreen from "./SettingsScreen";
import LibraryScreenRaw from "./LibraryScreen";
const LibraryScreen = memo(LibraryScreenRaw); // kept built while hidden: only its own data redraws it, not tab taps
import ReviewScreen from "./ReviewScreen";
import { useLiveQuery } from "dexie-react-hooks";
import { db, isDue, emptyBin, recoverDrafts } from "./db";
import { EchoesProvider, useLiveEchoes } from "./Echo";
import { compareLocally, oncePerEcho } from "./recurrence";
import { runOldImport } from "./importOld";
import { say, UndoToast } from "./Undo";
import { active } from "./recorder";
import { useAutoColours } from "./topicColors";

// The 3D web is big (it brings a 3D engine), so it only loads the first time you open its tab.
const RealWeb = lazy(() => import("./web/RealWeb"));

// If the 3D view breaks, only that tab shows a message; the rest of the app carries on.
class Guard extends Component<{ children: ReactNode }, { bad: boolean }> {
  state = { bad: false };
  static getDerivedStateFromError() { return { bad: true } }
  render() { return this.state.bad ? <div className="web-loading"><p>The web couldn't open.<br /><button className="btn" onClick={() => location.reload()}>Try again</button></p></div> : this.props.children }
}

type Tab = "record" | "library" | "web" | "review" | "settings";
const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "record", label: "Record", icon: "M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4" },
  { id: "library", label: "Library", icon: "M4 5h16M4 12h16M4 19h10" },
  { id: "web", label: "Web", icon: "M12 4.5a1.5 1.5 0 1 0 0 .01M5 17a1.5 1.5 0 1 0 0 .01M19 15a1.5 1.5 0 1 0 0 .01M12 6l-6 9.5M12 6l6.5 7.5M6.5 17l11-1.8" },
  { id: "review", label: "Look again", icon: "M5 12l4 4L19 6" },
  { id: "settings", label: "Settings", icon: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" }
];

export default function App() {
  // A reminder tap opens Twiceover at #review; otherwise come back to the tab you were on.
  const [tab, setTab] = useState<Tab>(() => (TABS.some(t => "#" + t.id === location.hash) ? location.hash.slice(1) as Tab : null) || (localStorage.getItem("pocket-tab") as Tab) || "record");
  useEffect(() => {
    const go = (t: unknown) => { if (TABS.some(x => x.id === t)) setTab(t as Tab) };
    const fromHash = () => { if (location.hash) { go(location.hash.slice(1)); history.replaceState(null, "", location.pathname + location.search) } };
    const fromSw = (e: MessageEvent) => { if (e.data?.pocket === "open") go(e.data.tab) };
    const fromApp = (e: Event) => go((e as CustomEvent).detail); // e.g. the web's "Open in Library"
    fromHash();
    addEventListener("hashchange", fromHash); addEventListener("pocket-tab", fromApp);
    navigator.serviceWorker?.addEventListener("message", fromSw);
    return () => { removeEventListener("hashchange", fromHash); removeEventListener("pocket-tab", fromApp); navigator.serviceWorker?.removeEventListener("message", fromSw) };
  }, []);
  const [online, setOnline] = useState(navigator.onLine);
  // How many ideas are waiting for a verdict (shown on the Review tab). Re-checked each minute for parked ones coming back.
  const [minute, setMinute] = useState(0);
  useEffect(() => { const t = setInterval(() => setMinute(m => m + 1), 60e3); return () => clearInterval(t) }, []);
  const echoes = useLiveEchoes();
  const dueNotes = useLiveQuery(() => db.notes.filter(n => isDue(n)).toArray(), [minute], []);
  const due = oncePerEcho(dueNotes, echoes).length; // an idea said three times counts once
  useAutoColours(useLiveQuery(() => db.topics.toArray(), [])); // "Colour topics by meaning", for topics made since
  useEffect(() => { localStorage.setItem("pocket-tab", tab) }, [tab]);
  // A recording cut off last time (the app was closed or crashed) is rescued whichever screen you open on.
  // One still growing a few seconds ago may be running in another tab, so look again shortly.
  const [rescued, setRescued] = useState(0);
  useEffect(() => {
    emptyBin(db).catch(() => {}); // Recently deleted: 30 days are up
    const look = () => recoverDrafts(db, [...active][0], 8000).then(n => { if (n.length) { setRescued(r => r + n.length); say("Rescued a recording that got cut off. It's in your Library.") } }).catch(() => {});
    look(); const t = setTimeout(look, 12000); return () => clearTimeout(t);
  }, []);
  // The Library remembers how far down you were; every other screen starts at the top.
  const libraryAt = useRef(0);
  useLayoutEffect(() => {
    if (tab !== "library") { scrollTo(0, 0); return }
    scrollTo(0, libraryAt.current);
    const on = () => { libraryAt.current = scrollY };
    addEventListener("scroll", on, { passive: true }); return () => removeEventListener("scroll", on);
  }, [tab]);
  // Anything that unfolds near the bottom slides up into view instead of opening behind the tab bar.
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e.target as Element).closest?.("summary")?.parentElement as HTMLDetailsElement | undefined;
      if (d) requestAnimationFrame(() => d.open && d.scrollIntoView({ block: d.offsetHeight > innerHeight * 0.7 ? "start" : "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }));
    };
    document.addEventListener("click", on); return () => document.removeEventListener("click", on);
  }, []);
  const [seen, setSeen] = useState(() => new Set<Tab>([tab]));
  if (!seen.has(tab)) setSeen(new Set(seen).add(tab));
  // Build the Library out of sight soon after opening, so its first visit is as quick as the rest.
  useEffect(() => { const t = setTimeout(() => setSeen(s => s.has("library") ? s : new Set(s).add("library")), 2000), w = setTimeout(() => import("./web/RealWeb").catch(() => {}), 4500); return () => { clearTimeout(t); clearTimeout(w) } }, []);
  // First time this version opens: bring across notes from the old Idea Pocket, if this phone has any.
  useEffect(() => { if (!localStorage.getItem("pocket-old-import")) runOldImport().catch(() => {}) }, []);
  useEffect(() => { compareLocally(db).catch(() => {}) }, []); // free repeat-spotting for anything not compared yet
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    addEventListener("online", on); addEventListener("offline", off);
    return () => { removeEventListener("online", on); removeEventListener("offline", off) };
  }, []);

  return (
    <EchoesProvider value={echoes}>
    <div className="app">
      {/* The web and the Library stay built once opened (just hidden), so going back to them is instant. */}
      {seen.has("web") && (
        <div className="web-tab" hidden={tab !== "web"}>
          <Guard><Suspense fallback={<p className="web-loading">Opening your web…</p>}>
            <RealWeb active={tab === "web"} />
          </Suspense></Guard>
        </div>
      )}
      <main className="screen" hidden={tab === "web"}>
        {!online && <p className="offline">No signal. Everything still works on this phone.</p>}
        {tab === "record" && <RecordScreen rescued={rescued} onSeen={() => setRescued(0)} />}
        {seen.has("library") && <div hidden={tab !== "library"}><LibraryScreen /></div>}
        {tab === "review" && <ReviewScreen />}
        {tab === "settings" && <SettingsScreen />}
      </main>
      <UndoToast />
      <nav className="tabs" aria-label="Screens">
        {TABS.map(t => (
          <button key={t.id} className="tab" aria-current={tab === t.id ? "page" : undefined} onClick={() => setTab(t.id)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={t.icon} /></svg>
            {t.label}
            {t.id === "review" && due > 0 && <span className="badge" aria-label={`${due} waiting`}>{due > 99 ? "99+" : due}</span>}
          </button>
        ))}
      </nav>
    </div>
    </EchoesProvider>
  );
}
