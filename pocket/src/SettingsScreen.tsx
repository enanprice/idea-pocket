// Settings: sign-in, backup status, storage, privacy, and links to the demo and the old app.
import { useEffect, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { countWaiting, db } from "./db";
import { deleteAccount, downloadAudio, sendCode, signOut, verifyCode } from "./cloud";
import { requestSync, useSyncState } from "./syncManager";
import { runOldImport } from "./importOld";
import { ECHO_EVENT } from "./Echo";
import { InstallCard, RemindersCard } from "./Reminders";
import { AI_OFF, isNetworkError } from "./sync";
import { phoneWordsOn, setPhoneWords, speechAvailable } from "./speech";
import type { Sensitivity } from "./recurrence";
import { type Everything, handOver, packEverything, saveCopy } from "./exportIdeas";
import { aiColoursOn, colourByMeaning, setAiColours } from "./topicColors";

const ago = (t?: number) => {
  if (!t) return "never";
  const s = Math.round((Date.now() - t) / 1000);
  return s < 60 ? "just now" : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : new Date(t).toLocaleDateString();
};

export default function SettingsScreen() {
  const sync = useSyncState();
  const waiting = useLiveQuery(() => countWaiting(db), [], 0);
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
          <p className="muted">Not switched on yet. Your {total} idea{total === 1 ? " is" : "s are"} only on this phone.</p>
        ) : !sync.signedIn ? (
          <SignIn />
        ) : (<>
          <p className="muted">Signed in as <b className="ink">{sync.email}</b></p>
          <p className="status-line">
            {waiting === 0 ? <><span className="dot ok" /> Everything is backed up</> : <><span className="dot wait" /> {waiting} change{waiting === 1 ? "" : "s"} waiting to back up</>}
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
          <DeleteAccount />
        </>)}
      </div>

      <WordsCard />

      <RemindersCard />

      <StorageCard />

      <div className="card">
        <h2>Privacy</h2>
        <p className="muted">Only your account can read your ideas. AI keys never go in the app, and the server doesn't log what you said.</p>
        <a className="demo-link" href={import.meta.env.BASE_URL + "privacy.html"}>Privacy in full</a>
      </div>

      <div className="card">
        <h2>Space photos</h2>
        <p className="muted small">The sky, galaxy and clouds in the Web are real photographs, cropped and recoloured: <a href="https://www.eso.org/public/images/eso0932a/">Milky Way, ESO/S. Brunier</a>; <a href="https://www.eso.org/public/images/eso9845d/">NGC 1232, ESO</a>; <a href="https://www.eso.org/public/images/eso1103a/">Orion Nebula, ESO/Igor Chekalin</a>; <a href="https://www.eso.org/public/images/eso0936a/">Lagoon Nebula, ESO</a>; <a href="https://www.eso.org/public/images/eso1250a/">Carina Nebula, ESO. Acknowledgement: VPHAS+ Consortium/Cambridge Astronomical Survey Unit</a>; <a href="https://www.eso.org/public/images/eso0907a/">Helix Nebula, ESO</a>. Sun and planet surfaces: <a href="https://www.solarsystemscope.com/textures/">Solar System Scope</a>. All used under <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.</p>
      </div>

      <details className="rv-section settings-more">
        <summary><h3>More settings</h3></summary>
        <ColoursCard />
        <EchoCard />
        <OldAppCard />
      </details>

      <div className="card">
        <h2>More</h2>
        <a className="demo-link" href={import.meta.env.BASE_URL + "web-demo.html"}>Cosmic Web demo</a>
        <a className="demo-link" href={import.meta.env.BASE_URL + "old/"}>The old Idea Pocket</a>
        <a className="demo-link" href="mailto:twiceover.app@gmail.com?subject=Twiceover%20problem">Report a problem</a>
      </div>
    </section>
  );
}

// Everything goes: the account, every idea and recording on the server, and everything on this phone.
function DeleteAccount() {
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const go = async () => {
    if (!confirm("Delete your account? Every idea, recording and topic goes, from the server and from this phone. Save a copy first if you want one (On this phone). This can't be undone.")) return;
    if (!confirm("Last check: delete everything for good?")) return;
    setBusy(true); setErr("");
    try { await deleteAccount(); await db.delete(); localStorage.clear(); location.reload() }
    catch (e) { setErr((e as Error)?.message || String(e)); setBusy(false) }
  };
  return (<>
    <button className="linkish danger" onClick={go} disabled={busy}>{busy ? "Deleting…" : "Delete account"}</button>
    {err && <p className="warn-box">{err}</p>}
  </>);
}

