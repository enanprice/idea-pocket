// The realistic parts of the Cosmic Web: real photographs of space, and light that behaves like light.
//
//  - Sky: the ESO all-sky photo of the Milky Way. Spiral: ESO's photo of galaxy NGC 1232, laid flat under the web, with
//    thousands of points placed where that photo is bright. Clouds: real nebulae, tinted with the topic's colour.
//  - One sun sits in the middle. Topics are big planets with real planet surfaces, and their ideas are the moons.
//    The sun lights one side of everything, and each planet bounces some light, in its own colour, back onto its moons.
//  - An idea said more than once has rings, one band each time you've said it. The planet's shadow falls across them.
//
// Photo credits (the licences require them) are shown to people in Settings and in the "?" key.
import * as THREE from "three";
import skyUrl from "./space/sky.webp";
import galaxyUrl from "./space/galaxy.webp";
import nebulaeUrl from "./space/nebulae.webp";
import planetsUrl from "./space/planets.webp";
import sunUrl from "./space/sun.webp";

export const MAX_LIGHTS = 40; // shortcut: topics past the 40th don't light anything; raise if anyone gets there
const SURFACES = 6; // planets.webp: Jupiter, Mars, Moon / Mercury, Saturn, Venus, each 512x256

// ---- pictures, loaded once and kept, so coming back to the galaxy is instant ----
const files = new Map<string, Promise<Blob>>();
const file = (url: string) => {
  let p = files.get(url);
  if (!p) { p = fetch(url).then(r => { if (!r.ok) throw new Error("picture failed: " + url); return r.blob() }); p.catch(() => files.delete(url)); files.set(url, p) }
  return p;
};
// Unpacked off the main thread, so opening the web doesn't freeze the screen.
const picture = async (url: string, flip = false) => createImageBitmap(await file(url), flip ? { imageOrientation: "flipY", premultiplyAlpha: "none" } : {});
for (const u of [skyUrl, galaxyUrl, nebulaeUrl]) file(u).catch(() => {}); // this file loads quietly a few seconds after the app opens
function texture(url: string, set: (t: THREE.Texture) => void, wrap = false) {
  picture(url, true).then(img => {
    const t = new THREE.Texture(img); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; if (wrap) t.wrapS = THREE.RepeatWrapping;
    t.needsUpdate = true; set(t);
  }).catch(() => {}); // without the photo the galaxy still works, just plainer
}
function pixels(img: ImageBitmap, w: number, h: number) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const g = c.getContext("2d", { willReadFrequently: true })!; g.drawImage(img, 0, 0, w, h); return g;
}
export const nebula = (n: number, set: (t: THREE.Texture) => void) => texture(nebulaeUrl, t => {
  t.repeat.set(0.5, 0.5); t.offset.set((n % 2) * 0.5, n < 2 ? 0.5 : 0); set(t);
});

// How a bright star looks through a telescope: a hot core, light falling away smoothly, and four faint spikes.
export function starlight(): THREE.Texture {
  const S = 256, c = document.createElement("canvas"); c.width = c.height = S;
  const g = c.getContext("2d")!, d = g.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = (x + 0.5) / S * 2 - 1, v = (y + 0.5) / S * 2 - 1, r = Math.hypot(u, v), edge = Math.max(0, 1 - r) ** 2;
    const halo = 0.022 / (r * r + 0.03), spike = 0.0011 * (1 / (Math.abs(u) + 0.006) + 1 / (Math.abs(v) + 0.006)) / (r * 3 + 0.35);
    const i = (y * S + x) * 4; d.data[i] = d.data[i + 1] = d.data[i + 2] = 255; d.data[i + 3] = Math.min(1, (halo + spike) * edge) * (0.1 + 0.9 * Math.min(1, Math.max(0, (r - 0.045) / 0.035))) * 255;
  }
  g.putImageData(d, 0, 0); return new THREE.CanvasTexture(c);
}

