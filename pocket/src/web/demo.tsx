// The demo page: the Cosmic Web filled with made-up ideas so the layout can be judged before it goes in the app.
import { StrictMode, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import CosmicWeb, { type AskContext } from "./CosmicWeb";
import { demoReply, makeDemoWeb } from "./demoData";

const SEED_KEY = "pocket-web-demo-seed";

function Demo() {
  // The same random web comes back when you reopen the page, until you ask for a new one.
  const [seed, setSeed] = useState(() => Number(localStorage.getItem(SEED_KEY)) || newSeed());
  const [empty, setEmpty] = useState(() => new URLSearchParams(location.search).has("empty"));
  const data = useMemo(() => empty ? { topics: [], ideas: [], links: [], constellations: [] } : makeDemoWeb(seed), [seed, empty]);
  const ask = (q: string, ctx: AskContext) => new Promise<string>(res => setTimeout(() => res(demoReply(q, ctx)), 900));
  return (
    <>
      <CosmicWeb data={data} ask={ask} />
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
css.textContent = `#root{position:fixed;inset:0}.demo-bar{position:fixed;left:10px;bottom:calc(10px + env(safe-area-inset-bottom));z-index:1;display:flex;align-items:center;gap:6px;padding:4px 4px 4px 12px;border-radius:999px;background:#0d1117d9;border:1px solid #ffffff1f;font:12px system-ui,-apple-system,sans-serif;color:#8d98a4;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)}
.demo-bar button{min-height:34px;padding:0 10px;border-radius:999px;border:1px solid #ffffff26;background:none;color:#e6ebf0;font:600 12px system-ui,-apple-system,sans-serif}
.cw:has(.cw-sheet,.cw-chat)~.demo-bar{display:none}.cw-hint{bottom:calc(64px + env(safe-area-inset-bottom))}`;
document.head.appendChild(css);
createRoot(document.getElementById("root")!).render(<StrictMode><Demo /></StrictMode>);
