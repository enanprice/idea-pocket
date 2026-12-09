// Copies the built app (in .pages/) to the top of the repo, where GitHub Pages serves it.
// Only the app's own files are replaced; README, old/, app/ and pocket/ are left alone.
import fs from "node:fs";
import path from "node:path";
const src = path.resolve(".pages"), root = path.resolve("..");
for (const f of fs.readdirSync(root)) if (f === "assets" || /^workbox-.*\.js$/.test(f)) fs.rmSync(path.join(root, f), { recursive: true, force: true });
for (const f of fs.readdirSync(src)) fs.cpSync(path.join(src, f), path.join(root, f), { recursive: true });
console.log("Published to the repo root:", fs.readdirSync(src).join(", "));
