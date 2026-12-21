// node render.js stills            -> build/still/<name>.png
// node render.js poses 46,47,48   -> the same, for any pose numbers
// node render.js frames [workers]  -> build/frames/%04d.png (skips frames already there)
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const [, , mode = 'stills', arg] = process.argv, types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.woff2': 'font/woff2' };
const srv = http.createServer((q, r) => { const f = path.join(__dirname, decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(__dirname) || !fs.existsSync(f)) return r.writeHead(404).end(); r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
srv.listen(0, async () => {
  const T = JSON.parse(fs.readFileSync(__dirname + '/build/timeline.json')), E = T.ev, F = t => Math.round(t * T.fps), n = F(T.dur);
  const out = `${__dirname}/build/${mode === 'frames' ? 'frames' : 'still'}`; fs.mkdirSync(out, { recursive: true });
  let jobs;
  if (mode === 'frames') jobs = Array.from({ length: n }, (_, i) => [i, String(i).padStart(4, '0')]).filter(j => !fs.existsSync(`${out}/${j[1]}.png`));
  else { jobs = [[F(E.eye1) + 2, '1_stirs'], [F(E.pop) + 16, '2_idea'], [F(E.typed1) + 2, '3_types'], [F(E.never) + 6, '3b_never'], [F(E.s4) + 14, '4_certain'], [F(E.crack2) + 5, '4b_no_one'], [F(E.snap) - 5, '5_notebook'], [F(E.march) + 7, '6_outburst'], [F(E.blink) + 9, '7_seen'], [F(E.s8) + 16, '8_nightfall'], [0, '0_first'], [n - 1, '9_last'], [F(E.blink) - 2, 'cover']]; if (arg) jobs = jobs.filter(j => arg.split(',').some(a => j[1].startsWith(a))); }
  if (/^\d/.test(arg) && mode === 'poses') jobs = arg.split(',').map(i => [+i, 'p' + String(i).padStart(4, '0')]);
  const t0 = Date.now(), W = Math.min(jobs.length, mode === 'frames' ? +(arg || 4) : 3); let done = 0;
  await Promise.all(Array.from({ length: W }, async () => {
    const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });   // one browser each: pages in one browser share a single graphics process
    const p = await b.newPage({ viewport: { width: 1080, height: 1920 } }); p.on('console', m => m.type() !== 'warning' && console.log(m.text())); p.on('pageerror', e => { console.error('PAGE ERROR', e.message); process.exit(1); });
    await p.goto(`http://localhost:${srv.address().port}/index.html?ep=${process.env.EP || '01'}${process.env.Q ? '&n=' + process.env.Q : ''}`); await p.waitForFunction('window.ready', null, { timeout: 120000 });
    for (let j; j = jobs.shift();) { const s = await p.evaluate(a => window.frame(...a), [j[0], j[1] === 'cover']); fs.writeFileSync(`${out}/${j[1]}.png.tmp`, Buffer.from(s.split(',')[1], 'base64')); fs.renameSync(`${out}/${j[1]}.png.tmp`, `${out}/${j[1]}.png`); if (++done % 20 === 0 || mode !== 'frames') console.log(j[1], done, ((Date.now() - t0) / done / 1000).toFixed(2) + 's/frame'); }
    await b.close();
  }));
  srv.close();
});
