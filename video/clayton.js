import * as THREE from 'three';
import { clay, knit, lump, noise, rng, boil } from './clay.js';
// Clayton, his bedroom, his phone, the idea, the plant we film from, and the light. Shared by every episode.
const SAMPLES = +(new URLSearchParams(location.search).get('n') || 16); export const W = 1080, H = 1920;
const V = (x, y, z) => new THREE.Vector3(x, y, z), C = c => new THREE.Color(c), G = (...k) => { const g = new THREE.Group; k.length && g.add(...k); return g; };
const cl = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), ss = (a, b, t) => { t = cl((t - a) / (b - a)); return t * t * (3 - 2 * t); }, mix = (a, b, t) => a + (b - a) * t;
const back = t => { t = cl(t); return 1 + 2.6 * (t - 1) ** 3 + 1.6 * (t - 1) ** 2; };                // overshoot
const M = (g, m, p, s, r) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; p && o.position.set(...p); s && o.scale.set(...[s].flat().length > 1 ? s : [s, s, s]); r && o.rotation.set(...r); return o; };
const ball = (r, amp = r * .05, f = 2 / r, d = 48) => lump(new THREE.SphereGeometry(r, d, d * .75 | 0), amp, f);
const tube = (pts, r, seg = 24, rad = 12) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => p.isVector3 ? p : V(...p))), seg, r, rad);
const sausage = (pts, r, seg = 28, rad = 12) => { const g = tube(pts, r, seg, rad), p = g.attributes.position, c = new THREE.CatmullRomCurve3(pts.map(p => V(...p))), o = V(0, 0, 0), q = V(0, 0, 0); for (let i = 0; i <= seg; i++) { const e = Math.abs(2 * i / seg - 1), k = Math.sqrt(Math.max(1e-4, 1 - e ** 6)); c.getPointAt(i / seg, o); for (let j = 0; j <= rad; j++) { const n = i * (rad + 1) + j; q.fromBufferAttribute(p, n).sub(o).multiplyScalar(k).add(o); p.setXYZ(n, q.x, q.y, q.z); } } return g; };   // tapered, closed ends
function slab(w, h, d, r, amp = .03, f = 1.6, n = 10) {        // rounded, hand-rolled box
  const g = new THREE.BoxGeometry(w, h, d, n, n, n), p = g.attributes.position, nn = g.attributes.normal, b = V(w / 2 - r, h / 2 - r, d / 2 - r), v = V(0, 0, 0), q = V(0, 0, 0);
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); q.copy(v).clamp(b.clone().negate(), b); v.sub(q); if (v.lengthSq() > 1e-9) v.normalize(); nn.setXYZ(i, v.x, v.y, v.z); v.multiplyScalar(r).add(q); p.setXYZ(i, v.x, v.y, v.z); }
  return lump(g, amp, f);
}
// ---------------------------------------------------------------- materials
const peach = clay('#f0ab84', { ts: .6 }), blush = clay('#ea8c72'), orange = clay('#e2662a', { ts: .9, bump: .7 }), white = clay('#fbf6ea', { ts: .35, bump: .3, rough: .4 }), black = clay('#14110f', { rough: .28, bump: .2 }),
  lash = clay('#8f4a34'), dark = clay('#4c1f1c'), tooth = clay('#f7efdc'), wool = knit('#e0a02c', 5, 3), sleeve = knit('#e0a02c', 2, 2, Math.PI / 2), rib = knit('#c98a1f', 14, 1);
