// Clay kit: lumpy geometry, fingerprint + knit textures, and materials that "boil" between poses like handled plasticine.
import * as THREE from 'three';
export function rng(s) { return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const h3 = (x, y, z) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177) | 0; h = Math.imul(h ^ h >>> 13, 1103515245); return ((h ^ h >>> 16) >>> 0) / 4294967295 * 2 - 1; };
const sm = t => t * t * (3 - 2 * t), mix = (a, b, t) => a + (b - a) * t;
export function noise(x, y, z = 0, w = 0) {           // value noise, periodic in x and y when w > 0
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), u = sm(x - X), v = sm(y - Y), k = sm(z - Z), m = a => w ? ((a % w) + w) % w : a;
  const c = (i, j, l) => h3(m(X + i), m(Y + j), Z + l);
  return mix(mix(mix(c(0, 0, 0), c(1, 0, 0), u), mix(c(0, 1, 0), c(1, 1, 0), u), v), mix(mix(c(0, 0, 1), c(1, 0, 1), u), mix(c(0, 1, 1), c(1, 1, 1), u), v), k);
}
let seed = 1;
export function lump(g, amp = .03, freq = 2.2) {
  const s = seed++ * 7.3, p = g.attributes.position, n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) * freq + s, y = p.getY(i) * freq, z = p.getZ(i) * freq, d = amp * (noise(x, y, z) + .45 * noise(x * 2.3, y * 2.3, z * 2.3));
    p.setXYZ(i, p.getX(i) + n.getX(i) * d, p.getY(i) + n.getY(i) * d, p.getZ(i) + n.getZ(i) * d);
  }
  const old = n.clone(); g.computeVertexNormals();
  // three splits vertices at sphere poles and seams: average normals of coincident points so no crease shows
  const map = new Map(); for (let i = 0; i < p.count; i++) { const k = [p.getX(i), p.getY(i), p.getZ(i)].map(v => Math.round(v * 2e3)).join(); (map.get(k) || map.set(k, []).get(k)).push(i); }
  const a = new THREE.Vector3, o = new THREE.Vector3, m = g.attributes.normal;
  for (const l of map.values()) if (l.length > 1) { a.set(0, 0, 0); for (const i of l) { o.fromBufferAttribute(m, i); if (o.lengthSq() > .1 && o.dot(new THREE.Vector3().fromBufferAttribute(old, i)) > 0) a.add(o); } if (a.lengthSq() > 1e-6) { a.normalize(); for (const i of l) m.setXYZ(i, a.x, a.y, a.z); } }
  return g;
}
const tex = (c, o = {}) => Object.assign(new THREE.CanvasTexture(c), { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 4 }, o);
// RG = slope of the surface, B = smudge tone
export const prints = (() => {
  const N = 1024, H = new Float32Array(N * N), r = rng(11);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const u = x / N, v = y / N; H[y * N + x] = 5 * noise(u * 5, v * 5, 3, 5) + 2.4 * noise(u * 14, v * 14, 9, 14) + .5 * noise(u * 90, v * 90, 5, 90) + .25 * h3(x, y, 1); }
  for (let k = 0; k < 15; k++) {                       // thumbprints: warped whorls pressed in
    const cx = r() * N, cy = r() * N, R = 80 + r() * 55, a = r() * 6.3, ca = Math.cos(a), sa = Math.sin(a), w = r() * 50, ox = (r() - .5) * 60;
    for (let j = -R * 1.4 | 0; j < R * 1.4; j++) for (let i = -R * 1.4 | 0; i < R * 1.4; i++) {
      const p = (i * ca + j * sa) / R, q = (-i * sa + j * ca) / (R * 1.35), d = p * p + q * q; if (d > 1) continue;
      const rr = Math.hypot(p * R - ox, q * R * 1.2) + 9 * noise(p * 3 + w, q * 3, k), f = (1 - d) ** .5, at = ((cy + j + N | 0) % N) * N + (cx + i + N | 0) % N;
      H[at] += f * (1.05 * Math.sin(rr * .78) - 3.2 * f);
    }
  }
  for (let k = 0; k < 70; k++) { const cx = r() * N, cy = r() * N, R = 5 + r() * 14, g = r() < .5 ? -3 : 1.6; for (let j = -R; j < R; j++) for (let i = -R; i < R; i++) { const d = (i * i + j * j) / R / R; if (d < 1) H[((cy + j + N | 0) % N) * N + (cx + i + N | 0) % N] += g * (1 - d) ** 2; } }
  const D = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = y * N + x, dx = H[y * N + (x + 1) % N] - H[y * N + (x + N - 1) % N], dy = H[((y + 1) % N) * N + x] - H[((y + N - 1) % N) * N + x]; D.set([128 + dx * 42, 128 + dy * 42, 128 + H[i] * 9, 255].map(v => Math.max(0, Math.min(255, v))), i * 4); }
  const t = new THREE.DataTexture(D, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
})();
export const boil = { value: new THREE.Vector3 };
export function clay(color, { ts = .55, bump = .55, rough = .62, wob = .006, ...o } = {}) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: rough, ...o });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { uP: { value: prints }, uB: boil });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vO,vN;uniform vec3 uB;')
      .replace('#include <begin_vertex>', `vO=position;vN=normal;vec3 transformed=position+normal*${wob.toFixed(4)}*sin(dot(position,vec3(5.1,4.3,6.2))+uB.x*6.28)*1.5;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vO,vN;uniform sampler2D uP;uniform vec3 uB;uniform mat3 normalMatrix;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 tw=pow(abs(normalize(vN)),vec3(4.));tw/=tw.x+tw.y+tw.z;vec3 tp=vO*${ts.toFixed(3)}+uB*.012;
        vec3 px=texture2D(uP,tp.zy).rgb,py=texture2D(uP,tp.xz+.37).rgb,pz=texture2D(uP,tp.xy+.71).rgb;
        float tone=px.b*tw.x+py.b*tw.y+pz.b*tw.z;diffuseColor.rgb*=.80+.42*tone;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        px-=.502;py-=.502;pz-=.502;vec3 gr=vec3(0.,px.g,px.r)*tw.x+vec3(py.r,0.,py.g)*tw.y+vec3(pz.r,pz.g,0.)*tw.z;
        normal=normalize(normal-${(bump * 1.9).toFixed(3)}*(normalMatrix*gr));`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=clamp(roughnessFactor+(.5-tone)*.5,.3,1.);');
  };
  m.customProgramCacheKey = () => [ts, bump, wob].join();
  return m;
}
// a jumper that someone's nan made: V stitches as a height map
export function knit(color, rx, ry, rot = 0) {
  const c = document.createElement('canvas'), d = document.createElement('canvas'); c.width = c.height = d.width = d.height = 256; const g = c.getContext('2d'), k = d.getContext('2d');
  g.fillStyle = '#1c1c1c'; g.fillRect(0, 0, 256, 256); k.fillStyle = '#a89c86'; k.fillRect(0, 0, 256, 256);
  for (let y = -1; y < 5; y++) for (let x = 0; x < 4; x++) for (const s of [-1, 1]) for (const [q, w, v, col] of [[g, 1, 90, 0], [g, .75, 150, 0], [g, .45, 225, 0], [k, 1, 0, '#d9cdb8'], [k, .62, 0, '#fffaf0']]) {
    q.save(); q.translate(x * 64 + 32 + s * 15, y * 64 + 32); q.rotate(-s * .52); q.scale(1, 1); q.fillStyle = col || `rgb(${v},${v},${v})`; q.beginPath(); q.ellipse(0, 0, 15 * w, 40 * w, 0, 0, 7); q.fill(); q.restore();
  }
  const o = t => (t.repeat.set(rx, ry), t.rotation = rot, t);
  return new THREE.MeshStandardMaterial({ color, roughness: .95, bumpMap: o(tex(c)), bumpScale: 5, map: o(tex(d, { colorSpace: THREE.SRGBColorSpace })) });
}
