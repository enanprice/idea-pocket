// The demo page: the Cosmic Web filled with made-up ideas so the layout can be judged before it goes in the app.
import { StrictMode, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/eb-garamond";
import "@fontsource-variable/eb-garamond/wght-italic.css";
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
        <button onClick={() => { setEmpty(false); setSeed(newSeed()) }}>New web</button>
        <button onClick={() => setEmpty(e => !e)}>{empty ? "Back" : "Empty"}</button>
      </div>
    </>
  );
}
function newSeed() { const s = Math.floor(Math.random() * 1e9) + 1; localStorage.setItem(SEED_KEY, String(s)); return s }

const css = document.createElement("style");
css.textContent = `#root{position:fixed;inset:0}.demo-bar{position:fixed;left:16px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:3;display:flex;align-items:center;gap:16px;font:13px "EB Garamond Variable",Garamond,serif;letter-spacing:.14em;text-transform:uppercase;color:#6f6a5d}
.demo-bar button{min-height:34px;padding:0;border:0;background:none;color:#9a9482;font:inherit;text-decoration:underline 1px #9a948266;text-underline-offset:4px;cursor:pointer}
.cw:has(.cw-sheet,.cw-notice)~.demo-bar,body:has(.dig) .demo-bar{display:none}`;
document.head.appendChild(css);
createRoot(document.getElementById("root")!).render(<StrictMode><Demo /></StrictMode>);
