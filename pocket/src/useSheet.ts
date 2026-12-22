// For anything that opens over the screen. The one on top closes with Escape or the phone's back swipe (instead of
// leaving the app). A full sheet also takes the focus, keeps Tab inside it, and gives focus back when it goes.
import { useEffect, useRef } from "react";

type Layer = { id: string; close: () => void; el: () => HTMLElement | null; step: boolean };
const layers: Layer[] = [];
let ours = 0; // back steps we took ourselves, to tidy up after a layer closed by a button

if (typeof window !== "undefined") {
  if (history.state) history.replaceState(null, ""); // reloaded with something open: it isn't open now, so back mustn't reopen it
  addEventListener("popstate", e => {
    if (ours) { ours--; e.stopImmediatePropagation(); return }
    const top = [...layers].reverse().find(l => l.step);
    if (top && history.state?.layer !== top.id) { e.stopImmediatePropagation(); top.step = false; top.close() }
  });
  document.addEventListener("keydown", e => {
    const top = layers[layers.length - 1]; if (!top || e.defaultPrevented) return;
    if (e.key === "Escape") { e.preventDefault(); top.close(); return }
    const el = top.el(); if (e.key !== "Tab" || !el) return;
    const all = [...el.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea, summary")].filter(x => !(x as HTMLButtonElement).disabled && x.getClientRects().length);
    const first = all[0], last = all[all.length - 1], at = document.activeElement;
    if (first && (!el.contains(at) || (e.shiftKey ? at === first || at === el : at === last))) { e.preventDefault(); (e.shiftKey ? last : first).focus() }
  });
}

// `step`: false when the caller already adds its own back step.
export function useLayer(onClose: () => void, step = true, el: () => HTMLElement | null = () => null) {
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const me: Layer = { id: Math.random().toString(36).slice(2), close: () => close.current(), el, step: false };
    layers.push(me);
    const t = step ? setTimeout(() => { me.step = true; history.pushState({ ...history.state, layer: me.id }, "") }) : 0;
    return () => {
      clearTimeout(t); layers.splice(layers.indexOf(me), 1);
      if (me.step && history.state?.layer === me.id) { ours++; history.back() }
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}
export const Layer = ({ onClose }: { onClose: () => void }) => { useLayer(onClose); return null };

export function useSheet<T extends HTMLElement>(onClose: () => void, step = true) {
  const ref = useRef<T>(null);
  useLayer(onClose, step, () => ref.current);
  useEffect(() => {
    const el = ref.current, before = document.activeElement as HTMLElement | null; if (!el) return;
    if (!el.contains(before)) el.focus({ preventScroll: true });
    return () => { setTimeout(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      (before && before !== document.body && before.isConnected ? before : document.querySelector<HTMLElement>(".sheet") || document.querySelector<HTMLElement>(".tab[aria-current]"))?.focus({ preventScroll: true });
    }) };
  }, []);
  return ref;
}