const blue = clay('#5f86a6', { ts: .32, bump: .7 }), cream = clay('#efe3ca', { ts: .4 }), wall = clay('#b79c8c', { ts: .2, bump: .9 }), wood = clay('#8a5a3a', { ts: .4 }), wood2 = clay('#a06c45', { ts: .4 }), red = clay('#c8452f', { ts: .8 }), floor = clay('#6e4a36', { ts: .25 }), slate = clay('#3a4150', { ts: .7, rough: .45 });
// ---------------------------------------------------------------- bedroom
const scene = new THREE.Scene, room = G(), HX = -.5; scene.add(room);
room.add(M(lump(new THREE.PlaneGeometry(14, 12, 60, 50), .09, .7), wall, [0, 2, -2.7]), M(lump(new THREE.PlaneGeometry(14, 12, 30, 30), .04, 1), floor, [0, -1.7, 2], 1, [-Math.PI / 2, 0, 0]));
for (let i = 0; i < 5; i++) room.add(M(slab(.72, 2.5 + [0, .16, .24, .15, .02][i], .28, .12), i % 2 ? wood : wood2, [-1.95 + i * .7, .75, -2.25]));
room.add(M(slab(4.2, 1.1, 7, .25, .04), cream, [-1.0, -.42, 1.6]), M(slab(2.1, .62, 1.15, .28, .07, 1.8, 16), cream, [HX, .5, -1.5], 1, [.5, 0, .02]));
const stand = G(M(slab(1.15, 1.9, 1.1, .12), wood2, [0, -.75, 0]), M(slab(.86, .5, .1, .05), wood, [0, -.25, .56]), M(ball(.085), cream, [0, -.25, .68])); stand.position.set(1.42, 0, -1.25); room.add(stand);
const clock = G(), hourHand = G(M(slab(.075, .27, .05, .025, .006, 5, 4), black, [0, .1, 0])), minHand = G(M(slab(.055, .38, .05, .025, .006, 5, 4), black, [0, .155, 0]));
{ const face = lump(new THREE.CylinderGeometry(.43, .43, .06, 48, 2), .008, 4), body = lump(new THREE.CylinderGeometry(.5, .47, .3, 48, 4), .02, 3);
  clock.add(M(body, red, [0, 0, 0], 1, [Math.PI / 2, 0, 0]), M(face, white, [0, 0, .15], 1, [Math.PI / 2, 0, 0]), M(new THREE.TorusGeometry(.46, .055, 12, 48), red, [0, 0, .16]));
  for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; clock.add(M(ball(i % 3 ? .018 : .036, .002, 9, 12), i % 3 ? wood : red, [Math.sin(a) * .355, Math.cos(a) * .355, .2])); }
  for (const s of [-1, 1]) clock.add(M(lump(new THREE.SphereGeometry(.17, 24, 12, 0, 7, 0, 1.6), .008, 5), orange, [s * .3, .47, 0], 1, [0, 0, -s * .55]), M(ball(.075), red, [s * .3, -.47, .05]));
  clock.add(M(tube([[-.12, .5, 0], [0, .72, 0], [.12, .5, 0]], .03), red), M(ball(.05, .004), black, [0, 0, .24])); hourHand.position.z = .2; minHand.position.z = .225; clock.add(hourHand, minHand); }
