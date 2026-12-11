// Settings: sign-in, backup status, storage, privacy, and links to the demo and the old app.
import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "./db";
import { sendCode, signOut, verifyCode } from "./cloud";
import { requestSync, useSyncState } from "./syncManager";
import { runOldImport } from "./importOld";
import { ECHO_EVENT } from "./Echo";
import { InstallCard, RemindersCard } from "./Reminders";
import { AI_OFF } from "./sync";
import { phoneWordsOn, setPhoneWords, speechAvailable } from "./speech";
import type { Sensitivity } from "./recurrence";
import { aiColoursOn, colourByMeaning, setAiColours } from "./topicColors";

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
  const unwritten = useLiveQuery(() => db.notes.where("status").equals("uploaded").toArray(), [], []);
  const tProblem = unwritten.find(n => n.tError)?.tError;

  return (
    <section className="settings">
      <h1>Settings</h1>

      <InstallCard />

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
          {sync.last?.schemaOld && <p className="warn-box">Your Supabase tables are from before Review existed. In Supabase › SQL Editor, paste <code>supabase/schema.sql</code> and press Run once. Until then, verdicts, first steps and replies stay on this phone (notes still back up).</p>}
          {unwritten.length > 0 && tProblem !== AI_OFF && <p className="status-line"><span className="dot wait" /> {unwritten.length} waiting to be written out</p>}
          {tProblem === AI_OFF ? <p className="muted small">AI writing-out is off (no OpenAI key on your server yet). Recordings are written down free by your iPhone while you speak; any it missed stay as audio.</p>
          : tProblem && <p className="warn-box">Writing out: {tProblem.replace(/\.?$/, ".")} Twiceover will try again{/limit/i.test(tProblem) ? " when the daily count resets (midnight UTC)" : ""}.</p>}
          {sync.last?.eError && /limit/i.test(sync.last.eError) && <p className="muted small">Spotting repeats has hit today's limit; it carries on after midnight UTC.</p>}
          {failing?.syncError && <p className="warn-box">Last upload problem: {failing.syncError}. Twiceover will keep trying.</p>}
          {sync.lastError && !failing && <p className="warn-box">Last sync problem: {sync.lastError}</p>}
          <div className="row">
            <button className="btn primary" onClick={() => requestSync(true)} disabled={sync.running || !navigator.onLine}>{sync.running ? "Syncing…" : "Sync now"}</button>
            <span className="muted small">Last synced {ago(sync.lastSync)}</span>
          </div>
          {!navigator.onLine && <p className="muted small">No signal. Twiceover will sync when it's back.</p>}
          <button className="linkish" onClick={() => { if (confirm("Sign out? Your ideas stay on this phone, but new ones won't back up until you sign in again.")) signOut() }}>Sign out</button>
        </>)}
      </div>

      <WordsCard />

      <ColoursCard />

      <RemindersCard />

      <EchoCard />

      <StorageCard />

      <div className="card">
        <h2>Privacy</h2>
        <p className="muted">Your recordings and notes are stored on this phone and, once you sign in, on Twiceover's server (run on Supabase). Only your account can read them. AI keys never go in the app.</p>
        <p className="muted">Writing out on the phone uses the phone's own speech recognition. On iPhone that's Apple's dictation, which may send the sound to Apple to turn it into words. You can switch it off under Writing out.</p>
        <p className="muted">When AI writing-out is switched on, Twiceover's server sends the recording to OpenAI and the written-out words to Anthropic (Claude) for a title. Neither uses data sent through its API to train its models by default; each may keep it for a limited time for safety checks. Twiceover's server doesn't log what you said. There's a daily cap (30 transcriptions, 50 AI calls) so nothing can run up a bill.</p>
        <p className="muted">Repeats are spotted on this phone. When AI is switched on, the server also sends each idea's title and words to OpenAI once, to spot repeats in different words, and gets back a list of numbers describing its meaning (a fingerprint). The fingerprints are kept only on this phone; the comparing happens here too.</p>
        <p className="muted">“Dig deeper” only runs when you tap it. Twiceover's server sends that idea's words (and anything you added to it) to Anthropic, whose model searches the web and reads the pages it finds; the report is saved on this phone. Up to 5 a day.</p>
        <p className="muted">With reminders on, Twiceover's server looks at your ideas' titles and verdicts once a day to write the nudge. The notification passes through Apple's (or Google's) push service encrypted, so they can't read it.</p>
      </div>

      <OldAppCard />

      <div className="card">
        <h2>More</h2>
        <p className="muted small">Twiceover: give every idea a second look before you decide.</p>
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
      <p className="muted">Sign in to back up your ideas. We'll email you a code: no password.</p>
      <input className="field" type="email" autoComplete="email" inputMode="email" placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} required aria-label="Email" />
      {err && <p className="warn-box">{err}</p>}
      <button className="btn primary" disabled={busy || !email.includes("@")}>{busy ? "Sending…" : "Email me a code"}</button>
    </form>
  );
  return (
    <form onSubmit={e => { e.preventDefault(); go(() => verifyCode(email, code)) }}>
      <p className="muted">We sent a code to <b className="ink">{email}</b>. Type it here (check spam if it's not there in a minute).</p>
      <input className="field code" inputMode="numeric" autoComplete="one-time-code" placeholder="123456" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, "").slice(0, 10))} aria-label="Code from the email" />
      {err && <p className="warn-box">{err}</p>}
      <button className="btn primary" disabled={busy || code.length < 6}>{busy ? "Checking…" : "Sign in"}</button>
      <button type="button" className="linkish" onClick={() => { setSent(false); setCode(""); setErr("") }}>Use a different email</button>
    </form>
  );
}

