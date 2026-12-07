# Idea Pocket

A phone app for catching ideas by voice. Live at
https://enanprice.github.io/idea-pocket/ (add it to your home screen).

- **Record tab:** one button. Tap to record, tap again to save. Pick a topic first if you like.
- **Ideas tab:** a tab per topic. Play recordings back, move notes between topics, edit, delete.
- Speech is turned into text on the phone with Whisper (`whisper-worker.js`); the model
  downloads once (~77 MB) and then works offline.
- **Explain this idea** on each note turns the ramble into a title, what the idea is, why it
  matters, and a first step. With no setup it opens the Claude app with the note filled in; copy
  Claude's answer, come back and tap "Paste Claude's answer". With a Claude API key in Settings it
  happens automatically. The recording and the transcript are always kept.
- Everything is stored on the phone (IndexedDB). Settings has backup and restore, recordings included.

## Pairing your own AI

Open `index.html` and find `pairAI(note)` near the top of the script. It runs every time a
note has been written out (and when you tap Explain with a key set). By default it calls Claude
if there's an API key; replace that line with your own AI. It gets:

```js
{ id, topic, raw, created, hasAudio, dur, title, idea, next }
// raw     = what you said (the transcript)
// topic   = the tab it's in
// created = time in milliseconds
// dur     = length of the recording in seconds
```

Return any fields to save on the note, for example:

```js
async function pairAI(note) {
  const res = await fetch("https://your-ai.example.com/idea", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(note)
  });
  return await res.json();   // e.g. { title, idea, next, topic }
}
```

- `title` is the card's heading, `idea` the explanation, `why` a "Why it matters" line and
  `next` a "First step" line. The transcript moves under "What you said"; the recording stays.
- Return `topic` with one of your topic names to file the note automatically.
- Return nothing to leave the note as it is. Errors are caught, so a broken AI never loses a note.

A backup file from Settings is plain JSON (`{ topics, notes: [...] }`, with recordings as
data URLs), which is handy for testing an AI on your real notes.