clock.position.set(1.36, .8, -1.25); clock.rotation.set(-.12, -.12, .03); room.add(clock);
// duvet: a height field, remodelled every pose
const DU = 66, DV = 74, duvet = M(new THREE.PlaneGeometry(1, 1, DU, DV), blue), hem = M(new THREE.BufferGeometry, cream), quilt = G(); room.add(duvet, hem, quilt);
for (let i = 0; i < 26; i++) quilt.add(M(ball(.05, .006, 9, 12), cream));
export function duvetY(x, z, k, zE, breath) {                         // k = 1 tucked in to the chin, 0 pushed down to the waist
  const dx = (x - HX), body = mix(0, .5 + breath, k) * Math.exp(-((dx / .95) ** 2)) * ss(3, .2, z) * ss(-1, .5, z), legs = .34 * Math.exp(-(((Math.abs(dx) - .36) / .36) ** 2)) * ss(-.6, .6, z) * ss(4.4, 3.4, z), feet = .3 * Math.exp(-(((Math.abs(dx) - .4) / .3) ** 2) - ((z - 3.2) / .45) ** 2);
  const edge = Math.sqrt(cl((z - zE) / .3)), drop = -1.5 * ss(.72, 1.1, x);
  return .14 + .2 * edge + Math.max(body, legs) + feet + drop + .11 * noise(x * 1.7, z * 1.7, 4) + .05 * noise(x * 4 + z * 1.4, z * 3.3, 8) * (1 + k);
}
function setDuvet(k, zE, breath) {
  const p = duvet.geometry.attributes.position, X = u => mix(-3, 1.12, u), Z = v => mix(zE, 5.2, v ** 1.25);
  for (let j = 0; j <= DV; j++) for (let i = 0; i <= DU; i++) { const x = X(i / DU), z = Z(j / DV) + .06 * noise(x * 2, 3, 7) * (1 - j / DV); p.setXYZ(j * (DU + 1) + i, x, duvetY(x, z, k, zE, breath), z); }
  p.needsUpdate = true; duvet.geometry.computeVertexNormals(); const n = duvet.geometry.attributes.normal; if (n.getY(DU * 20) < 0) { for (let i = 0; i < n.array.length; i++) n.array[i] *= -1; }
  hem.geometry.dispose(); hem.geometry = lump(tube(Array.from({ length: 24 }, (_, i) => { const x = X(i / 23); return V(x, duvetY(x, zE + .1, k, zE, breath) + .03, zE + .06 + .06 * noise(x * 2, 3, 7)); }), .13, 70, 14), .02, 2.5);
  quilt.children.forEach((q, i) => { const x = -2.1 + (i % 4) * .78 + (i / 4 | 0) % 2 * .39, z = .75 + (i / 4 | 0) * .62; q.position.set(x, duvetY(x, z, k, zE, breath) + .015, z); q.visible = x < .7; });
}
duvet.material.side = THREE.DoubleSide;
// ---------------------------------------------------------------- the human
const head = G(), torso = G(), human = G(torso, head); room.add(human);
head.add(M(lump(new THREE.SphereGeometry(.82, 72, 54), .045, 1.7), peach, null, [1, .97, .94]));
for (const s of [-1, 1]) head.add(M(ball(.17), peach, [s * .81, -.04, 0], [.6, 1, .8]), M(ball(.08, .004), blush, [s * .86, -.04, .06], [.5, 1, .7]), M(ball(.15, .006), blush, [s * .48, -.24, .575], [1, .72, .32], [.2, s * .6, 0]));
head.add(M(ball(.125, .012), blush, [0, -.1, .8], [1.05, .9, .9]));
const eyes = [-1, 1].map(s => {
  const g = G(M(ball(1, .015, 2, 40), white)), under = M(new THREE.SphereGeometry(1.06, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), clay('#eda27b', { ts: .3, side: THREE.DoubleSide })), lid = G(M(new THREE.SphereGeometry(1.1, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), clay('#eda27b', { ts: .3, side: THREE.DoubleSide })), M(new THREE.TorusGeometry(1.1, .055, 10, 48), lash, null, 1, [Math.PI / 2, 0, 0]));
  const pupil = M(ball(.066, .003, 9, 24), black, null, [1, 1.1, .45]); g.position.set(s * .275, .12, .66); g.scale.set(.24, .33, .17); g.rotation.y = s * .16; g.add(lid, under); head.add(g, pupil);
  const brow = M(lump(sausage([[-.17, -.025, 0], [0, .035, .035], [.17, -.02, 0]], .055), .012, 7), orange); head.add(brow); return { s, g, lid, under, pupil, brow };
});
const mouthTube = (pts, r = .03) => M(lump(sausage(pts.map(([x, y]) => [x, y, .775 - .5 * x * x - .55 * (y + .4) ** 2 - .035]), r), .004, 8), dark);
const mouths = { flat: mouthTube([[-.11, -.405], [0, -.4], [.12, -.41]]), smile: mouthTube([[-.2, -.35], [-.1, -.42], [.02, -.44], [.13, -.41], [.21, -.34]]), wonky: mouthTube([[-.16, -.42], [-.06, -.38], [.04, -.43], [.15, -.385]]), frown: mouthTube([[-.13, -.45], [0, -.395], [.13, -.45]]),
  o: M(ball(.075, .006), dark, [0, -.42, .7], [.9, 1.15, .5]), grin: G(M(ball(.2, .012), dark, [0, -.42, .665], [1.15, .72, .42], [.2, 0, 0]), M(slab(.32, .075, .07, .03, .006, 6, 4), tooth, [0, -.345, .73], 1, [.1, 0, 0])) };
