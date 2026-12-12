# Twiceover

**Give every idea a twiceover.** (A play on "the once-over": you look at each idea twice before you decide.)

Catch ideas by voice in two taps. Later, give each one a second look and choose: start it, save it for later, or drop it.
Works with no signal. Built as a web app you add to your iPhone's Home Screen.

## Run it on a computer

```bash
npm install
npm run dev
```

Then open the address it prints. `npm test` runs the tests, `npm run build` makes the version that gets deployed.

## Deploy

GitHub does it. Every push to `main` that changes `pocket/` rebuilds the app and publishes it to GitHub Pages
(`.github/workflows/build-pocket.yml`). Changes to the server function are put on Supabase by
`.github/workflows/deploy-functions.yml`.

## The redesign (topics, add-ons, Dig deeper)

**What changed**
- After every recording you're asked where the idea goes. You can pick a topic, pick a subtopic inside one, make a new one, or choose "No topic: let it float".
- Topics can hold subtopics, one level deep. Library › a topic's ⋯ button lets you rename it, put it inside another topic, pick its colour or delete it. Deleting a topic doesn't delete its ideas: they float.
- The Library shows topics as folders that open and close. Each idea also folds open to show what was added to it later, with "Add by voice" and "Add in writing". Add-ons never show as their own dot in the web.
- The web has:
  - a search box;
  - three views: Everything, One topic (a topic with its subtopics on their own), and Across topics (only links between different topics);
  - plain-English cards, with no chat.
- **Dig deeper** (on any idea or link) runs real web research and gives you:
  - who already does this;
  - the closest existing versions;
  - real numbers as charts, each with its source;
  - directions with a first step;
  - what would have to be true;
  - the sources it used.
- **Colour topics by meaning** (Settings): the AI picks each topic's colour from what it's about. With no AI key, it guesses from the topic's name.

**To switch it on**
- Run `supabase/schema.sql` again (safe to re-run). It adds `parent_id` and `color` to topics. Until you do, subtopics and colours stay on the phone and aren't backed up.
- Dig deeper and AI colours need `ANTHROPIC_API_KEY`. Dig deeper costs roughly $0.20 to $0.50 each, because it searches and reads several pages. It's capped at `DAILY_RESEARCH` a day (default 5). `RESEARCH_MODEL` sets the model it uses.

## Cosmic Web (prototype)

A 3D web of your ideas: each topic is a star with its ideas around it, and lines join ideas that connect,
inside a topic or across topics. Tap a line to see why two ideas connect and to ask about it; that chat is saved.
When several connected ideas fit together, Twiceover offers one bigger idea.

It's the Web tab in the app, drawn from your real ideas since step 6 (killed ones left out, newest 150, one dot per idea however many times you said it). The made-up version is at `web-demo.html` (linked from Settings). The code is in `src/web/`:
`scene.ts` draws the 3D web, `CosmicWeb.tsx` is the screen around it, `demoData.ts` makes the fake ideas.
`fromNotes.ts` turns your ideas and their fingerprint links into the web. Asking questions about a link isn't wired to Claude yet.

## Build steps

- [x] 0. Skeleton: app shell, dark layout, opens offline
- [x] 1. Capture: record, save on the phone instantly, rescue cut-off recordings, 3-minute cap
- [x] 2. Sign-in (emailed code) and upload queue to Supabase, with retries and "Sync now"
- [x] 3. Transcription and titles (server function, daily limits, "What you said" dropdown)
- [x] 4. Library and search (offline), note view, edits that sync, old Idea Pocket import
- [x] 5. Review: do / park / kill, first steps (typed or suggested by Claude), voice replies
- [x] 6. Repeats ("echoes"): spots ideas you keep saying, one verdict for all of them, real Cosmic Web
- [x] 7. Reminders: one daily nudge (Web Push), Home Screen guide, Apple Reminders via a Shortcut, Calendar files
- [ ] 8. Stats and export

## Known iOS limitations

- **Mic permission.** If you tap "Don't Allow", Twiceover can't ask again. Fix it in Settings › Apps › Safari › Microphone.
  Apps added to the Home Screen may ask for the mic again each time they're opened. That's iOS, not Twiceover.
- **Leaving the app stops the mic.** Switching apps or locking the phone cuts recording on iPhone, so Twiceover saves
  what it has the moment you leave. Twiceover keeps the screen awake while recording where iOS allows it.