// Film-like response: bright things roll off to white instead of clipping. Shared by everything lit.
const FILM = /* glsl */`vec3 film(vec3 c) { return 1.0 - exp(-c); }`;
const LIGHTS = /* glsl */`
  uniform vec3 uLightPos[NL]; uniform vec3 uLightCol[NL];
  float fall(int i, float d2) { return i == 0 ? 1.7 * 5000.0 / (d2 + 5000.0) : min(1.5, 230.0 / (d2 + 50.0)); } // the sun reaches everything; light bounced off a planet only reaches its moons
  uniform vec3 uWaveAt; uniform float uWaveR; uniform float uWaveI;
  float wave(vec3 p) { float d = (distance(p, uWaveAt) - uWaveR) / 5.0; return uWaveI * exp(-d * d); }`;

export type Shared = {
  uTime: { value: number }; uExposure: { value: number };
  uLightPos: { value: THREE.Vector3[] }; uLightCol: { value: THREE.Color[] };
  uWaveAt: { value: THREE.Vector3 }; uWaveR: { value: number }; uWaveI: { value: number };
};
export const shared = (lights: number): Shared => ({
  uTime: { value: 0 }, uExposure: { value: 1 },
  uLightPos: { value: Array.from({ length: lights }, () => new THREE.Vector3()) }, uLightCol: { value: Array.from({ length: lights }, () => new THREE.Color(0)) },
  uWaveAt: { value: new THREE.Vector3() }, uWaveR: { value: 0 }, uWaveI: { value: 0 }
});