head.add(...Object.values(mouths));
const hair = [], hr = rng(5); { // clumps grow outward from the scalp; "flat" combs them over one side
  head.add(M(lump(new THREE.SphereGeometry(.87, 48, 24, 0, 7, 0, 1.25), .05, 3), orange, [0, .03, -.07], 1, [-.66, 0, 0]));
  const add = (th, ph, len, r) => { const g = new THREE.LatheGeometry(Array.from({ length: 17 }, (_, i) => { const t = i / 16; return new THREE.Vector2(Math.max(.0005, r * Math.sqrt(1 - t ** 5) * (1 - .62 * t) * Math.sqrt(Math.min(1, .25 + t * 4))), t * len); }), 20), p = g.attributes.position, b = (hr() - .5) * .8; for (let i = 0; i < p.count; i++) { const t = p.getY(i) / len; p.setX(i, p.getX(i) + b * t * t * len); } lump(g, .02, 5);
    const d = V(Math.sin(th) * Math.sin(ph), Math.cos(th), Math.sin(th) * Math.cos(ph)), o = M(g, orange, d.clone().multiplyScalar(.74).toArray()), wild = d.clone().add(V((hr() - .5) * .9, .25 + hr() * .3, (hr() - .5) * .6)).normalize(), flat = V(-1 + .25 * d.x, .1 + .75 * d.y - .5 * Math.max(0, -d.x), .3 * d.z).normalize(), up = V(0, 1, 0);
    head.add(o); hair.push({ o, a: new THREE.Quaternion().setFromUnitVectors(up, wild), b: new THREE.Quaternion().setFromUnitVectors(up, flat) }); return hair.at(-1); };
  for (const [th, n, ph0, sp] of [[.1, 2, 0, 6.28], [.45, 7, .5, 5.3], [.8, 9, .95, 4.4], [1.15, 8, 1.5, 3.3]]) for (let i = 0; i < n; i++) add(th + hr() * .1, ph0 + sp * i / n + hr() * .25, .4 + hr() * .16, .15 + hr() * .045);
  const lone = add(.25, 2.2, .72, .09); lone.b = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), V(.3, 1, .05).normalize()); lone.lone = 1; }
{ const g = new THREE.SphereGeometry(1, 64, 48), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i), w = 1 - .22 * ss(.1, 1, y); p.setXYZ(i, p.getX(i) * .78 * w, y * .92 + .5, p.getZ(i) * .6 * w); } torso.add(M(lump(g, .07, 1.9), wool)); }
torso.add(M(lump(new THREE.TorusGeometry(.36, .13, 16, 48), .02, 4), rib, [0, 1.3, .03], [1, .85, 1], [Math.PI / 2 - .1, 0, 0]));
const arms = [-1, 1].map(s => { const a = M(new THREE.BufferGeometry, sleeve), cuff = M(lump(new THREE.TorusGeometry(.17, .07, 12, 28), .012, 5), rib), hand = G(M(ball(.185, .014), peach, null, [.9, 1.05, .75]), M(ball(.08, .006), peach, [-s * .15, .08, .05], [.8, 1.4, .8], [0, 0, s * .5])); human.add(a, cuff, hand); return { s, a, cuff, hand }; });
function setArm(A, h, bend = .35, show = true) {
  A.a.visible = A.cuff.visible = A.hand.visible = show; if (!show) return;
  const m = torso.matrix, sh = V(A.s * .6, .98, .02).applyMatrix4(m), el = sh.clone().lerp(h, .5).add(V(A.s * bend, -.28, 0)), c = new THREE.QuadraticBezierCurve3(sh, el, h);
  const g = new THREE.TubeGeometry(c, 22, 1, 18), p = g.attributes.position, q = V(0, 0, 0), o = V(0, 0, 0); for (let i = 0; i <= 22; i++) { c.getPointAt(i / 22, o); const r = mix(.265, .19, i / 22); for (let j = 0; j <= 18; j++) { const k = i * 19 + j; q.fromBufferAttribute(p, k).sub(o).multiplyScalar(r).add(o); p.setXYZ(k, q.x, q.y, q.z); } }
  A.a.geometry.dispose(); A.a.geometry = g; const d = c.getTangentAt(1); A.cuff.position.copy(h); A.cuff.quaternion.setFromUnitVectors(V(0, 0, 1), d); A.hand.position.copy(h).addScaledVector(d, .17); A.hand.quaternion.setFromUnitVectors(V(0, 1, 0), d);
}
const phone = G(M(slab(.62, 1.06, .1, .05, .008, 3), slate), M(ball(.055, .003, 9, 16), black, [.18, .38, -.06], [1, 1, .4])), glowMat = new THREE.MeshBasicMaterial({ color: '#9cc8ff' }); phone.add(M(new THREE.PlaneGeometry(.52, .94), glowMat, [0, 0, .078])); room.add(phone);
// ---------------------------------------------------------------- the idea
const idea = G(), bulbMat = clay('#ffcf4a', { ts: 1.2, bump: .45, emissive: '#ff8c12', emissiveIntensity: 1 }), ideaBody = G(), ideaLight = new THREE.PointLight('#ffa23a', 0, 5, 1.3); {
  const pr = [[.001, .62], [.12, .605], [.23, .53], [.285, .41], [.27, .28], [.2, .16], [.135, .06], [.125, 0]].map(p => new THREE.Vector2(...p)), sp = new THREE.SplineCurve(pr).getPoints(28).reverse();
  ideaBody.add(M(lump(new THREE.LatheGeometry(sp, 40), .016, 5), bulbMat)); for (let i = 0; i < 3; i++) ideaBody.add(M(lump(new THREE.TorusGeometry(.105 - i * .012, .035, 10, 26), .005, 9), slate, [0, -.03 - i * .055, 0], 1, [Math.PI / 2 + .08, 0, 0]));
  ideaBody.add(M(ball(.075, .004), slate, [0, -.17, 0], [1, .6, 1])); idea.add(ideaBody); }
