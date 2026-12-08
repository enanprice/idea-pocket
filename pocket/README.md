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
- [ ] 1. Capture
- [ ] 2. Sign-in and upload queue
- [ ] 3. Transcription and titles
- [ ] 4. Library and search
- [ ] 5. Review: do / park / kill
- [ ] 6. Recurring ideas
- [ ] 7. Reminders
- [ ] 8. Stats and export

## Known iOS limitations

Filled in as we hit them.
