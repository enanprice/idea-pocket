// Settings: sign-in, backup status, storage, privacy, and links to the demo and the old app.
import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "./db";
import { sendCode, signOut, verifyLink } from "./cloud";
import { requestSync, useSyncState } from "./syncManager";

const ago = (t?: number) => {
  if (!t) return "never";
  const s = Math.round((Date.now() - t) / 1000);
  return s < 60 ? "just now" : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : new Date(t).toLocaleDateString();
};

export default function SettingsScreen() {
  const sync = useSyncState();
  const waiting = useLiveQuery(() => db.notes.where("status").equals("local").count(), [], 0);
  const failing = useLiveQuery(() => db.notes.where("status").equals("local").filter(n => !!n.syncError).first(), [], undefined);
  const total = useLiveQuery(() => db.notes.count(), [], 0);

  return (
    <section className="settings">
      <h1>Settings</h1>

      <div className="card">
        <h2>Backup</h2>
        {!sync.configured ? (
          <p className="muted">Cloud backup isn't switched on yet, so your {total} idea{total === 1 ? "" : "s"} are only on this phone. Everything else works.</p>
        ) : !sync.signedIn ? (
          <SignIn />
        ) : (<>
          <p className="muted">Signed in as <b className="ink">{sync.email}</b></p>
          <p className="status-line">
            {waiting === 0 ? <><span className="dot ok" /> Everything is backed up</> : <><span className="dot wait" /> {waiting} waiting to upload</>}
          </p>
          {failing?.syncError && <p className="warn-box">Last upload problem: {failing.syncError}. Pocket will keep trying.</p>}
          {sync.lastError && !failing && <p className="warn-box">Last sync problem: {sync.lastError}</p>}
          <div className="row">
            <button className="btn primary" onClick={() => requestSync(true)} disabled={sync.running || !navigator.onLine}>{sync.running ? "Syncing…" : "Sync now"}</button>
            <span className="muted small">Last synced {ago(sync.lastSync)}</span>
          </div>
          {!navigator.onLine && <p className="muted small">No signal. Pocket will sync when it's back.</p>}
          <button className="linkish" onClick={() => { if (confirm("Sign out? Your ideas stay on this phone, but new ones won't back up until you sign in again.")) signOut() }}>Sign out</button>
        </>)}
      </div>

      <StorageCard />

      <div className="card">
        <h2>Privacy</h2>
        <p className="muted">Your recordings and notes are stored on this phone and, once you sign in, in your own private Supabase project. Only your account can read them. Pocket never puts AI keys in the app. When transcription arrives, your audio is sent to the transcription service only to be written out, and Pocket's server does not log what you said.</p>
      </div>

      <div className="card">
        <h2>More</h2>
        <a className="demo-link" href={import.meta.env.BASE_URL + "web-demo.html"}>See the Cosmic Web demo with made-up ideas</a>
        <a className="demo-link" href={import.meta.env.BASE_URL + "old/"}>Open the old Idea Pocket (your earlier notes)</a>
      </div>
    </section>
  );
}

function SignIn() {
  const [email, setEmail] = useState(() => localStorage.getItem("pocket-email") || "");
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const go = async (f: () => Promise<void>) => { setBusy(true); setErr(""); try { await f() } catch (e) { setErr((e as Error)?.message || String(e)) } finally { setBusy(false) } };

  if (!sent) return (
    <form onSubmit={e => { e.preventDefault(); go(async () => { await sendCode(email); localStorage.setItem("pocket-email", email.trim()); setSent(true) }) }}>
      <p className="muted">Sign in to back up your ideas. We'll email you a sign-in link: no password.</p>
      <input className="field" type="email" autoComplete="email" inputMode="email" placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} required aria-label="Email" />
      {err && <p className="warn-box">{err}</p>}
      <button className="btn primary" disabled={busy || !email.includes("@")}>{busy ? "Sending…" : "Email me a link"}</button>
    </form>
  );
  return (
    <form onSubmit={e => { e.preventDefault(); go(() => verifyLink(code)) }}>
      <p className="muted">We emailed a sign-in link to <b className="ink">{email}</b> (check spam if it's not there in a minute). <b className="ink">Don't tap it.</b> Press and hold the link, choose Copy Link, then paste it here.</p>
      <input className="field" inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="Paste the link here" value={code} onChange={e => setCode(e.target.value)} aria-label="Sign-in link from the email" />
      {err && <p className="warn-box">{err}</p>}
      <button className="btn primary" disabled={busy || !code.includes("token")}>{busy ? "Checking…" : "Sign in"}</button>
      <button type="button" className="linkish" onClick={() => { setSent(false); setCode(""); setErr("") }}>Use a different email</button>
    </form>
  );
}

// Whether iOS has agreed to keep Pocket's storage, and how much is used.
function StorageCard() {
  const [info, setInfo] = useState<{ persisted?: boolean; used?: number }>({});
  useEffect(() => {
    (async () => {
      const persisted = await navigator.storage?.persisted?.().catch(() => undefined);
      const est = await navigator.storage?.estimate?.().catch(() => undefined);
      setInfo({ persisted, used: est?.usage });
    })();
  }, []);
  const ask = async () => { const ok = await navigator.storage?.persist?.().catch(() => false); setInfo(i => ({ ...i, persisted: !!ok })) };
  return (
    <div className="card">
      <h2>On this phone</h2>
      <p className="muted">
        {info.used !== undefined && <>Using {(info.used / 1e6).toFixed(1)} MB. </>}
        {info.persisted ? "The phone has agreed to keep Pocket's storage." : "The phone hasn't promised to keep Pocket's storage. Adding Pocket to your Home Screen and signing in to backup are the real protection."}
      </p>
      {info.persisted === false && <button className="btn" onClick={ask}>Ask the phone to keep it</button>}
    </div>
  );
}