const c2 = document.createElement('canvas'); c2.width = c2.height = 128; { const g = c2.getContext('2d'), r = g.createRadialGradient(64, 64, 8, 64, 64, 64); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.35, 'rgba(255,255,255,.35)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); }
const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c2), color: '#ff9a2e', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); halo.position.set(0, .33, -.1); ideaBody.add(halo);
const legs = [-1, 1].map(s => { const l = M(new THREE.BufferGeometry, slate), f = M(ball(.075, .006, 9, 20), slate, null, [1, .62, 1.5]); idea.add(l, f); return { s, l, f }; }); room.add(idea, ideaLight);
export function setIdea(p, { sq = 1, lift = [0, 0], fwd = [0, 0], tilt = 0, yaw = 0, glow = 1, scale = 1, hip = .42 } = {}) {
  idea.visible = true; idea.position.copy(p); idea.scale.setScalar(scale); idea.rotation.set(0, yaw, 0); ideaBody.position.y = hip * sq; ideaBody.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq)); ideaBody.rotation.z = tilt;
  legs.forEach((L, i) => { const f = V(L.s * .1, .03 + lift[i], .02 + fwd[i]), h = V(L.s * .055, hip * sq - .13, 0); L.f.position.copy(f); L.l.geometry.dispose(); L.l.geometry = tube([h, h.clone().lerp(f, .5).add(V(L.s * .035, 0, .05)), f], .032, 10, 8); });
  bulbMat.emissiveIntensity = .5 * glow; halo.material.opacity = .5 * glow; halo.scale.setScalar(1.7); ideaLight.position.copy(p).add(V(0, .75 * scale, .95)); ideaLight.intensity = 1.15 * glow;
}
// ---------------------------------------------------------------- phone close-up set, parked far from the bedroom
const close = G(), PX = 60; close.position.x = PX; scene.add(close);
const sc = document.createElement('canvas'); sc.width = 1000; sc.height = 1960; const sg = sc.getContext('2d'), scT = new THREE.CanvasTexture(sc); scT.colorSpace = THREE.SRGBColorSpace; scT.anisotropy = 8; scT.generateMipmaps = false; scT.minFilter = THREE.LinearFilter;
const scr = new THREE.Mesh(new THREE.PlaneGeometry(1.98, 1.98 * 1.96), new THREE.MeshBasicMaterial({ map: scT, transparent: true })), keyMat = clay('#c9d3dc', { ts: .9 }), keys = G();
close.add(M(slab(2.24, 4.4, .24, .11, .012, 2, 24), slate, [0, -.42, -.13]), M(lump(new THREE.PlaneGeometry(6, 8, 60, 80), .22, 1.1), blue, [0, 0, -.9]), scr, keys); scr.position.set(0, -.293, .025); keys.position.y = -.24;
keys.add(M(slab(1.98, 1.24, .06, .03, .01, 2, 12), clay('#8d9cab', { ts: .5 }), [0, -1.52, .035]));
for (let r = 0; r < 4; r++) for (let i = 0, n = [8, 7, 6, 1][r]; i < n; i++) keys.add(M(slab(r == 3 ? 1.1 : .2, .22, .09, .04, .008, 5, 5), keyMat, [(i - (n - 1) / 2) * .238, -1.1 - r * .285, .095]));
const thumbs = [-1, 1].map(s => { const g = G(M(lump(new THREE.CapsuleGeometry(.2, .75, 12, 28), .025, 2.6), peach, [0, -.42, 0]), M(ball(.13, .004, 3, 28), clay('#f8cdb2', { bump: .15, rough: .4 }), [0, 0, .165], [.9, 1.12, .5]), M(lump(new THREE.CylinderGeometry(.34, .4, .7, 28, 8), .02, 3), sleeve, [0, -1.25, 0])); g.userData.s = s; close.add(g); return g; });
export function drawNote(text, n, caret) {                      // a plain page, no app, no buttons
  const g = sg; g.clearRect(0, 0, 1000, 1960); g.fillStyle = '#dbe8f7'; g.beginPath(); g.roundRect(0, 0, 1000, 1960, 46); g.fill(); g.textBaseline = 'alphabetic'; g.font = '800 152px Nunito';
  const full = ['']; for (const w of text.split(' ')) { const t = (full.at(-1) + ' ' + w).trim(); if (g.measureText(t).width > 830) full.push(w); else full[full.length - 1] = t; }
  let left = n, y = 330, cx = 70, cy = y; g.fillStyle = '#152238'; full.forEach((l, i) => { const t = l.slice(0, Math.max(0, left)); g.fillText(t, 70, y + i * 180); if (t || !i) { cx = 70 + g.measureText(t).width; cy = y + i * 180; } left -= l.length + 1; });
  if (caret) { g.fillStyle = '#2f6aa8'; g.fillRect(cx + 14, cy - 122, 14, 148); } scT.needsUpdate = true;
}
// ---------------------------------------------------------------- hide leaves: drawn alone, then blurred like a long lens
const hide = new THREE.Scene, leafMat = clay('#3f6b35', { ts: .5, side: THREE.DoubleSide }), leafKey = new THREE.DirectionalLight('#fff', 2), leafAmb = new THREE.HemisphereLight('#fff', '#445', 1); leafKey.position.set(-3, 4, 5); hide.add(leafKey, leafAmb);
const leafGeo = (() => { const g = new THREE.PlaneGeometry(1, 1, 14, 28), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const t = p.getY(i) + .5, w = Math.sin(Math.PI * t ** .75) * .25 * (1 - .15 * t), x = p.getX(i) * 2; p.setXYZ(i, x * w, t, -.35 * t * t + .1 * Math.abs(x) * w * 3); } g.computeVertexNormals(); return lump(g, .015, 6); })();
const leaves = [[-1.25, -2.75, -.1, 1.85], [-.95, -2.7, .32, 1.25], [-1.5, -2.2, .3, 1.5], [1.2, -2.75, .12, 1.7], [.9, -2.75, -.38, 1.15], [1.5, -2.1, -.32, 1.4], [1.45, 2.45, 2.5, 1.35], [-1.5, 2.45, -2.6, 1.3],
  [-1.62, -1.1, .95, 1.0], [1.62, -.9, -1.0, .95], [-1.65, 1.5, 2.0, .95], [1.65, 1.25, -2.1, .9], [.55, 2.6, 2.95, .9], [-.7, 2.6, -2.95, .85]].map(([x, y, r, s]) => { const o = new THREE.Mesh(leafGeo, leafMat); o.position.set(x, y, 0); o.scale.setScalar(s); o.userData = { r, x, y }; hide.add(o); return o; });
