// The narrator: only ever two gloves, a pencil and a battered field notebook, somewhere in the leaves. Never his face.
import * as THREE from 'three';
import { clay, lump, rng } from './clay.js';
import { V, C, G, M, ball, slab, tube, cl, ss, mix, leafGeo, jit } from './clayton.js';
export const NX = 120, notes = G(); notes.position.x = NX;
const leather = clay('#6b4226', { ts: .5, bump: .9 }), glove = clay('#8f6a3c', { ts: .7, bump: .9 }), cuffM = clay('#5a4a2e', { ts: .6 }), wire = clay('#8b8f94', { rough: .35, bump: .2 }), yellow = clay('#e3a92f', { ts: .8, bump: .3 }), raw = clay('#e8c79a'), lead = clay('#26242a'), pink = clay('#d98a86'), leafy = clay('#4c7a34', { ts: .5, side: THREE.DoubleSide }), dim = clay('#26401f', { ts: .3 });
// ---- notebook
const pg = document.createElement('canvas'); pg.width = 1000; pg.height = 1600; const g = pg.getContext('2d'), pgT = new THREE.CanvasTexture(pg); pgT.colorSpace = THREE.SRGBColorSpace; pgT.anisotropy = 8;
const page = M(new THREE.PlaneGeometry(2, 3.2, 1, 1), new THREE.MeshStandardMaterial({ map: pgT, transparent: true, roughness: 1 }), [0, .12, .05]); page.castShadow = false;
notes.add(M(slab(2.2, 3.46, .2, .07, .03, 2, 24), leather, [0, .1, -.12]), M(slab(2.04, 3.24, .06, .02, .008, 2, 12), clay('#d9c9a2'), [.015, .1, .0]), page, M(new THREE.PlaneGeometry(16, 16), dim, [0, 0, -1.6]));
for (let i = 0; i < 9; i++) notes.add(M(new THREE.TorusGeometry(.1, .022, 8, 20), wire, [-.88 + i * .22, 1.8, .02], 1, [0, Math.PI / 2 + .12 * (i % 2 ? 1 : -1), 0]));
const lr = rng(4); for (let i = 0; i < 26; i++) { const a = i / 26 * 6.283 + lr() * .2, e = [1.28 + lr() * .5, 1.95 + lr() * .5]; notes.add(M(leafGeo, leafy, [Math.cos(a) * e[0], Math.sin(a) * e[1], -.35 - lr() * .8], 1.0 + lr() * .6, [(lr() - .5) * .6, (lr() - .5) * .8, a - Math.PI / 2 + (lr() - .5) * 1.1])); }
const LY = i => 165 + i * 350;
export function drawPage(entries, under) {                     // under 0-1: how far the last date is underlined
  const r = rng(9); g.clearRect(0, 0, 1000, 1600); g.fillStyle = '#fbf3dd'; g.beginPath(); g.moveTo(8, 14); for (let x = 0; x <= 1000; x += 40) g.lineTo(cl(x, 8, 990), 8 + r() * 9); g.lineTo(992, 1490); g.lineTo(955, 1530); g.lineTo(930, 1592); for (let x = 920; x >= 0; x -= 40) g.lineTo(cl(x, 8, 990), 1588 - r() * 9); g.closePath(); g.fill(); g.save(); g.clip();
  g.strokeStyle = 'rgba(90,120,150,.28)'; g.lineWidth = 3; for (let i = 0; i < 9; i++) { g.beginPath(); g.moveTo(0, 185 + i * 175); g.lineTo(1000, 183 + i * 175); g.stroke(); }
  g.strokeStyle = 'rgba(120,70,20,.22)'; g.lineWidth = 13; g.beginPath(); g.arc(800, 640, 118, .4, 5.6); g.stroke(); g.fillStyle = 'rgba(120,80,30,.14)'; for (const [x, y, q] of [[60, 1560, 170], [980, 30, 130], [420, 1590, 90]]) { g.beginPath(); g.arc(x, y, q, 0, 7); g.fill(); }
  g.textBaseline = 'alphabetic'; entries.forEach(([d, t], i) => { const y = LY(i); g.save(); g.translate(52, y); g.rotate(-.006); g.font = '104px Hand'; g.fillStyle = '#9c3a22'; g.fillText(d, 0, 0); g.font = '106px Hand'; let s = 106; while (g.measureText(t).width > 880) g.font = `${--s}px Hand`; g.fillStyle = '#22262f'; g.fillText(t, 0, 136); g.restore(); });
  g.font = '104px Hand'; const w = g.measureText(entries.at(-1)[0].replace(':', '')).width, y = LY(entries.length - 1) + 27; let end = [52, y];
  if (under > 0) for (let k = 0; k <= 60 * under; k++) { const x = 52 + w * k / 60, yy = y + 3 * Math.sin(k * .5) + jit(k, 3, 4); g.beginPath(); g.arc(x, yy, 5 + 4 * k / 60, 0, 7); g.fillStyle = '#22262f'; g.fill(); end = [x, yy]; }
  g.restore(); pgT.needsUpdate = true; return V((end[0] - 500) / 500, .12 + 1.6 - end[1] / 500, .08);
}
// ---- gloves
const finger = (a, b, c, r = .15) => M(lump(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(V(...a), V(...b), V(...c)), 14, r, 16), .012, 4), glove), tipB = (p, r = .152) => M(ball(r, .01), glove, p);
const digit = (a, b, c, r) => G(finger(a, b, c, r), tipB(c, r * 1.01), tipB(a, r * 1.01));
export const leftGlove = G(M(ball(.42, .03), glove, [-.32, -.42, -.1], [1, 1.1, .7]), digit([-.35, -.2, .1], [-.2, .12, .3], [.06, .2, .16], .17), M(lump(new THREE.CylinderGeometry(.36, .42, .7, 28, 6), .02, 3), cuffM, [-.55, -.95, -.1], 1, [0, 0, -.35])); notes.add(leftGlove);
const pencilA = G(M(new THREE.ConeGeometry(.05, .16, 12), raw, [0, .08, 0], 1, [Math.PI, 0, 0]), M(new THREE.ConeGeometry(.02, .06, 10), lead, [0, .03, 0], 1, [Math.PI, 0, 0]), M(lump(new THREE.CylinderGeometry(.05, .05, .42, 6, 4), .003, 6), yellow, [0, .37, 0]));
const pencilB = G(M(lump(new THREE.CylinderGeometry(.05, .05, .9, 6, 6), .003, 6), yellow, [0, 1.03, 0]), M(new THREE.CylinderGeometry(.053, .053, .08, 12), wire, [0, 1.5, 0]), M(ball(.055, .004), pink, [0, 1.56, 0]), M(new THREE.ConeGeometry(.05, .12, 5), raw, [.008, .55, 0], 1, [Math.PI, 0, 0]));
const hem = G(M(new THREE.TorusGeometry(.325, .075, 14, 40), cuffM, null, 1, [Math.PI / 2, 0, 0]), M(ball(.33, .01), cuffM, null, [1, .3, 1])); hem.position.set(.46, 1.28, -.05); hem.rotation.z = -1.2;
const fist = G(digit([.18, 1.16, -.05], [-.12, 1.0, .16], [-.05, .7, .08], .125), digit([.26, 1.05, .1], [.12, .85, .3], [.05, .72, .12], .13), digit([.34, .98, -.05], [.2, .74, .12], [.13, .68, -.04], .12), M(ball(.34, .025), glove, [.34, 1.2, 0], [1, .95, .8]), M(lump(new THREE.CylinderGeometry(.29, .36, .8, 28, 6), .02, 3), cuffM, [.82, 1.42, -.05], 1, [0, 0, -1.2]), hem);
fist.scale.setScalar(.88); fist.position.set(.02, .1, 0); export const rightGlove = G(pencilB, fist); notes.add(pencilA, rightGlove);
// tip: where the pencil touches; grip 0-1: how furiously it trembles; broke: seconds since it snapped (or < 0); away 0-1: hand still out of frame
export function write(tip, i, grip, broke, away = 0) {
  const a = -.9, tr = V(jit(i, 70, .015 + .03 * grip), jit(i, 71, .01 + .02 * grip), 0), b = Math.max(0, broke); leftGlove.position.set(-.86 + jit(i, 72, .01), -1.62 + jit(i, 73, .01 + .02 * grip), .1); leftGlove.rotation.z = -.35;
  rightGlove.position.copy(tip).add(tr).add(V(2.5 * away, -.5 * away, .25 * away)); rightGlove.rotation.set(.32, 0, a); pencilA.position.copy(rightGlove.position); pencilA.rotation.set(.32, 0, a); pencilB.children[3].visible = broke >= 0;
  if (broke >= 0) { rightGlove.position.add(V(.16 * ss(0, .1, b), -.1 * Math.sin(Math.min(1, b * 6) * Math.PI) + .05, .1)); rightGlove.rotation.z += .16 * ss(0, .1, b); pencilA.position.add(V(-.9 * b, 1.6 * b - 6.5 * b * b, .5 + b)); pencilA.rotation.z += b * 13; }
}
