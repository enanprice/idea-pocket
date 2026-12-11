// The demo page: the Cosmic Web filled with made-up ideas so the layout can be judged before it goes in the app.
import { StrictMode, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/fraunces";
import CosmicWeb, { type DigTarget } from "./CosmicWeb";
import { demoReport, makeDemoWeb } from "./demoData";

const SEED_KEY = "pocket-web-demo-seed";
const done = new Map<string, { at: number; report: ReturnType<typeof demoReport> }>(); // demo "research", kept until the page closes

function Demo() {
  // The same random web comes back when you reopen the page, until you ask for a new one.
  const [seed, setSeed] = useState(() => Number(localStorage.getItem(SEED_KEY)) || newSeed());
  const [empty, setEmpty] = useState(() => new URLSearchParams(location.search).has("empty"));
  const data = useMemo(() => empty ? { topics: [], ideas: [], links: [], constellations: [] } : makeDemoWeb(seed), [seed, empty]);
  const dig = (ids: string[]): DigTarget => {
    const titles = ids.map(id => data.ideas.find(i => i.id === id)!.title), key = ids.slice().sort().join("~");
    return {
      title: titles.join(" + "), sub: ids.length > 1 ? "Two linked ideas, researched together" : undefined, runKey: key,
      load: async () => done.get(key),
      run: () => new Promise(res => setTimeout(() => { const report = demoReport(titles); done.set(key, { at: Date.now(), report }); res(report) }, 2500))
    };
  };
  return (
    <>
      <CosmicWeb data={data} dig={dig} notifyAfterMs={9000} />
      <div className="demo-bar">
        <span>Demo</span>
        <button onClick={() => { setEmpty(false); setSeed(newSeed()) }}>New random web</button>
        <button onClick={() => setEmpty(e => !e)}>{empty ? "Back to demo" : "Empty view"}</button>
      </div>
    </>
  );
}
function newSeed() { const s = Math.floor(Math.random() * 1e9) + 1; localStorage.setItem(SEED_KEY, String(s)); return s }

const css = document.createElement("style");
css.textContent = `#root{position:fixed;inset:0}.demo-bar{position:fixed;left:10px;bottom:calc(10px + env(safe-area-inset-bottom));z-index:3;display:flex;align-items:center;gap:6px;padding:4px 4px 4px 12px;border-radius:999px;background:#0d1117d9;border:1px solid #ffffff1f;font:12px system-ui,-apple-system,sans-serif;color:#8d98a4;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)}
.demo-bar button{min-height:34px;padding:0 10px;border-radius:999px;border:1px solid #ffffff26;background:none;color:#e6ebf0;font:600 12px system-ui,-apple-system,sans-serif}
.cw:has(.cw-sheet,.cw-notice)~.demo-bar,body:has(.dig) .demo-bar{display:none}.cw-hint{bottom:calc(64px + env(safe-area-inset-bottom))}`;
document.head.appendChild(css);
createRoot(document.getElementById("root")!).render(<StrictMode><Demo /></StrictMode>);