// ---- the sky: always infinitely far away ----
export function sky(sh: Shared): THREE.Group {
  const group = new THREE.Group();
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, uniforms: { map: { value: null }, uExposure: sh.uExposure },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform sampler2D map; uniform float uExposure; varying vec2 vUv; ${FILM}
      void main() { gl_FragColor = vec4(film(texture2D(map, vUv).rgb * 0.8 * uExposure) + vec3(0.0012, 0.0014, 0.002), 1.0);
        #include <colorspace_fragment>
      }`
  });
  texture(skyUrl, t => { mat.uniforms.map.value = t }, true);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(1500, 48, 32), mat); ball.renderOrder = -10;
  ball.rotation.set(1.25, 0, 0.5); group.add(ball); // the Milky Way crosses behind the web at a slant

  // Sharp stars on top. Real skies have very few bright stars and huge numbers of faint ones, in colours set by temperature.
  const N = 3200, pos = new Float32Array(N * 3), col = new Float32Array(N * 3), size = new Float32Array(N), v = new THREE.Vector3();
  const heat = ["#ffb380", "#ffd9b0", "#fff1e0", "#f3f4ff", "#cfdcff", "#aec6ff"].map(c => new THREE.Color(c));
  for (let i = 0; i < N; i++) {
    v.randomDirection(); if (i % 2) { v.y *= 0.16; v.normalize().applyEuler(ball.rotation) } // half of them follow the Milky Way
    pos.set([v.x * 1400, v.y * 1400, v.z * 1400], i * 3);
    const bright = Math.pow(Math.random(), 7), c = heat[(Math.random() * heat.length) | 0], b = 0.16 + bright * 1.5;
    col.set([c.r * b, c.g * b, c.b * b], i * 3); size[i] = 1.3 + bright * 3.4;
  }
  group.add(points(pos, col, size, sh, false)); group.children[1].renderOrder = -9;
  return group;
}

function points(pos: Float32Array, col: Float32Array, size: Float32Array, sh: Shared, near: boolean): THREE.Points {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.BufferAttribute(col, 3)); g.setAttribute("size", new THREE.BufferAttribute(size, 1));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: near, blending: THREE.AdditiveBlending, uniforms: { uExposure: sh.uExposure, uDpr: DPR, uAmount: { value: 1 } },
    vertexShader: `attribute vec3 color; attribute float size; varying vec3 vC; uniform float uDpr;
      void main() { vC = color; vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p;
        gl_PointSize = uDpr * ${near ? "clamp(size * 260.0 / -p.z, 1.0, size * 3.0); vC *= smoothstep(6.0, 40.0, -p.z)" : "size"}; }`,
    fragmentShader: `varying vec3 vC; uniform float uExposure; uniform float uAmount;
      void main() { float d = length(gl_PointCoord - 0.5) * 2.0; float a = exp(-d * d * 4.0) - 0.018; if (a <= 0.0) discard;
        gl_FragColor = vec4(vC * uExposure * uAmount * a * 1.3, 1.0);
        #include <colorspace_fragment>
      }`
  });
  const p = new THREE.Points(g, m); p.frustumCulled = false; return p;
}
export const DPR = { value: 1 };

// ---- the spiral galaxy the web lies in ----
export function spiral(reach: number, sh: Shared) {
  const group = new THREE.Group(); group.position.y = -5;
  const amount = { value: 0 };
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { map: { value: null }, uExposure: sh.uExposure, uAmount: amount },
    vertexShader: `varying vec2 vUv; varying float vNear; void main() { vUv = uv; vec4 p = modelViewMatrix * vec4(position, 1.0); vNear = -p.z; gl_Position = projectionMatrix * p; }`,
    fragmentShader: `uniform sampler2D map; uniform float uExposure; uniform float uAmount; varying vec2 vUv; varying float vNear; ${FILM}
      void main() { vec3 c = texture2D(map, vUv).rgb; vec2 q = vUv - 0.5; // old stars gather in the middle: warm, not green
        c = mix(c, dot(c, vec3(0.35, 0.5, 0.15)) * vec3(2.0, 1.22, 0.66), exp(-dot(q, q) * 90.0));
        gl_FragColor = vec4(film(c * 0.3 * uExposure * uAmount * smoothstep(25.0, 130.0, vNear)), 1.0);
        #include <colorspace_fragment>
      }`
  });
  const disc = new THREE.Mesh(new THREE.PlaneGeometry(reach * 2, reach * 2, 24, 24), mat); disc.rotation.x = -Math.PI / 2; disc.renderOrder = -5; group.add(disc);
  texture(galaxyUrl, t => { mat.uniforms.map.value = t; amount.value = 1 });
  let stars: THREE.Points | null = null, gone = false;
  picture(galaxyUrl).then(img => {
    if (gone) return;
    // a star for each spot where the photo is bright, spread a little above and below the disc
    const S = 256, px = pixels(img, S, S).getImageData(0, 0, S, S).data, N = 7000, pos = new Float32Array(N * 3), col = new Float32Array(N * 3), size = new Float32Array(N), c = new THREE.Color(), warm = new THREE.Color();
    for (let n = 0, tries = 0; n < N && tries < 400000; tries++) {
      const x = Math.random() * S, y = Math.random() * S, i = ((y | 0) * S + (x | 0)) * 4, lum = (px[i] + px[i + 1] + px[i + 2]) / 765;
      if (lum < 0.03 || Math.random() > lum * 1.6) continue;
      const u = (x / S - 0.5) * 2, w = (y / S - 0.5) * 2, bulge = Math.exp(-(u * u + w * w) * 30);
      const thick = (Math.random() + Math.random() + Math.random() - 1.5) * reach * (0.035 + bulge * 0.09);
      pos.set([u * reach, thick, w * reach], n * 3); c.setRGB(px[i] / 255, px[i + 1] / 255, px[i + 2] / 255, THREE.SRGBColorSpace);
      c.lerp(warm.setRGB(1.6, 1.0, 0.55).multiplyScalar(c.r * 0.35 + c.g * 0.5 + c.b * 0.15), Math.exp(-(u * u + w * w) * 22));
      const b = (0.13 + Math.pow(Math.random(), 6) * 1.1) / Math.max(0.12, Math.max(c.r, c.g, c.b)); col.set([c.r * b, c.g * b, c.b * b], n * 3); size[n] = 0.5 + Math.random() * 0.5; n++;
    }
    stars = points(pos, col, size, sh, true); (stars.material as THREE.ShaderMaterial).uniforms.uAmount = amount; stars.renderOrder = -4; group.add(stars);
  }).catch(() => {});
  return { group, amount, stop: () => { gone = true } };
}

// ---- the sun in the middle ----
export function sunMaterial(color: THREE.Color, sh: Shared) {
  const m = new THREE.ShaderMaterial({
    transparent: true, uniforms: { map: SUN_MAP, uTime: sh.uTime, uColor: { value: color.clone() }, uOp: { value: 1 }, uHeat: { value: 1 } },
    vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vO; void main() { vO = normalize(position); vN = normalize(normalMatrix * normal); vec4 p = modelViewMatrix * vec4(position, 1.0); vV = normalize(-p.xyz); gl_Position = projectionMatrix * p; }`,
    fragmentShader: `uniform sampler2D map; uniform float uTime; uniform vec3 uColor; uniform float uOp; uniform float uHeat; varying vec3 vN; varying vec3 vV; varying vec3 vO; ${FILM}
      float skin(float s, float t) { // laid on from three sides, so no point of the ball pinches into a starburst
        vec3 w = pow(abs(vO), vec3(4.0)); w /= w.x + w.y + w.z;
        return texture2D(map, vO.yz * s + t).g * w.x + texture2D(map, vO.xz * s + t + 0.37).g * w.y + texture2D(map, vO.xy * s + t + 0.71).g * w.z; }
      void main() {
        float a = skin(0.34, uTime * 0.0012), b = skin(0.62, 0.3 - uTime * 0.0019);
        float grain = mix(a, b, 0.4), mu = max(dot(normalize(vN), normalize(vV)), 0.0);
        float limb = 0.32 + 0.68 * pow(mu, 0.55);                       // the edge of a real sun looks darker and redder
        vec3 hot = mix(uColor, vec3(1.0), 0.12 + 0.42 * mu);
        vec3 c = mix(uColor * 0.8, hot, smoothstep(0.15, 0.8, grain)) * limb * (0.55 + grain * 2.6) * 1.35 * uHeat;
        gl_FragColor = vec4(film(c), uOp * smoothstep(0.0, 0.3, mu)); // no hard rim: it melts into its own glare
        #include <colorspace_fragment>
      }`
  });
  return m;
}
const SUN_MAP: { value: THREE.Texture | null } = { value: null };

