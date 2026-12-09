# Pocket

Catch ideas by voice in two taps, then decide on each one: do, park or kill.
Works with no signal. Built as a web app you add to your iPhone's Home Screen.

## Run it on a computer

```bash
npm install
npm run dev
```

Then open the address it prints. `npm test` runs the tests, `npm run build` makes the version that gets deployed.

## Deploy

Vercel builds and hosts it. Every push to GitHub makes a new version; pushes to `main` go to the main address.

## Cosmic Web (prototype)

A 3D web of your ideas: each topic is a star with its ideas around it, and lines join ideas that connect,
inside a topic or across topics. Tap a line to see why two ideas connect and to ask about it; that chat is saved.
When several connected ideas fit together, Pocket offers one bigger idea.

It's the Web tab in the app, empty until real ideas exist. The made-up version is at `web-demo.html` (linked from Settings). The code is in `src/web/`:
`scene.ts` draws the 3D web, `CosmicWeb.tsx` is the screen around it, `demoData.ts` makes the fake ideas.
Real links and answers need transcripts (step 3), similarity (step 6) and Claude.

## Build steps

- [x] 0. Skeleton: app shell, dark layout, opens offline
- [x] 1. Capture: record, save on the phone instantly, rescue cut-off recordings, 3-minute cap
- [x] 2. Sign-in (emailed link, pasted into the app) and upload queue to Supabase, with retries and "Sync now"
- [ ] 3. Transcription and titles
- [ ] 4. Library and search
- [ ] 5. Review: do / park / kill
- [ ] 6. Recurring ideas
- [ ] 7. Reminders
- [ ] 8. Stats and export

## Known iOS limitations

- **Mic permission.** If you tap "Don't Allow", Pocket can't ask again. Fix it in Settings › Apps › Safari › Microphone.
  Apps added to the Home Screen may ask for the mic again each time they're opened. That's iOS, not Pocket.
- **Leaving the app stops the mic.** Switching apps or locking the phone cuts recording on iPhone, so Pocket saves
  what it has the moment you leave. Pocket keeps the screen awake while recording where iOS allows it.
- **Recordings cut off by a crash** are rescued the next time Pocket opens. Their length is an estimate (to the second).
- **No background sync.** iOS doesn't let web apps upload while closed, so a recording made with no signal uploads
  the next time Pocket is open with signal.
- **Supabase free plan** pauses a project after about a week with no use. Opening Pocket counts as use.
- **Storage.** Pocket asks iOS to keep its storage ("persistent storage"). Safari may still clear data from sites you
  haven't opened in weeks unless Pocket is on your Home Screen, so add it there. Uploading (step 2) is the real backup.

## Setting up Supabase (cloud backup)

1. Create a free project at supabase.com.
2. SQL Editor › New query › paste `supabase/schema.sql` › Run.
3. Sign-in uses the emailed link: the person copies it from the email and pastes it into Pocket (tapping it would open Safari instead of the Home Screen app). The free plan can't edit the email template, so nothing to change there.
4. Put the Project URL and the **publishable** key in `.env.production` as `VITE_SUPABASE_URL` and `VITE_SUPABASE_KEY`,
   then `npm run build:pages`. Both are public by design: the row-level security rules in `schema.sql` protect the data.
   Never put the secret / service-role key in the app.

## How syncing works (step 2)

- `src/sync.ts`: the upload queue. A note is "uploaded" only once the server has its audio AND its details.
  Failures stay queued and retry after 30s, 1m, 2m… up to an hour; "Sync now" skips the wait. Audio stays on the phone.
  Notes on the server that the phone doesn't have come down (new phone, new address). Deleted notes are deleted on the server too.
- `src/syncManager.ts`: when to sync. iPhones have no background sync for web apps, so Pocket syncs on open,
  when signal returns, when you come back to the app, after each recording, every 5 minutes, and on "Sync now".
- `src/cloud.ts`: the Supabase connection and sign-in with an emailed code.
- Tests: `src/sync.test.ts` (fake server).

## How recording works (step 1)

- `src/recorder.ts`: picks the format (mp4 on iPhone, webm elsewhere), records, saves a piece to the phone every second,
  stops at 3 minutes, and lets go of the mic as soon as you stop.
- `src/db.ts`: the on-phone database. A finished recording and the clearing of its pieces are saved as one step.
- `src/RecordScreen.tsx`: the screen.
- Tests: `src/db.test.ts`, `src/recorder.test.ts`.