- **Recordings cut off by a crash** are rescued the next time Twiceover opens. Their length is an estimate (to the second).
- **No background sync.** iOS doesn't let web apps upload while closed, so a recording made with no signal uploads
  the next time Twiceover is open with signal.
- **Transcription only happens while Twiceover is open with signal**, for the same reason. It usually takes a few seconds
  after the upload. Notes recorded offline get written out next time you open Twiceover with signal.
- **Notifications only work from the Home Screen app** (iOS 16.4 or newer), not from a Safari tab. If you turn off
  notifications for Twiceover in iPhone Settings, reminders stop until you allow them and turn reminders on again.
- **Apple Reminders and Calendar from a web app are untested on a real iPhone so far.** The buttons in Settings are there to find out.
- **Repeats only update while Twiceover is open with signal** (fingerprints come from the server). Comparing them works offline.
- **Supabase free plan** pauses a project after about a week with no use. Opening Twiceover counts as use.
- **Old notes live where you used the old app.** Safari and a Home Screen app each have their own storage on iPhone.
  Twiceover can only bring across old notes from the same place you open it. If they're in the other one, open Twiceover
  there and use Settings › Old Idea Pocket › Check for old notes. The old app's own Export is the fallback.
- **Storage.** Twiceover asks iOS to keep its storage ("persistent storage"). Safari may still clear data from sites you
  haven't opened in weeks unless Twiceover is on your Home Screen, so add it there. Uploading (step 2) is the real backup.

## Setting up Supabase (cloud backup)

1. Create a free project at supabase.com.
2. SQL Editor › New query › paste `supabase/schema.sql` › Run.
3. Authentication › Emails › "Magic Link" template: make the email show the code with `{{ .Token }}`.
4. Put the Project URL and the **publishable** key in `.env.production` as `VITE_SUPABASE_URL` and `VITE_SUPABASE_KEY`,
   then `npm run build:pages`. Both are public by design: the row-level security rules in `schema.sql` protect the data.
   Never put the secret / service-role key in the app.

## Setting up transcription (step 3)

The words and titles come from a small server function on Supabase (`supabase/functions/transcribe`). It holds the AI keys,
so they never touch the phone. One-time setup:

1. **Run `supabase/schema.sql` again** (SQL Editor › paste › Run). It's safe to re-run; it adds the daily-limit table and the Review columns.
2. **OpenAI key** (turns speech into text): platform.openai.com › API keys › Create. Under Limits, set a monthly budget (e.g. $10).
3. **Anthropic key** (writes the title): console.anthropic.com › API keys › Create. Under Limits, set a monthly spend limit (e.g. $10).
4. **Put both keys in Supabase**, not in GitHub and not in the app: Supabase › Edge Functions › Secrets › add
   `OPENAI_API_KEY` and `ANTHROPIC_API_KEY`.
5. **Let GitHub deploy the function**: Supabase › Account (top right) › Access Tokens › Generate. In GitHub: the repo ›
   Settings › Secrets and variables › Actions › New secret, named `SUPABASE_ACCESS_TOKEN`. Then Actions ›
   "Deploy server function" › Run workflow. (By hand instead: `supabase functions deploy transcribe --no-verify-jwt`.)

Optional Supabase secrets: `DAILY_TRANSCRIPTIONS` (default 30), `DAILY_AI_CALLS` (default 50), `DAILY_EMBED_CALLS` (default 40, each covers up to 50 ideas), `EMBED_MODEL` (default `text-embedding-3-small`),
`TRANSCRIBE_MODEL` (default `gpt-transcribe`), `TITLE_MODEL` (default `claude-opus-5-5`; `claude-haiku-5-5` is far cheaper and fine for titles).

Rough cost with the caps maxed out every day: around $1/day. Typical use (a handful of 1-minute notes) is pennies a day.
The provider spending limits are the backstop if anything goes wrong.

## Free mode (no AI keys yet)

Twiceover works without paying for anything:
- **Writing out, free:** while you record, the iPhone's own speech recognition (the keyboard's mic, basically) writes
  down what you say, live. The title is your first few words. It's less accurate than AI, and Settings › Writing out can
  switch it off if your iPhone doesn't like recording and listening at once. Notes it missed stay as audio.
- **Repeats, free:** without AI fingerprints, the phone compares the words you used. It catches the same idea in similar
  words, and misses it in completely different words.
- **The server** answers "AI is off" when a key is missing, so the app stops asking for 12 hours instead of showing errors.
  Reminders don't need any AI key.