// ---- topics (planets) and ideas (moons): real planet surfaces, drawn as perfectly round balls on flat cards (cheap at any size) ----
export class Planets {
  mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private at: THREE.InstancedBufferAttribute; private op: THREE.InstancedBufferAttribute; private n = 0;
  private color: THREE.InstancedBufferAttribute; private look: THREE.InstancedBufferAttribute;
  constructor(max: number, lights: number, sh: Shared) {
    const g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(2, 2); g.index = q.index; g.setAttribute("position", q.getAttribute("position"));
    const attr = (size: number, live = false) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, max) * size), size); if (live) a.setUsage(THREE.DynamicDrawUsage); return a };
    this.at = attr(4, true); this.op = attr(1, true); this.color = attr(3); this.look = attr(3);
    g.setAttribute("aAt", this.at); g.setAttribute("aOp", this.op); g.setAttribute("aColor", this.color); g.setAttribute("aLook", this.look); g.instanceCount = 0;
    const blank = new THREE.DataArrayTexture(new Uint8Array(4 * SURFACES).fill(150), 1, 1, SURFACES); blank.needsUpdate = true;
    const m = new THREE.ShaderMaterial({
      alphaToCoverage: true, defines: { NL: Math.max(1, lights) }, uniforms: { ...sh, map: { value: blank } },
      vertexShader: `attribute vec4 aAt; attribute float aOp; attribute vec3 aColor; attribute vec3 aLook;
        varying vec2 vP; varying vec3 vC; varying float vO; varying vec3 vL; varying vec3 vR; varying vec3 vU; varying vec3 vF; varying vec3 vW;
        void main() { vP = position.xy * 1.04; vC = aColor; vO = aOp; vL = aLook; vW = aAt.xyz;
          vF = normalize(cameraPosition - aAt.xyz); vR = normalize(cross(vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]), vF)); vU = cross(vF, vR);
          vec3 w = aAt.xyz + (vR * vP.x + vU * vP.y) * aAt.w; gl_Position = aOp < 0.02 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(w, 1.0); }`,
      fragmentShader: `precision highp sampler2DArray; uniform sampler2DArray map; uniform float uTime;
        varying vec2 vP; varying vec3 vC; varying float vO; varying vec3 vL; varying vec3 vR; varying vec3 vU; varying vec3 vF; varying vec3 vW; ${LIGHTS} ${FILM}
        void main() {
          float r = length(vP), soft = fwidth(r), a = 1.0 - smoothstep(1.0 - soft, 1.0 + soft * 0.5, r); if (a < 0.02) discard;
          float z = sqrt(max(0.0, 1.0 - r * r)); vec3 N = normalize(vR * vP.x + vU * vP.y + vF * z);
          // where on the planet we are looking: a tilted ball turning slowly
          float t = vL.y * 0.9 - 0.45, s = vL.y * 6.283 + uTime * vL.z; vec3 q = vec3(N.x * cos(t) - N.y * sin(t), N.x * sin(t) + N.y * cos(t), N.z);
          q.xz = mat2(cos(s), -sin(s), sin(s), cos(s)) * q.xz;
          vec2 uv = vec2(atan(q.z, q.x) / 6.28319 + 0.5, asin(clamp(q.y, -1.0, 1.0)) / 3.14159 + 0.5);
          vec2 dx = dFdx(uv), dy = dFdy(uv); dx.x -= floor(dx.x + 0.5); dy.x -= floor(dy.x + 0.5); // no seam where the map joins
          vec3 tex = textureGrad(map, vec3(uv, vL.x), dx, dy).rgb;
          float h = dot(tex, vec3(0.33)), rocky = step(0.5, vL.x) * (1.0 - step(3.5, vL.x) * step(vL.x, 4.5));
          float hx = dot(textureGrad(map, vec3(uv + vec2(0.004, 0.0), vL.x), dx, dy).rgb, vec3(0.33)) - h, hy = dot(textureGrad(map, vec3(uv + vec2(0.0, 0.006), vL.x), dx, dy).rgb, vec3(0.33)) - h;
          vec3 east = normalize(cross(vec3(0.0, 1.0, 0.001), N)); vec3 B = normalize(N - rocky * 1.6 * (east * hx + cross(N, east) * hy)); // hills and craters catch the light
          vec3 base = mix(tex, h * vC * 1.9, 0.62), lit = vec3(0.0); float rim = pow(1.0 - z, 3.0);
          for (int i = 0; i < NL; i++) {                                    // the sun, then the glow off each planet
            vec3 to = uLightPos[i] - vW; float d2 = dot(to, to); if (d2 < 16.0) continue; vec3 L = to / sqrt(d2); // a planet sits in the middle of its own glow: that light is for its moons
            float day = dot(N, L); vec3 in_ = uLightCol[i] * fall(i, d2);
            lit += in_ * smoothstep(-0.08, 0.25, day) * max(dot(B, L), 0.0) * base;
            lit += in_ * rim * smoothstep(-0.25, 0.6, day) * mix(vC, vec3(1.0), 0.35) * (0.55 - rocky * 0.35);  // thin air glowing at the edge
          }
          lit += base * (vec3(0.05, 0.055, 0.07) + vC * rim * 0.12 + wave(vW) * 1.2);  // faint starlight, so the dark side isn't a hole
          gl_FragColor = vec4(film(lit * 1.9 * vO), a);
        #include <colorspace_fragment>
        }`
    });
    if (SURFACE) m.uniforms.map.value = SURFACE; else surfaces().then(t => { m.uniforms.map.value = t }).catch(() => {});
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false;
  }
  add(p: THREE.Vector3, r: number, color: THREE.Color, surface: number, seed: number, spin: number): number {
    const i = this.n++; this.at.setXYZW(i, p.x, p.y, p.z, r); this.op.setX(i, 1); this.color.setXYZ(i, color.r, color.g, color.b); this.look.setXYZ(i, surface, seed, spin);
    this.mesh.geometry.instanceCount = this.n; return i;
  }
  move(i: number, x: number, y: number, z: number) { this.at.setXYZ(i, x, y, z); this.at.needsUpdate = true }
  size(i: number, r: number) { this.at.setW(i, r); this.at.needsUpdate = true }
  fade(i: number, o: number) { if (Math.abs(this.op.getX(i) - o) > 0.002) { this.op.setX(i, o); this.op.needsUpdate = true } }
}
let SURFACE: THREE.DataArrayTexture | null = null;
async function surfaces() {
  const g = pixels(await picture(planetsUrl), 1024, 768), data = new Uint8Array(512 * 256 * 4 * SURFACES);
  // rows are flipped so north is up
  for (let n = 0; n < SURFACES; n++) { const d = g.getImageData((n % 2) * 512, (n >> 1) * 256, 512, 256).data; for (let y = 0; y < 256; y++) data.set(d.subarray(y * 2048, (y + 1) * 2048), (n * 256 + 255 - y) * 2048) }
  const t = new THREE.DataArrayTexture(data, 512, 256, SURFACES); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return (SURFACE = t);
}
export const loadSun = () => { if (!SUN_MAP.value) texture(sunUrl, t => { t.wrapT = THREE.RepeatWrapping; SUN_MAP.value = t }, true) };

