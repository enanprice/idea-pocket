// Step 7 on screen: the install guide, the Reminders card in Settings, and "send this step to…" buttons.
import { useEffect, useState } from "react";
import { displayTitle, type Note } from "./db";
import { useSyncState } from "./syncManager";
import { isIOS, isOn, isStandalone, loadPrefs, pushSupported, sendTest, setHour, turnOff, turnOn } from "./push";
import { icsFor, IcsWays, icsWay, openIcs, SHORTCUT_NAME, shortcutReady, shortcutUrl, tomorrowAt, type IcsWay } from "./outside";

const hourLabel = (h: number) => new Date(2000, 0, 1, h).toLocaleTimeString(undefined, { hour: "numeric" });
const HOURS = Array.from({ length: 18 }, (_, i) => i + 6); // 6am to 11pm

const ShareIcon = () => (
  <svg width="16" height="18" viewBox="0 0 16 20" aria-label="the Share button" role="img" style={{ verticalAlign: "-3px" }}>
    <path d="M8 1v12M4 5l4-4 4 4M3 9H1v10h14V9h-2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

// iPhone only: notifications, and storage that iOS won't clear, need Twiceover on the Home Screen.
export function InstallCard() {
  if (!isIOS() || isStandalone()) return null;
  return (
    <div className="card install">
      <h2>Put Twiceover on your Home Screen</h2>
      <p className="muted">On iPhone, that's the only way Twiceover can send you reminders, and it stops iOS from clearing your ideas after a few weeks unused.</p>
      <ol className="steps">
        <li>In Safari, tap <ShareIcon /> Share (bottom of the screen, or top right on iPad).</li>
        <li>Scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b>.</li>
        <li>Open Twiceover from its new icon, sign in once more, and turn on reminders here.</li>
      </ol>
      <p className="muted small">The Home Screen app keeps its own storage, separate from Safari. Your backed-up ideas come back when you sign in there.</p>
    </div>
  );
}

export function RemindersCard() {
  const sync = useSyncState();
  const [prefs, setPrefs] = useState(loadPrefs);
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  useEffect(() => { isOn().then(setOn).catch(() => setOn(false)) }, []);
  const run = async (f: () => Promise<string | void>) => {
    setBusy(true); setMsg(null);
    try { const t = await f(); if (t) setMsg({ text: t }) } catch (e) { setMsg({ text: (e as Error).message, bad: true }) }
    setBusy(false); setPrefs(loadPrefs()); setOn(await isOn().catch(() => false));
  };

  const blocked = isIOS() && !isStandalone() ? "Add Twiceover to your Home Screen first (see above). iPhone only sends notifications to Home Screen apps."
    : !pushSupported() ? "This browser can't show notifications."
    : !sync.configured || !sync.signedIn ? "Sign in under Backup first: reminders are sent by your Supabase server."
    : null;

  return (
    <div className="card">
      <h2>Reminders</h2>
      <p className="muted">One notification a day at most, and only when something needs you: ideas waiting for a second look, one you saved for later that's due back, or a first step you haven't done yet. Nothing to say, no notification.</p>
      {blocked ? <p className="warn-box">{blocked}</p> : (
        <>
          <div className="row remind-row">
            {on
              ? <button className="btn" disabled={busy} onClick={() => run(turnOff)}>Turn off</button>
              : <button className="btn primary" disabled={busy || on === null} onClick={() => run(() => turnOn(prefs.hour).then(() => "On. You'll hear from Twiceover at " + hourLabel(prefs.hour) + " when something's waiting."))}>Turn on reminders</button>}
            <label className="remind-hour">
              <span>at</span>
              <select value={prefs.hour} disabled={busy} onChange={e => { const h = Number(e.target.value); setPrefs(p => ({ ...p, hour: h })); run(() => setHour(h)) }}>
                {HOURS.map(h => <option key={h} value={h}>{hourLabel(h)}</option>)}
              </select>
            </label>
          </div>
          {on && <button className="linkish" disabled={busy} onClick={() => run(sendTest)}>Send a test notification</button>}
          {on === false && prefs.on && <p className="muted small">Reminders were on, but this phone isn't allowing them any more. Turn them on again.</p>}
        </>
      )}
      {msg && <p className={msg.bad ? "warn-box" : "muted small"} role="status">{msg.text}</p>}

      <details className="more">
        <summary>Apple Reminders (optional)</summary>
        <p className="muted small">Web apps can't add reminders directly, so this uses a Shortcut you make once:</p>
        <ol className="steps small">
          <li>Open the <b>Shortcuts</b> app, tap <b>+</b>.</li>
          <li>Search for the action <b>Add New Reminder</b> and tap it.</li>
          <li>Tap the blue word <b>Reminder</b> in it and choose <b>Shortcut Input</b>. (If it asks where input comes from, any choice is fine.)</li>
          <li>Tap the name at the top and call it exactly <b>{SHORTCUT_NAME}</b>. Tap Done.</li>
        </ol>
        <div className="row">
          <a className="btn" href={shortcutUrl("Test from Twiceover: delete me")}>Try it</a>
          <ShortcutToggle />
        </div>
        <p className="muted small">If "Try it" made a reminder called "Test from Twiceover", tick the box and first steps get an "Add to Reminders" button.</p>
      </details>

      <details className="more">
        <summary>Calendar</summary>
        <p className="muted small">First steps get an "Add to Calendar" button (tomorrow at your reminder time). iPhones handle calendar files from web apps in odd ways, so try each and keep the one that shows "Add to Calendar":</p>
        <IcsTester />
      </details>
    </div>
  );
}

function ShortcutToggle() {
  const [v, setV] = useState(shortcutReady);
  return (
    <label className="check">
      <input type="checkbox" checked={v} onChange={e => { localStorage.setItem("pocket-shortcut", e.target.checked ? "1" : "0"); setV(e.target.checked) }} />
      It worked
    </label>
  );
}

function IcsTester() {
  const [way, setWay] = useState<IcsWay>(icsWay);
  const [err, setErr] = useState("");
  const test = (w: IcsWay) => { setErr(""); openIcs(icsFor({ title: "Test from Twiceover: delete me", start: tomorrowAt(loadPrefs().hour), uid: "test-" + Date.now() }), w).catch(e => setErr((e as Error).message)) };
  return (
    <>
      <div className="ics-ways">
        {IcsWays.map(w => (
          <div key={w.id} className="ics-way">
            <button className="btn small-btn" onClick={() => test(w.id)}>{w.label}</button>
            <label className="check"><input type="radio" name="icsway" checked={way === w.id} onChange={() => { localStorage.setItem("pocket-ics-way", w.id); setWay(w.id) }} /> use this</label>
          </div>
        ))}
      </div>
      {err && <p className="warn-box">{err}</p>}
    </>
  );
}

// Under a first step: send it to Calendar or Apple Reminders.
export function StepOut({ note }: { note: Note }) {
  const [err, setErr] = useState("");
  if (!note.nextStep || note.doneAt) return null;
  const text = `${note.nextStep} (${displayTitle(note)})`;
  const cal = () => { setErr(""); openIcs(icsFor({ title: note.nextStep!, notes: `First step for: ${displayTitle(note)}`, start: tomorrowAt(loadPrefs().hour), uid: note.id })).catch(e => setErr((e as Error).message)) };
  return (
    <div className="step-out">
      <button className="linkish" onClick={cal}>Add to Calendar</button>
      {shortcutReady() && <a className="linkish" href={shortcutUrl(text)}>Add to Reminders</a>}
      {err && <span className="muted small">{err}</span>}
    </div>
  );
}