- **Switching AI on later:** add the keys (see "Setting up transcription"). Audio-only notes get written out, and every idea
  gets the better AI fingerprint. Notes your phone already wrote out keep the phone's words.

## Setting up reminders (step 7)

No new keys. Run `supabase/schema.sql` again (it's safe to re-run) and deploy the function as in step 3. That's it:
the server makes its own notification keys on first use, and schema.sql schedules the hourly check inside Supabase.

If the SQL Editor shows a warning that it couldn't switch on `pg_cron` / `pg_net`: Supabase › Database › Extensions,
turn both on, then run schema.sql once more. To check it's scheduled: Integrations › Cron should list `pocket-reminders`.

On the iPhone: add Twiceover to the Home Screen (Settings in the app shows how), open it from there, sign in,
Settings › Reminders › Turn on, then "Send a test notification".

## How reminders work (step 7)

- **One nudge a day at most**, at the hour you pick, and **only if something needs you**: ideas waiting for a verdict
  (including ones back from parking), or a first step you haven't done. A first step comes up 3, 7, 14 and 30 days
  after you chose it, not every day. Nothing waiting, no notification.
- Every hour, Supabase's scheduler calls the server function with a private key that never leaves the database.
  The function checks whose hour it is (in their own time zone), writes each nudge, and sends it. If a run is missed it
  catches up within 3 hours, never the next morning. Tapping the notification opens Review.
- The notification goes through Apple's push service **encrypted**; Apple can't read it. The server stores each phone's
  push "address", hour and time zone in `push_subs`; turning reminders off deletes it.
- **Apple Reminders**: web apps can't add reminders, but they can run a Shortcut. Make the "Twiceover to Reminders"
  Shortcut once (steps in Settings), tick "It worked", and first steps get an "Add to Reminders" button.
- **Calendar**: "Add to Calendar" on a first step makes an event for tomorrow at your reminder hour, with an alert.
  iPhone web apps handle calendar files inconsistently, so Settings › Reminders › Calendar has three ways to try. Keep the one that works.
- The nudge's count doesn't know about echoes (the server never sees fingerprints), so an idea said three times counts three times there.

## How repeats work (step 6)

- When an idea has been written out, the server asks OpenAI for its **fingerprint**: 512 numbers that describe what it
  means, not the exact words. "Sell the van and buy a boat" and "I keep thinking I should get a boat instead of the van"
  get similar fingerprints. The server hands them back and keeps nothing. They're stored only on the phone.
- The phone compares each new fingerprint with all the others (no signal needed for that part). Two ideas that are
  alike enough count as **the same idea said again**. Several of those make an **echo**: "said 3 times".
- Echoes look and sound different on purpose: amber, serif, a bit cheeky ("Third time this one's come up. It's knocking.",
  "You killed this on 3 Mar. It came back anyway."). They show on the saved card after recording, in Review, in the
  Library (a ring with ×N, and the full timeline when you open one), and in Review › Keeps coming back.
- **Review asks once.** Three mentions of one idea are one card. The verdict goes to all of them (untick the box to
  judge just the one in front of you). Undo covers all of them. Doing, Parked and Killed show each idea once. The badge counts it once.
- **Wrong match?** Open it in the Library and tap "Not the same idea". That pair never matches again.
- **Too eager or too blind?** Settings › Repeats › Strict / Normal / Loose. The cut-offs are educated guesses (0.75 / 0.68 / 0.6
  similarity), not tuned on real notes yet. Tell me what it gets wrong and I'll move them.
- Web lines use a lower bar (0.5): "related", not "the same".
- Cost: OpenAI's small embedding model is about $0.02 per million words, so fingerprinting thousands of notes costs pennies.
  Up to 100 ideas per sync, 40 calls a day.

## How Review works (step 5)

New ideas rest for a day first: an idea shows up in Look again 24 hours after you said it (the badge and the daily reminder count it from then). Until then it sits under "Resting", with a "Look now" button if you can't wait.

- `src/ReviewScreen.tsx`: one idea at a time, oldest first, until it has a verdict. The Review tab shows how many are waiting.
  - **Do**: asks for one small first step. Type it, or tap "Suggest one" and Claude proposes one (online, one AI call,
    uses the idea and your voice replies). Doing items list their step with a "Done ✓".
  - **Park**: for a week, a month or 3 months. It comes back to Review when the time is up.
  - **Kill**: not deleted. It stays in the Library (struck through) and in search; "Bring back" undoes it.
  - Every verdict has a 6-second Undo. "Not now" moves an idea to the back of the queue for this visit only.
- **Voice replies** (`src/Decide.tsx`): "Reply by voice" on any idea records a follow-up thought. Replies are stored,
  backed up and written out like notes (without spending an AI call on a title), linked to their idea, shown under it,
  and searchable from it. Deleting an idea deletes its replies.
- The Library's note view has the same verdict buttons, the first step, and replies.
- Verdicts, steps and replies sync. They need the step 5 columns: run `supabase/schema.sql` again. Until then notes
  still back up and these stay on the phone; Settings says so, and they go up automatically after the update.
- The server function's `action: "next"` makes the suggestion (`supabase/functions/transcribe/core.ts`).
- Tests: the "decisions and replies" tests in `src/sync.test.ts`, "next step" in `src/transcribeServer.test.ts`.

## How the Library works (step 4)

- `src/LibraryScreen.tsx`: every idea, newest first, grouped by day, with topic filters. Tap one for the full view:
  play (a note from another phone downloads its recording once, then keeps it), "What you said ▾", rename, move, delete.
  Swipe back (or "‹ Library") closes it.
- `src/search.ts`: offline search. Every word you type must match the start of a word in the title, what you said,
  the topic or the old app's summary. Case and accents don't matter. Title matches rank first.
- Renames and topic moves sync to the server (`dirty` notes in `src/sync.ts`). Edits made on another phone don't come
  back down yet; only new notes and transcripts do.
- `src/importOld.ts`: the first time this version opens, it reads the old Idea Pocket's on-phone storage (read only) and
  copies each note across as `old-<id>`: recording, words, title, topic, and its old summary (idea / why / next step).
  Notes the old app already wrote out aren't transcribed again. Settings › Old Idea Pocket runs it again.
  Text-only old notes (no recording) back up as text. The old app's summary stays on the phone; it isn't uploaded.
- Tests: `src/search.test.ts`, `src/importOld.test.ts`, and the edit / download tests in `src/sync.test.ts`.

## How transcription works (step 3)

- After a note is uploaded, the sync asks the server function to write it out (`src/sync.ts`, step 5 of a sync).
- The function (`supabase/functions/transcribe/index.ts`) checks your sign-in, finds the note (only yours, via the
  database's own rules), refuses anything over 3 minutes, counts it against today's limit, sends the audio to OpenAI,
  asks Claude for a 2–6 word title, and saves both on the note. Its decisions are in `core.ts` so they can be tested.
- If OpenAI fails, the day's allowance is given back and the phone retries later (30s, 1m, 2m… up to an hour).
  If Claude fails or its limit is hit, the first few words become the title. At the daily limit, everything waiting holds
  until midnight UTC. Nothing logs what you said: the function logs only error codes.
- The phone keeps the transcript and title, so they work offline. On the Record screen the title replaces
  "Saved on this phone" and the words sit under a collapsed "What you said ▾".
- Tests: `src/sync.test.ts` (the queue) and `src/transcribeServer.test.ts` (the server's decisions).

## How syncing works (step 2)

- `src/sync.ts`: the upload queue. A note is "uploaded" only once the server has its audio AND its details.
  Failures stay queued and retry after 30s, 1m, 2m… up to an hour; "Sync now" skips the wait. Audio stays on the phone.
  Notes on the server that the phone doesn't have come down (new phone, new address). Deleted notes are deleted on the server too.
- `src/syncManager.ts`: when to sync. iPhones have no background sync for web apps, so Twiceover syncs on open,
  when signal returns, when you come back to the app, after each recording, every 5 minutes, and on "Sync now".
- `src/cloud.ts`: the Supabase connection and sign-in with an emailed code.
- Tests: `src/sync.test.ts` (fake server).

## How recording works (step 1)

- `src/recorder.ts`: picks the format (mp4 on iPhone, webm elsewhere), records, saves a piece to the phone every second,
  stops at 3 minutes, and lets go of the mic as soon as you stop.
- `src/db.ts`: the on-phone database. A finished recording and the clearing of its pieces are saved as one step.
- `src/RecordScreen.tsx`: the screen.
- Tests: `src/db.test.ts`, `src/recorder.test.ts`.

## Logo
`brand/twiceover-logo.png` is the logo (the "o" is a line-drawn mic in a faint green ring). `brand/icon.svg` is the
source of the app icons in `public/`. The lettering is Fraunces (free to use, Open Font License).