// ---- rings for an idea said more than once: one bright band each time ----
export function rings(said: number, color: THREE.Color, seed: number, lights: number, sh: Shared) {
  const m = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, transparent: true, depthWrite: false, defines: { NL: Math.max(1, lights) }, uniforms: { ...sh, uColor: { value: color }, uBands: { value: Math.min(6, said) }, uOp: { value: 1 } },
    vertexShader: `varying vec2 vP; varying vec3 vW; varying vec3 vC; void main() { vP = position.xy; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vC = modelMatrix[3].xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uBands; uniform float uOp; varying vec2 vP; varying vec3 vW; varying vec3 vC; ${LIGHTS} ${FILM}
      float grit(float x) { return fract(sin(floor(x) * 12.9898) * 43758.5453); }
      float dust(float x) { float w = fwidth(x), f = fract(x); return mix(mix(grit(x), grit(x + 1.0), f * f * (3.0 - 2.0 * f)), 0.5, smoothstep(0.35, 1.1, w)); } // smooth bands that melt together when too fine to draw
      void main() {
        float r = length(vP), k = (r - 1.4) / 1.0; if (k < 0.0 || k > 1.0) discard;
        float b = fract(k * uBands), soft = fwidth(k * uBands), gap = smoothstep(0.0, 0.07 + soft, b) * (1.0 - smoothstep(0.90 - soft, 0.99, b));
        gap *= mix(0.35, 1.0, dust(k * 40.0 + 3.0)) * mix(0.55, 1.0, smoothstep(0.0, 0.5, b)) * smoothstep(0.0, 0.06, k) * (1.0 - smoothstep(0.85, 1.0, k));
        float fine = mix(0.45, 1.0, mix(dust(k * 90.0), dust(k * 23.0), 0.6)), R = length(vW - vC) / r; vec3 p = (vW - vC) / R, lit = vec3(0.0);
        for (int i = 0; i < NL; i++) { vec3 to = uLightPos[i] - vC; float d2 = dot(to, to); vec3 L = to / sqrt(d2); float al = dot(p, L);
          float clear = al > 0.0 ? 1.0 : smoothstep(0.94, 1.06, length(p - L * al)); // the planet's own shadow
          lit += uLightCol[i] * fall(i, d2) * clear; }
        float g = dot(lit, vec3(0.33));
        gl_FragColor = vec4(film(mix(uColor, vec3(0.9, 0.82, 0.7), 0.3) * fine * (g * 1.1 + 0.1 + wave(vC))), gap * 0.92 * uOp);
        #include <colorspace_fragment>
      }`
  });
  const mesh = new THREE.Mesh(RING_GEO, m); mesh.rotation.set(-Math.PI / 2 + 0.3 + seed * 0.25, (seed * 7 % 1 - 0.5) * 0.9, 0); return mesh;
}
const RING_GEO = new THREE.PlaneGeometry(4.9, 4.9);