const hideCam = new THREE.PerspectiveCamera(30, W / H, .1, 50); hideCam.position.z = 8;
// ---------------------------------------------------------------- light
const cookie = document.createElement('canvas'); cookie.width = cookie.height = 256; { const g = cookie.getContext('2d'); g.fillStyle = '#4a4a4a'; g.fillRect(0, 0, 256, 256); g.filter = 'blur(3px)'; g.fillStyle = '#fff'; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) g.fillRect(23 + i * 73, 23 + j * 73, 64, 64); }
const sun = new THREE.SpotLight('#fff', 1, 0, .3, .6, 0), dome = new THREE.DirectionalLight('#fff', 1), lamp = new THREE.SpotLight('#a4ccff', 0, 0, 1.15, .9, 0), fill = new THREE.HemisphereLight('#fff', '#fff', .3);
sun.map = new THREE.CanvasTexture(cookie); scene.add(sun, sun.target, dome, dome.target, lamp, lamp.target, fill);
for (const [l, s] of [[sun, 1536], [dome, 1024], [lamp, 1024]]) { l.castShadow = true; l.shadow.mapSize.set(s, s); l.shadow.bias = -.0006; l.shadow.normalBias = .035; }
Object.assign(dome.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 30 }); lamp.shadow.camera.near = .12;
// ---------------------------------------------------------------- renderer: average many jittered renders (soft light, lens blur, antialiasing in one go)
const R = new THREE.WebGLRenderer({ antialias: false, alpha: true, preserveDrawingBuffer: true }); R.setSize(W, H, false); R.shadowMap.enabled = true; R.shadowMap.type = THREE.BasicShadowMap; R.toneMapping = THREE.NoToneMapping;
const HF = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }, one = new THREE.WebGLRenderTarget(W, H, HF), sum = new THREE.WebGLRenderTarget(W, H, { ...HF, depthBuffer: false });
const quad = m => { const s = new THREE.Scene, q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m); q.frustumCulled = false; s.add(q); return s; }, vs = 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}', flatCam = new THREE.Camera;
const addQ = quad(new THREE.ShaderMaterial({ uniforms: { t: { value: one.texture }, w: { value: 1 / SAMPLES } }, vertexShader: vs, fragmentShader: 'uniform sampler2D t;uniform float w;varying vec2 u;void main(){gl_FragColor=vec4(min(texture2D(t,u).rgb,vec3(6.))*w,1.);}', blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, depthTest: false, depthWrite: false }));
const grade = { t: { value: sum.texture }, ex: { value: 1 }, sh: { value: C('#000') }, k: { value: 0 } };
const outQ = quad(new THREE.ShaderMaterial({ uniforms: grade, vertexShader: vs, depthTest: false, fragmentShader: `uniform sampler2D t;uniform float ex,k;uniform vec3 sh;varying vec2 u;
  void main(){vec3 c=texture2D(t,u).rgb*ex;float l=dot(c,vec3(.3,.59,.11));c=mix(vec3(l),c,1.12);c=max(c,0.);c=c/(1.+max(c-.55,0.)*.62);c=mix(sh,vec3(1.),min(c,1.));
  c=mix(12.92*c,1.055*pow(max(c,1e-5),vec3(1./2.4))-.055,step(.0031308,c));c+=(fract(sin(dot(gl_FragCoord.xy+k*17.,vec2(12.9898,78.233)))*43758.5453)-.5)*.016;gl_FragColor=vec4(c,1.);}` }));   // fine grain, so dark gradients don't band
