// Shown inside TikTok, Instagram and other apps' built-in browsers, which can't add Twiceover to the Home Screen.
import { useState, type ReactNode } from "react";
import { inAppBrowser } from "./inApp";

const STAY = "pocket-stay-in-app";

export function SafariGate({ children }: { children: ReactNode }) {
  const [app] = useState(() => inAppBrowser(navigator.userAgent));
  const [stay, setStay] = useState(() => sessionStorage.getItem(STAY) === "1");
  const [copied, setCopied] = useState(false);
  if (!app || stay) return children;

  const copy = async () => {
    try { await navigator.clipboard.writeText(location.href); setCopied(true) } catch { prompt("Copy this link:", location.href) }
  };
  return (
    <main className="safari-gate">
      <div className="safari-arrow" aria-hidden="true">↗</div>
      <p className="label">Open in Safari</p>
      <h1>Twiceover needs Safari</h1>
      <p>You're in {app}'s own browser. It can't put Twiceover on your Home Screen, and ideas saved here can't move over later.</p>
      <ol>
        <li>Tap <b>•••</b> in the top corner.</li>
        <li>Choose <b>Open in browser</b> (it may say Open in Safari or Open in external browser).</li>
      </ol>
      <p className="muted">No ••• button? Copy the link and paste it into Safari.</p>
      <button className="btn primary" onClick={copy}>{copied ? "Copied. Now paste it in Safari" : "Copy the link"}</button>
      <button className="linkish" onClick={() => { sessionStorage.setItem(STAY, "1"); setStay(true) }}>Just look around here</button>
    </main>
  );
}