// Whether iOS has agreed to keep Twiceover's storage, and how much is used.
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
        {info.persisted ? "The phone has agreed to keep Twiceover's storage." : "The phone hasn't promised to keep Twiceover's storage. Adding Twiceover to your Home Screen and signing in to backup are the real protection."}
      </p>
      {info.persisted === false && <button className="btn" onClick={ask}>Ask the phone to keep it</button>}
    </div>
  );
}

// Bringing notes across from the old Idea Pocket. It runs by itself once; this lets you run it again.
function OldAppCard() {
  const read = () => { try { return JSON.parse(localStorage.getItem("pocket-old-import") || "null") as { found: boolean; added: number; at: number } | null } catch { return null } };
  const [last, setLast] = useState(read);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const run = async () => {
    setBusy(true); setMsg("");
    try {
      const r = await runOldImport();
      setMsg(!r.found ? "No old Idea Pocket notes on this phone (in this app)." : r.added ? `Brought in ${r.added} more.` : "Nothing new: everything's already here.");
      setLast(read());
    } catch (e) { setMsg("Couldn't read the old app: " + ((e as Error)?.message || e)) }
    finally { setBusy(false) }
  };
  return (
    <div className="card">
      <h2>Old Idea Pocket</h2>
      <p className="muted">
        {!last ? "Twiceover checks for notes from the old app the first time it opens." : !last.found ? "No old notes were found on this phone." : `Brought in ${last.added} note${last.added === 1 ? "" : "s"} with their recordings and words. The old app keeps its own copy.`}
        {" "}If you used the old app in Safari but use Twiceover from the Home Screen (or the other way round), open Twiceover there and press the button: each has its own storage.
      </p>
      {msg && <p className="status-line">{msg}</p>}
      <button className="btn" onClick={run} disabled={busy}>{busy ? "Checking…" : "Check for old notes"}</button>
    </div>
  );
}

// Step 6: how alike two ideas must be to count as the same one said again.
function EchoCard() {
  const [v, setV] = useState<Sensitivity>(() => (localStorage.getItem("pocket-echo") as Sensitivity) || "normal");
  const fingerprinted = useLiveQuery(() => db.vectors.count(), [], 0);
  const change = (x: Sensitivity) => { localStorage.setItem("pocket-echo", x); setV(x); window.dispatchEvent(new Event(ECHO_EVENT)) };
  return (
    <div className="card">
      <h2>Repeats</h2>
      <p className="muted">Twiceover points out ideas you've said more than once, even in different words. If it's matching things that aren't really the same, make it stricter; if it misses obvious repeats, looser. (You can also tap "Not the same idea" on any match.)</p>
      <div className="seg" role="radiogroup" aria-label="How alike counts as the same idea">
        {(["strict", "normal", "loose"] as const).map(x => <button key={x} role="radio" aria-checked={v === x} className={"chip" + (v === x ? " on" : "")} onClick={() => change(x)}>{x[0].toUpperCase() + x.slice(1)}</button>)}
      </div>
      <p className="muted small">{fingerprinted} idea{fingerprinted === 1 ? "" : "s"} checked so far. New ones are checked when they're backed up and written out.</p>
    </div>
  );
}

// Topic colours that mean something: gold for money, violet for music and so on.
function ColoursCard() {
  const [on, setOn] = useState(aiColoursOn);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async (all: boolean) => {
    setBusy(true); setMsg("");
    try {
      const how = await colourByMeaning(all);
      setMsg(how === "ai" ? "Done: the AI picked a colour for each topic from what it's about." : how === "guess" ? "AI isn't switched on yet, so colours were guessed from each topic's name. Topics it couldn't guess keep their colour." : "Nothing to colour: every topic already has one you picked.");
      requestSync();
    } catch (e) { setMsg("Couldn't do that: " + ((e as Error)?.message || e)) }
    finally { setBusy(false) }
  };
  return (
    <div className="card">
      <h2>Topic colours</h2>
      <p className="muted">Colour each topic by what it's about, so money ideas look like money and music ideas look like music, in the Library and the web. With AI switched on the AI picks; without it, Twiceover guesses from the topic's name. Colours you picked yourself are never changed.</p>
      <label className="check">
        <input type="checkbox" checked={on} onChange={e => { setAiColours(e.target.checked); setOn(e.target.checked); if (e.target.checked) run(false) }} />
        Colour topics by meaning
      </label>
      {on && <button className="btn small-btn" disabled={busy} onClick={() => run(true)} style={{ justifySelf: "start" }}>{busy ? "Colouring…" : "Redo all colours"}</button>}
      {msg && <p className="muted small" role="status">{msg}</p>}
    </div>
  );
}

// Free writing-out: the iPhone's own speech recognition, while you record.
function WordsCard() {
  const [on, setOn] = useState(phoneWordsOn);
  const can = speechAvailable();
  return (
    <div className="card">
      <h2>Writing out</h2>
      <p className="muted">{can ? "While you record, your iPhone writes down what you say, for free (the same thing as the keyboard's mic button). It's less accurate than AI, and the first time iPhone will ask to allow Speech Recognition." : "This browser can't write down speech. Recordings are kept as audio."}</p>
      {can && (
        <label className="check">
          <input type="checkbox" checked={on} onChange={e => { setPhoneWords(e.target.checked); setOn(e.target.checked) }} />
          Write down my words while I record
        </label>
      )}
      <p className="muted small">If recordings ever come out silent or cut short with this on, switch it off and tell me: some iPhones don't like doing both at once.</p>
    </div>
  );
}