const hal = (i, b) => { let f = 1, r = 0; for (i++; i; i = i / b | 0) { f /= b; r += f * (i % b); } return r; };
const cam = new THREE.PerspectiveCamera(38, W / H, .1, 60), out = document.createElement('canvas'); out.width = W; out.height = H; const ctx = out.getContext('2d'), lf = document.createElement('canvas'); lf.width = W / 4; lf.height = H / 4; const lx = lf.getContext('2d');
export function shoot(L) {
  R.setRenderTarget(sum); R.setClearColor(0, 0); R.clear(); const at = L.at, pos = L.pos, f = V(0, 0, 0).subVectors(at, pos), dist = f.length(), side = V(-f.z, 0, f.x).normalize(), up = side.clone().cross(f).normalize();
  sun.color.copy(L.sunC); sun.intensity = L.sunI; dome.color.copy(L.domeC); dome.intensity = L.domeI; fill.color.copy(L.domeC); fill.groundColor.copy(L.domeC).multiplyScalar(.5); fill.intensity = L.domeI * .28; lamp.intensity = L.lampI || 0; lamp.distance = L.reach || 0; if (L.lampP) { lamp.target.position.copy(L.lampT); }
  for (let i = 0; i < SAMPLES; i++) {
    const a = hal(i, 2), b = hal(i, 3), c = hal(i, 5), d = hal(i, 7), rr = Math.sqrt(c) * L.lens, th = d * 6.283;
    cam.fov = L.fov; cam.position.copy(pos).addScaledVector(side, rr * Math.cos(th)).addScaledVector(up, rr * Math.sin(th)); cam.up.set(L.roll || 0, 1, 0); cam.lookAt(at); cam.setViewOffset(W, H, a - .5, b - .5, W, H); cam.updateProjectionMatrix();
    sun.position.copy(L.sunP).add(V((c - .5) * L.soft, (a - .5) * L.soft, (d - .5) * L.soft)); sun.target.position.copy(L.sunT); if (L.lampP) lamp.position.copy(L.lampP).add(V((a - .5) * .5, (b - .5) * .5, (c - .5) * .3)); sun.angle = L.sunA;
    const y = mix(.25, 1, b), h = Math.sqrt(1 - y * y), p = a * 6.283; dome.target.position.copy(L.mid); dome.position.copy(L.mid).add(V(h * Math.cos(p), y, Math.abs(h * Math.sin(p)) * 1.1 + .15).multiplyScalar(12));
    R.setRenderTarget(one); R.setClearColor(0x05070c, 1); R.render(scene, cam); R.autoClear = false; R.setRenderTarget(sum); R.render(addQ, flatCam); R.autoClear = true;
  }
  R.setRenderTarget(null); grade.ex.value = L.ex; grade.sh.value.copy(L.lift); R.render(outQ, flatCam); ctx.filter = 'none'; ctx.drawImage(R.domElement, 0, 0);
}
// ---------------------------------------------------------------- ready to act
export const night = { sunC: C('#b3c8ff'), sunI: 2.2, domeC: C('#5c7ccc'), domeI: 1.2, lift: C('#030814'), ex: 1.22 }, morn = { sunC: C('#ffcd84'), sunI: 3.3, domeC: C('#f3dfd0'), domeI: 1.35, lift: C('#0d0603'), ex: 1.1 };
export const lights = d => ({ sunC: night.sunC.clone().lerp(morn.sunC, d).lerp(C('#ff7a52'), 2.2 * d * (1 - d)), domeC: night.domeC.clone().lerp(morn.domeC, d), lift: night.lift.clone().lerp(morn.lift, d), ...Object.fromEntries(['sunI', 'domeI', 'ex'].map(k => [k, mix(night[k], morn[k], d)])) });
export const wide = { pos: V(.06, 3.5, 9.3), at: V(.06, 1.3, -.9), fov: 38, lens: .05 };
export const jit = (i, k, a) => a * noise(i * .9 + .5, k * 5.7 + .3, 2);
// p: cheer 0-1 (smiling eyes), droop (sleepy outer corners), day 0-1, lie 0-1, flat (hair) 0-1, lid/look/brow pairs, tilt xyz, mouth, hands/hold (phone) 0-1, hips, clockT, spin, nod, dy, squeeze, lampI
export function pose(p, i, breath) {
  const { lie, lid, look, brow, tilt, mouth, flat, hands, hold, dy, nod, squeeze, clockT } = p; boil.value.set(Math.floor(i / 2) * 1.7 % 6, Math.floor(i / 2) * 2.9 % 5, i % 7);
  const hold0 = V(HX + .02, .93, .66), rest = V(1.3, .36, -.62);
  setDuvet(cl(lie, 0, 1.05), mix(-.35, -.5, cl(lie)), breath * cl(lie)); torso.visible = lie < .75; torso.position.set(HX, .12 + dy, mix(-.55, .1, lie)); torso.rotation.set(-1.25 * cl(lie, -.12, 1), 0, 0); torso.updateMatrix();
  const hs = V(HX, 2.02 + dy + (lie ? 0 : breath * .3), -.5), hl = V(HX, 1.12 + breath * .2, -1.12); head.position.lerpVectors(hs, hl, lie); head.position.y -= nod; head.position.y += .35 * Math.sin(Math.PI * cl(lie)) * .3;
  head.rotation.set(tilt[0] + mix(0, -.26, lie) + jit(i, 5, .012), tilt[1] + jit(i, 6, .012), tilt[2] + .05 * lie + jit(i, 7, .012));
  eyes.forEach((e, k) => { const c = cl(lid[k], -.4, 1), ox = look[0] * .1, oy = look[1] * .13; e.lid.rotation.x = mix(-1.15, .74, cl(c) ** .8); e.lid.rotation.order = 'ZXY'; e.lid.rotation.z = -e.s * (p.droop || 0) * (1 - cl(c) ** 4); e.under.rotation.x = Math.PI + mix(1.3, .62, Math.max(cl(c), p.cheer || 0)); e.lid.children[1].visible = c > .12; e.g.scale.y = .33 * (c < 0 ? 1 - c * .35 : 1); e.lid.visible = true;
    const nx = ox / .235, ny = oy / e.g.scale.y; e.pupil.position.set(e.g.position.x + ox + e.s * .018, .12 + oy, .66 + .172 * Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny))); e.pupil.visible = c < .75; const pz = c < -.1 ? .8 : 1; e.pupil.scale.set(pz, 1.1 * pz, .45);
    e.brow.position.set(e.s * .3, .545 + brow[k] * .9, .69 - brow[k] * .5); e.brow.rotation.set(-.35, e.s * .3, e.s * (-.12 + (hold && p.day ? .1 : 0)) + jit(i, 9 + k, .03)); });
  for (const k in mouths) mouths[k].visible = k === mouth;
  hair.forEach((h, k) => { h.o.quaternion.slerpQuaternions(h.a, h.b, flat); h.o.scale.set(1 + .1 * flat, h.lone ? 1 : 1 - .15 * flat, 1 - .25 * flat); h.o.rotateZ(jit(i, 20 + k, .05)); });
  // phone and hands
  const jx = squeeze ? jit(i, 30, .05) : 0; phone.position.lerpVectors(rest, hold0, hold); phone.position.x += jx; phone.position.y += .5 * Math.sin(Math.PI * hold); phone.rotation.set(mix(-Math.PI / 2, -.5, hold), mix(0, Math.PI, hold), mix(.15, 0, hold) + jx);
  const show = lie < .75, lap = s => V(HX + s * .62, .62, .32); arms.forEach((A, k) => { const s = A.s; let h = lap(s); if (hands !== null) { const reach = k ? rest.clone().add(V(-.1, .12, .1)) : lap(s), grip = hold0.clone().add(V(s * (.34 + (squeeze && (i + k) % 2 ? .05 : 0)), -.32 + (squeeze ? ((i + k) % 2 ? .09 : -.03) : 0) + jit(i, 40 + k, .02), .06)); h = lap(s).lerp(reach, hands).lerp(grip, hold); } if (p.hips) h = V(HX + s * .74, .5 + dy, .1); setArm(A, h, p.hips ? .95 : hold ? .28 : .3, show); });
  hourHand.rotation.z = -(clockT % 12) / 12 * 2 * Math.PI; minHand.rotation.z = -(clockT % 1) * 2 * Math.PI; if (p.spin) clock.rotation.z = .03 + jit(i, 50, .08); else clock.rotation.z = .03;
  glowMat.color.set(hold > .3 ? (p.day ? '#ffe9c4' : '#9cc8ff') : '#0a0d14');
}
export const roomLight = (day, lampI) => ({ ...lights(day), sunP: V(-7.5, 7.2, 10.5), sunT: V(-.35, 1.15, -1), sunA: .27, soft: .9, mid: V(0, .5, 0), lampI: day ? 0 : lampI, lampP: V(HX + .02, 1.5, 1.35), lampT: V(HX, 2.0, -.35), reach: 2.9 });
export { scene, room, close, idea, ideaLight, keys, scr, thumbs, leaves, leafGeo, leafMat, leafKey, leafAmb, hide, hideCam, R, ctx, out, lf, lx, grade, HX, PX, V, C, G, M, ball, slab, tube, sausage, cl, ss, mix, back };
