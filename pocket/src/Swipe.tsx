// A card you can push aside with your thumb: right to start it, left to drop it. The buttons below do the same job and
// light up as you go, so nothing depends on knowing the gesture. Letting go early puts the card back.
import { useRef, type PointerEvent, type ReactNode } from "react";

export const SWIPED = "pocket-swiped"; // you've done it once, so the hint can go
const EDGE = 24; // the strip at each side belongs to the phone's own back swipe

// Whether letting go here counts: a third of the way across, or a quick flick. `v` is thumb speed, pixels per millisecond.
export function swipeVerdict(dx: number, width: number, v: number): "do" | "kill" | null {
  const flick = Math.abs(dx) > 50 && Math.abs(v) > 0.5 && Math.sign(v) === Math.sign(dx), turnedBack = Math.abs(v) > 0.3 && Math.sign(v) !== Math.sign(dx);
  return flick || (Math.abs(dx) > width / 3 && !turnedBack) ? (dx > 0 ? "do" : "kill") : null;
}

export default function Swipe({ children, next, off }: { children: ReactNode; next?: string; off?: boolean }) {
  const box = useRef<HTMLDivElement>(null), card = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; on: boolean; past: { x: number; t: number }[] } | null>(null);
  // The verdict goes through the real button, so "same verdict for the others", Undo and the rest behave the same.
  const button = (d: string) => box.current?.parentElement?.querySelector<HTMLButtonElement>(`.decide .dbtn.${d}`);
  const lean = (d?: string) => { const a = box.current?.parentElement; if (a) d ? a.dataset.lean = d : delete a.dataset.lean };
  const rest = () => { const c = card.current; lean(); if (c) { c.style.transition = ""; c.style.transform = "" }
    setTimeout(() => { if (!drag.current?.on && !card.current?.style.transform) box.current?.classList.remove("on") }, 220); // once it has slid back
  };

  const down = (e: PointerEvent) => {
    if (off || !e.isPrimary || e.pointerType === "mouse" || e.clientX < EDGE || e.clientX > innerWidth - EDGE || (e.target as Element).closest("input, textarea, audio, [role=slider]")) return;
    if (button("do")) drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, on: false, past: [] };
  };
  const move = (e: PointerEvent) => {
    const g = drag.current, c = card.current; if (!g || !c || e.pointerId !== g.id) return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (!g.on) {
      if (Math.hypot(dx, dy) < 10) return;
      if (Math.abs(dx) < Math.abs(dy) * 1.3) { drag.current = null; return } // you're scrolling
      g.on = true; g.x += Math.sign(dx) * 10; c.setPointerCapture(e.pointerId); box.current!.classList.add("on");
      return;
    }
    g.past = [...g.past.filter(p => e.timeStamp - p.t < 100), { x: e.clientX, t: e.timeStamp }];
    c.style.transition = "none"; c.style.transform = `translateX(${dx}px) rotate(${dx * 0.02}deg)`;
    lean(swipeVerdict(dx, c.offsetWidth, 0) || undefined);
  };
  const up = (e: PointerEvent) => {
    const g = drag.current, c = card.current; if (!g || e.pointerId !== g.id) return; drag.current = null; if (!g.on || !c) return;
    const p = g.past[0], v = p && e.timeStamp > p.t ? (e.clientX - p.x) / (e.timeStamp - p.t) : 0;
    const d = e.type === "pointerup" ? swipeVerdict(e.clientX - g.x, c.offsetWidth, v) : null;
    if (d) localStorage.setItem(SWIPED, "1");
    if (d !== "kill") { rest(); if (d) button(d)?.click(); return } // started: it stays, to ask for the first step
    lean(d); c.style.transition = ""; c.style.transform = "translateX(-120%) rotate(-8deg)";
    setTimeout(() => { button(d)?.click(); setTimeout(rest, 700) }, 180); // back again if it's somehow still here
  };

  return (
    <div className="swipe" ref={box}>
      {next && <p className="swipe-next" aria-hidden="true"><span>Next</span>{next}</p>}
      <div className="swipe-card" ref={card} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>{children}</div>
    </div>
  );
}
