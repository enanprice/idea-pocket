// node ui/shot.js outdir t t t ...  -> outdir/<t>.png, three pixels to a CSS pixel
const {chromium}=require('playwright');(async()=>{const [d,...ts]=process.argv.slice(2),b=await chromium.launch(),p=await b.newPage({viewport:{width:390,height:864},deviceScaleFactor:3});p.on('pageerror',e=>{console.error(e.message);process.exitCode=1});
await p.goto('file://'+__dirname+'/index.html');await p.evaluate(()=>document.fonts.ready.then(()=>Promise.all(['500','600','700'].map(w=>document.fonts.load(w+' 20px Fig')))));
for(const t of ts){const r=await p.evaluate(t=>draw(+t),t);console.log(t,r.map(Math.round).join(' / '));await p.screenshot({path:`${d}/${t}.png`})}await b.close()})()