function SignIn() {
  const [email, setEmail] = useState(() => localStorage.getItem("pocket-email") || "");
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const go = async (f: () => Promise<void>) => { setBusy(true); setErr(""); try { await f() } catch (e) { setErr(isNetworkError(e) ? "Couldn't connect. Check your signal and try again." : (e as Error)?.message || String(e)) } finally { setBusy(false) } };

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
  const [saved, setSaved] = useState("");
  const save = async () => {
    try { const r = await saveCopy(); setSaved(r === "downloaded" ? "Saved to your downloads. Words only; the recordings stay here." : r === "shared" ? "Done. Words only; the recordings stay here." : "") }
    catch (e) { setSaved("Couldn't make the file: " + ((e as Error)?.message || e)) }
  };
  const ask = async () => { const ok = await navigator.storage?.persist?.().catch(() => false); setInfo(i => ({ ...i, persisted: !!ok })) };
  return (
    <div className="card">
      <h2>On this phone</h2>
      <p className="muted">
        {info.used !== undefined && <>Using {(info.used / 1e6).toFixed(1)} MB. </>}
        {info.persisted ? "The phone has agreed to keep it." : "The phone hasn't promised to keep it. The Home Screen app and backup protect it."}
      </p>
      {info.persisted === false && <button className="btn" onClick={ask}>Ask the phone to keep it</button>}
      <button className="btn" onClick={save}>Save a copy, words only</button>
      {saved && <p className="status-line">{saved}</p>}
      <SaveEverything />
    </div>
  );
}

// Two taps on purpose: gathering the recordings takes a while, and a phone only opens its share sheet straight after a tap.
function SaveEverything() {
  const [step, setStep] = useState(""), [pack, setPack] = useState<Everything | null>(null), [msg, setMsg] = useState("");
  const gone = useRef(false), sync = useSyncState();
  useEffect(() => { gone.current = false; return () => { gone.current = true } }, []);
  const gather = async () => {
    setMsg(""); setPack(null); setStep("Getting it ready…");
    try { setPack(await packEverything(downloadAudio, (i, of) => setStep(`Getting recording ${i + 1} of ${of}…`), () => gone.current)) }
    catch (e) { setMsg("Couldn't make the file: " + ((e as Error)?.message || e)) }
    finally { setStep("") }
  };
  const save = async () => {
    try { const r = await handOver(pack!.file); if (r !== "cancelled") { setMsg(r === "shared" ? "Done." : "Saved to your downloads."); setPack(null) } }
    catch (e) { setMsg("Couldn't save the file: " + ((e as Error)?.message || e)) }
  };
  const n = pack?.recordings;
  return (<>
    {pack ? <button className="btn primary" onClick={save}>Save the file ({(pack.file.size / 1e6).toFixed(1)} MB)</button>
      : <button className="btn" onClick={gather} disabled={!!step}>{step || "Save everything, with recordings"}</button>}
    <div role="status">
      {pack && <p className="muted small">Ready: all your ideas and {n} recording{n === 1 ? "" : "s"}, in one .zip.</p>}
      {pack && pack.missing > 0 && <p className="warn-box">{pack.missing} recording{pack.missing === 1 ? " isn't" : "s aren't"} in it. {!navigator.onLine ? "They're in your backup and you have no signal: try again when it's back." : !sync.signedIn ? "If they're in your backup, sign in and try again." : "The backup didn't send them. Try again later."} The file says which.</p>}
      {msg && <p className="status-line">{msg}</p>}
    </div>
  </>);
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
        {" "}Safari and the Home Screen app keep separate storage, so check in each.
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
      <p className="muted">How alike two ideas must be to count as the same one said again.</p>
      <div className="seg" role="radiogroup" aria-label="How alike counts as the same idea">
        {(["strict", "normal", "loose"] as const).map(x => <button key={x} role="radio" aria-checked={v === x} className={"chip" + (v === x ? " on" : "")} onClick={() => change(x)}>{x[0].toUpperCase() + x.slice(1)}</button>)}
      </div>
      <p className="muted small">{fingerprinted} checked so far.</p>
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
      <p className="muted">Colour each topic by what it's about. Colours you chose yourself stay.</p>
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
      <p className="muted">{can ? "Your iPhone writes down what you say as you record. Free, but less accurate than AI." : "This browser can't write down speech. Recordings are kept as audio."}</p>
      {can && (
        <label className="check">
          <input type="checkbox" checked={on} onChange={e => { setPhoneWords(e.target.checked); setOn(e.target.checked) }} />
          Write down my words while I record
        </label>
      )}
      <p className="muted small">If recordings come out silent or cut short, switch this off.</p>
    </div>
  );
}
