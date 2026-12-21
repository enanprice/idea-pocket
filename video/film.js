// Episode staging: every pose is a function of its number. Cast and sets come from clayton.js and narrator.js.
import * as THREE from 'three';
import * as K from './clayton.js'; import { drawPage, notes, NX, write } from './narrator.js'; import { clay, noise, rng } from './clay.js';
const { V, C, cl, ss, mix, back, jit, HX, PX, W, H, ctx, wide } = K, EP = new URLSearchParams(location.search).get('ep') || '01';
const [T, S0] = await Promise.all(['build/timeline.json', `episodes/${EP}/script.json`].map(async f => (await fetch(f)).json())), E = T.ev, FPS = T.fps, FULL = S0.typed.length;
K.scene.add(notes); const inS = (t, a, b) => t >= a - 1e-4 && t < b - 1e-4;
// leaves shaken off the plant
const fallM = clay('#6d9a3a', { ts: .5, side: THREE.DoubleSide }), fr = rng(21), fall = Array.from({ length: 40 }, (_, k) => { const o = K.M(K.leafGeo, fallM); o.castShadow = false; K.room.add(o); return { o, t: k < 14 ? E.s6 - .5 + k * .13 : E.s6b - .3 + (k - 14) * .1, x: -1.5 + 3 * fr(), z: .8 + 4.4 * fr(), s: .3 + .28 * fr(), w: fr() * 6, v: 1.5 + fr() * .8 }; });
const last = K.M(K.leafGeo, fallM, null, .42); K.room.add(last);
const anger = t => t < E.again ? .04 : t < E.s3 ? .1 : t < E.never ? .06 : t < E.s4 ? .16 : t < E.noone ? .08 : t < E.crack1 ? .1 + .2 * ss(E.noone, E.crack1, t) : t < E.crack2 ? .5 : t < E.s5 ? .72 : t < E.snap ? .1 + .12 * ss(E.line0, E.snap, t) : t < E.s6 ? .4 : t < E.down ? .85 : t < E.s6b ? 1.15 * Math.exp(-1.2 * (t - E.down)) + .45 : t < E.march ? .7 : t < E.s7 ? 1.3 * Math.exp(-1.1 * (t - E.march)) + .3 : t < E.s8 ? .03 : .04;
function stage(i) {
  const t = i / FPS, S = { t, day: 0, view: 'room' }, A = anger(t), breath = .05 * Math.sin(2 * Math.PI * t / T.dur * 11); K.idea.visible = false; K.ideaLight.intensity = 0; S.A = A;
  const p = { lie: 0, lid: [0, 0], look: [0, 0], brow: [0, 0], tilt: [0, 0, 0], mouth: 'flat', flat: 0, hands: null, hold: 0, dy: 0, nod: 0, squeeze: 0, clockT: 3, lampI: 0 };
  let sc = { ...wide }; const phoneOn = l => Object.assign(p, { hands: 1, hold: 1, lampI: l });
  const onHead = (x, y, o = {}) => K.setIdea(V(HX + x, y, -.4), { scale: .8, glow: S.day ? .6 : 1.1, ...o });
  if (t < E.s2 - 1e-4) {                                                              // 1  something stirs
    const o1 = back((t - E.eye1 + .08) / .25), o2 = back((t - E.eye2 + .08) / .25), L = t - E.eye2; Object.assign(p, { lie: 1, lid: [1 - (t >= E.eye1 ? o1 : 0), 1 - (t >= E.eye2 ? o2 : 0)], look: L < 0 ? [.35, -.1] : L < .4 ? [0, 0] : L < .75 ? [-.8, 0] : L < 1.1 ? [.8, .05] : [0, .1], mouth: L < 0 ? 'smile' : L < .4 ? 'flat' : 'wonky' }); p.brow = p.lid.map(l => l < .5 ? .12 : 0);
    sc.pos = sc.pos.clone().lerp(sc.at, ss(.3, E.s2, t) * .06);
  } else if (t < E.s3 - 1e-4) {                                                       // 2  bolt upright, phone, idea, "Again."
    const u = t - E.s2, b = t - E.pop, pop = b >= -1e-4, k = back((b + .083) / .33), h = ss(1.0, 1.35, u), ag = t >= E.again - 1e-4; p.lie = 1 - back(u / .48); p.dy = u < .6 ? .1 * Math.sin(u * 20) * Math.exp(-5 * u) : 0; p.hands = ss(.65, .95, u); p.hold = h; p.lampI = h * 2.6;
    sc.at = V(.06, mix(1.3, 1.62, ss(0, .4, u)), -.9); sc.pos = sc.pos.clone().lerp(sc.at, .06);
    p.lid = pop ? [-.25, -.25] : [-.12, -.12]; p.brow = pop ? [.17, .17] : [.1, .1]; p.mouth = pop ? (b > .8 ? 'grin' : 'o') : 'flat'; p.look = u < .5 ? [0, 0] : u < 1.15 ? [.75, -.45] : pop && b < 1.3 ? [0, .8] : [0, -.4]; p.tilt = pop && b < 1.3 ? [-.12, 0, 0] : [.06, 0, .03 + (b > 1.3 ? .04 * Math.sin(b * 9) : 0)];
    if (pop) { const hop = Math.abs(Math.sin(b * 5.2)) * .1 * (b > .35); K.setIdea(V(HX + .02, 3.05 + hop - .3 * (1 - k), -.2), { sq: mix(.4, 1, k) + (hop < .02 && b > .35 ? -.1 : 0), glow: b < .17 ? 1.9 : 1 + .08 * Math.sin(b * 19), tilt: .09 * Math.sin(b * 6), lift: hop > .02 ? [.05, .02] : [0, 0], scale: .4 + .45 * k }); }
    if (ag) sc = { pos: V(HX + .12, 2.85, 6.6), at: V(HX + .12, 2.12, -.6), fov: 38, lens: .05 };
    S.label = !ag && t > E.label - 1e-4 ? cl((t - E.label + .083) / .2) : 0;
  } else if (t < E.s3b - 1e-4) { S.view = 'phone'; S.typing = inS(t, E.type1, E.typed1); S.n = Math.round(FULL * cl((t - E.type1 + .08) / (E.typed1 - E.type1 - .05))); }
  else if (t < E.s4 - 1e-4) {                                                         // 3b deeply satisfied with that
    const nv = t >= E.never - 1e-4, u = t - (nv ? E.never : E.s3b); phoneOn(2.7); p.lid = [0, 0]; p.cheer = nv ? .7 : 0; p.look = [0, u < .7 && !nv ? -.5 : nv ? .1 : -.1]; p.mouth = 'smile'; p.brow = nv ? [.12, .12] : [.05, .05]; p.nod = nv ? .05 * Math.max(0, Math.sin(u * 7)) * (u < 1.4) : 0; p.tilt = [nv ? -.04 : .08, 0, nv ? .07 : -.04];
    sc = nv ? { pos: V(HX + .1, 2.75, 5.6 - .15 * u), at: V(HX + .1, 2.1, -.6), fov: 37, lens: .05 } : { pos: V(HX + .16, 3.0, 7.5), at: V(HX + .16, 2.02, -.6), fov: 38, lens: .05 };
    onHead(0, 2.86 - p.nod, { sq: 1 - .08 * Math.max(0, Math.sin(t * 8)), tilt: .08 * Math.sin(t * 4) });
  } else if (t < E.s5 - 1e-4) {                                                       // 4  certain
    S.day = 1; const u = t - E.s4, n = t - E.noone; Object.assign(p, { flat: 1, clockT: 8, hips: 1, mouth: 'smile', cheer: .75, lid: [.1, .1], brow: [.13, .13], look: [0, .25], dy: .05 * Math.sin(u * 3) }); p.tilt = [-.12 - .03 * Math.sin(u * 3), .1 * Math.sin(u * 1.6), .05];
    if (n >= 0) { p.lid = [1, 1]; p.nod = .06 * Math.max(0, Math.sin(n * 5)); }
    if (t >= E.crack1 - 1e-4) { p.lid = [0, 0]; p.look = [.7, .3]; p.mouth = 'grin'; }
    if (t >= E.crack2 - 1e-4) { p.lid = [0, 0]; p.look = [-.6, .35]; p.tilt[1] = -.25; p.mouth = 'smile'; }
    if (n < 0) sc.at = V(.06, 1.45, -.9); else sc = t < E.crack1 - 1e-4 ? { pos: V(HX + .3, 2.85, 8.2 - .25 * n), at: V(HX + .3, 1.95, -.6), fov: 37, lens: .05 } : t < E.crack2 - 1e-4 ? { pos: V(HX + .1, 2.75, 6.3), at: V(HX + .1, 2.1, -.6), fov: 37, lens: .05 } : { pos: V(HX + .05, 2.6, 4.9), at: V(HX + .05, 2.08, -.6), fov: 37, lens: .05 };
    onHead(-.12, 2.85 + p.dy - p.nod, { tilt: -.12 + .06 * Math.sin(u * 3), sq: 1 + .05 * Math.sin(u * 6) });
  } else if (t < E.s6 - 1e-4) {                                                       // 5  the field notebook
    S.view = 'notes'; S.day = 1; const br = t - E.snap, un = cl((t - E.line0) / (E.snap - E.line0)) ** .85; write(drawPage(S0.notebook, un), i, un, br >= -1e-4 ? br + .04 : -1, 1 - ss(E.line0 - .5, E.line0 - .04, t)); S.tilt = 1 - back((t - E.s5 + .04) / .55);
  } else if (t < E.s7 - 1e-4) {                                                       // 6  the plant loses it; he hums
    S.day = 1; const b = t >= E.s6b - 1e-4, u = t - E.s6; Object.assign(p, { flat: 1, clockT: 8, hips: !b, mouth: 'smile', cheer: .75, lid: b ? [.05, .05] : [1, 1], brow: [.13, .13], look: [-.5, .35], tilt: [-.08, b ? -.45 : .35 * Math.sin(u * 2.2), .12 * Math.sin(u * 4.5)] }); if (b) Object.assign(p, { hands: 1, hold: 1, look: [-.2, -.5], tilt: [.12, -.3, .1 * Math.sin(u * 4.5)] });
    sc = !b ? (t < E.down - 1e-4 ? { pos: V(HX + .2, 2.95, 8.4), at: V(HX + .2, 1.8, -.6), fov: 38, lens: .05 } : { pos: V(HX + .1, 2.8, 6.4), at: V(HX + .1, 2.02, -.6), fov: 38, lens: .05 }) : t < E.march - 1e-4 ? { pos: V(.1, 3.3, 9), at: V(.1, 1.35, -.9), fov: 38, lens: .05 } : { pos: V(HX + .1, 2.8, 6.6), at: V(HX + .1, 1.95, -.6), fov: 38, lens: .05 };
    onHead(-.12, 2.85, { sq: 1 + .1 * Math.sin(i * 2.1) * A, tilt: .2 * Math.sin(i * 1.7) * A });
  } else if (t < E.s8 - 1e-4) {                                                       // 7  he's seen me
    S.day = 1; const k = ss(E.turn, E.turn + 1.2, t), B = Math.round((t - E.blink) * FPS), bl = B < 0 || B > 4 ? 0 : [.6, 1, 1, .7, .3][B]; Object.assign(p, { flat: 1, clockT: 8, mouth: k < .45 ? 'smile' : 'flat' }); phoneOn(0); p.tilt = [mix(.2, -.04, k), mix(-.62, 0, k), mix(.08, .04, k)]; p.look = [mix(-.5, 0, ss(E.turn - .1, E.turn + .5, t)), mix(-.6, 0, k)];
    p.lid = [bl, bl]; p.brow = [mix(.1, .03, k), mix(.1, B > 5 ? .12 : .05, k)]; sc = { pos: V(HX + .14, 2.62, 6.7 - .5 * ss(E.s7, E.s8, t)), at: V(HX + .1, 1.93, -.6), fov: 37, lens: .05 }; onHead(-.2, 2.83, { tilt: mix(-.1, .1, k), yaw: 0 });
  } else {                                                                            // 8  he'll sleep now
    const u = t - E.s8, D = T.dur - E.s8; S.day = 1 - ss(.15, 2.4, u); p.lie = ss(1.0, 2.3, u); p.flat = 1 - ss(1.5, 3, u); p.clockT = 8 + 7 * ss(.2, D - .3, u); p.lid = [ss(.6, 1.9, u), ss(.5, 1.7, u)].map(v => mix(.15, 1, v)); p.droop = .3; p.brow = [.09, .09]; p.mouth = u > 2.3 ? 'smile' : 'flat'; p.tilt = [.05 * (1 - p.lie), 0, -.06 * (1 - p.lie)]; p.look = [.35 * p.lie, -.1]; p.spin = p.clockT < 14.99;
    if (u < 1.1) { const q = cl((u - .25) / .7); K.setIdea(V(HX - .2 - .9 * q, 2.83 + 1.6 * q - 3.6 * q * q, mix(-.4, -1.75, ss(.2, .7, q))), { scale: .8, glow: .6 * (1 - .6 * q), tilt: .5 * q }); }   // clocks off behind the headboard
  }
  K.pose(p, i, breath); const L = Object.assign(K.roomLight(S.day, p.lampI), sc), sh = (k, a) => jit(i, k, a * A);
  if (S.view === 'phone') { K.drawNote(S0.typed, S.n, S.typing || i % 12 < 7); const r = rng(i * 31 + 7); K.scr.material.color.setScalar(1.3); K.thumbs.forEach((g, k) => { const s = g.userData.s, down = S.typing && (i + k) % 2 === 0; g.rotation.set(-.42, 0, s * .42); g.position.set(s * (S.typing ? .22 + r() * .5 : .62), S.typing ? -1.42 - r() * .42 : -1.8, down ? .3 : .5); });
    Object.assign(L, { pos: V(PX, -.02, 7.6), at: V(PX, 0, 0), fov: 31.6, lens: .03, sunP: V(PX - 5, 6, 9), sunT: V(PX, -.2, 0), sunA: .34, mid: V(PX, 0, 0), lampI: 1.6, lampP: V(PX, .3, 3), lampT: V(PX, -1.6, 0), reach: 0 }); }
  if (S.view === 'notes') Object.assign(L, { pos: V(NX, 3.4 * S.tilt, 7.6), at: V(NX, 3.9 * S.tilt, 0), fov: 31.6, lens: .04, sunP: V(NX - 5, 6, 9), sunT: V(NX, 0, 0), sunA: .34, sunI: 3.3, mid: V(NX, 0, 0) });
  const big = S.view === 'room' ? 1 : .35; L.pos = L.pos.clone().add(V(sh(80, .34 * big), sh(81, .3 * big), 0)); L.at = L.at.clone().add(V(sh(82, .3 * big), sh(83, .32 * big), 0)); L.roll = sh(84, .11 * big);
  for (const f of fall) { const u = t - f.t; f.o.visible = S.view === 'room' && u > 0 && t < E.s7 + .9 && t >= E.s6 - 1e-4; f.o.position.set(f.x + .35 * Math.sin(u * 3 + f.w), 4.6 - f.v * u * 1.35, f.z); f.o.rotation.set(1.1 * Math.sin(u * 3.1 + f.w), u * 1.7 + f.w, 1.2 * Math.sin(u * 2.3 + f.w)); f.o.scale.setScalar(f.s); }
  { const u = cl((t - E.turn - .2) / 1.55); last.visible = inS(t, E.turn, E.s8); last.position.set(HX + .42 + .3 * Math.sin(u * 7) * (1 - u), mix(4.4, 2.63, u), -.05); last.rotation.set(-.9 + .5 * Math.sin(u * 9) * (1 - u), 0, -1.35 + Math.sin(u * 7) * (1 - u)); }
  K.room.visible = S.view === 'room'; K.close.visible = S.view === 'phone'; notes.visible = S.view === 'notes'; S.L = L; return S;
}
// ---------------------------------------------------------------- lettering
const CREAM = '#fff0cf', INK = '#1d120b', CX = 525, SIZE = { hushed: 76, proud: 78, flat: 76, calm: 80, tight: 83, gritted: 87, forced: 84, cracking: 95, exploding: 104, exploding_big: 114, whisper: 62, defeated: 76 };
function inked(s, x, y, lw) { const m = ctx.measureText(s), b = [x - m.actualBoundingBoxLeft - lw / 2, y - m.actualBoundingBoxAscent - lw / 2, x + m.actualBoundingBoxRight + lw / 2, y + m.actualBoundingBoxDescent + lw / 2]; if (b[0] < 90 || b[1] < 260 || b[2] > 960 || b[3] > 1500) throw Error(`"${s}" leaves the safe zone: ${b.map(Math.round)}`); ctx.save(); ctx.lineJoin = 'round'; ctx.strokeStyle = INK; ctx.lineWidth = lw; ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 5; ctx.strokeText(s, x, y); ctx.restore(); ctx.fillStyle = CREAM; ctx.fillText(s, x, y); }
function letter(S) {
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  if (S.label) {                                                                      // field-guide tag; the number is "number" in script.json
    const x = 622, y = 668, w = 334, h = 246; ctx.save(); ctx.globalAlpha = S.label; ctx.strokeStyle = CREAM; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(x + 40, y + h - 6); ctx.lineTo(560, 965); ctx.stroke(); ctx.fillStyle = CREAM; ctx.beginPath(); ctx.arc(560, 965, 11, 0, 7); ctx.fill();
    ctx.translate(x, y); ctx.rotate(-.018); ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 16; ctx.shadowOffsetY = 6; ctx.fillStyle = '#f3e6c8'; ctx.beginPath(); ctx.roundRect(0, 0, w, h, 10); ctx.fill(); ctx.shadowColor = 'transparent'; ctx.strokeStyle = '#8a6b3f'; ctx.lineWidth = 3; ctx.strokeRect(10, 10, w - 20, h - 20); ctx.beginPath(); ctx.moveTo(40, 66); ctx.lineTo(w - 40, 66); ctx.stroke();
    ctx.fillStyle = '#7a4a20'; ctx.font = 'italic 600 38px Garamond'; ctx.fillText(`Field notes, no. ${S0.number}`, w / 2, 52); ctx.fillStyle = '#33220f'; S0.label.forEach((l, k) => { ctx.font = `italic 600 ${k ? 48 : 58}px Garamond`; ctx.fillText(l, w / 2, 120 + k * 50); }); ctx.restore();
  }
  if (S.t < 3 - 1e-4) { ctx.font = '70px Young'; S0.hook.forEach((l, k) => inked(l, CX, 338 + k * 84, 16)); }
  const c = T.caps.find(c => inS(S.t, c[0], c[1])); if (c) { const z = SIZE[c[3]]; ctx.font = `${z}px Young`; inked(c[2], CX, 1432, z * .22); }
}
window.frame = (i, cover) => {
  const S = stage(i), d = S.day; K.grade.k.value = i % 13; K.shoot(S.L); const { leaves, R, lf, lx } = K, sway = k => .035 * Math.sin(2 * Math.PI * S.t / T.dur * 9 + k * 1.3) + jit(i, 90 + k, .55 * S.A ** 1.3);
  K.leafMat.color.copy(C('#2f6a5a').lerp(C('#5d7a2c'), d)); K.leafKey.color.copy(C('#4f7fe0').lerp(C('#ffc768'), d)); K.leafKey.intensity = mix(1.3, 2.6, d); K.leafAmb.intensity = mix(.6, .9, d);
  leaves.forEach((o, k) => { const u = o.userData, p = S.view === 'room' ? 1 : 1.2; o.rotation.set(0, k % 2 ? .4 : -.4, -u.r + sway(k)); o.position.set(u.x * p + jit(i, 120 + k, .12 * S.A), u.y * p + jit(i, 150 + k, .12 * S.A), 0); });
  R.setSize(W / 4, H / 4, false); R.setClearColor(0, 0); R.render(K.hide, K.hideCam); lx.clearRect(0, 0, lf.width, lf.height); lx.drawImage(R.domElement, 0, 0); R.setSize(W, H, false);
  ctx.filter = 'blur(13px)'; ctx.drawImage(lf, -30, -30, W + 60, H + 60); ctx.filter = 'none';
  const v = ctx.createRadialGradient(W / 2, H * .47, H * .3, W / 2, H * .47, H * .62); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, d > .5 ? 'rgba(30,10,0,.32)' : 'rgba(0,2,12,.42)'); ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
  if (cover) { ctx.textAlign = 'center'; ctx.font = '122px Young'; S0.cover.forEach((l, k) => inked(l, CX, 1310 + k * 132, 27)); } else letter(S);
  return K.out.toDataURL('image/png');
};
await Promise.all(['92px Young', 'italic 600 54px Garamond', '800 90px Nunito', '90px Hand'].map(f => document.fonts.load(f)));
ctx.textAlign = 'center'; const tooWide = []; for (const c of T.caps) { ctx.font = `${SIZE[c[3]]}px Young`; try { inked(c[2], CX, 1432, SIZE[c[3]] * .22); } catch (e) { tooWide.push(e.message); } } if (tooWide.length) throw Error(tooWide.join('; '));   // fail before rendering, not halfway
window.ready = true;
