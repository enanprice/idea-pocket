// The 3D part of the Cosmic Web, drawn with three.js.
//
// What everything means (the same as the "?" key on screen):
//  - a topic is a sun inside its own nebula, with a thin orbit ring; a subtopic is a smaller sun near its topic;
//  - ideas are planets around their topic, lit by it (see space.ts), joined to it by faint lines;
//  - an idea's moons are the things you added to it later (a voice note or a written note each);
//  - rings mean you've said that idea more than once, one band each time;
//  - ideas with no topic float on their own near the galaxy's bright middle, gently drifting;
//  - straight lines between ideas mean they're alike in meaning. Inside one topic they take its colour; between two topics
//    they fade from one topic's colour to the other's.
//
// How it stays readable:
//  - idea names only appear when you're close enough, or when their topic is in focus;
//  - tapping something brightens it and what it touches, and dims everything else;
//  - views: everything, one topic on its own, or only the links between different topics.
//
// Tapping is worked out on the flat screen (distance from your finger to each star and line),
// which is far more forgiving on a phone than trying to hit a 1-pixel 3D line.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { Line2 } from "three/examples/jsm/lines/Line2.js";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { DPR, loadSun, MAX_LIGHTS, nebula, Planets, rings, shared, sky, spiral, starlight, sunMaterial, type Shared } from "./space";
import { FLOAT, type Selection, type View, type WebData } from "./types";

type Kind = "topic" | "sub" | "idea";
type NodeRec = {
  id: string; kind: Kind; topicId: string; pos: THREE.Vector3; base: THREE.Vector3; radius: number; floating: boolean;
  group: THREE.Group; color: THREE.Color; light: number; grow: number; ring?: THREE.ShaderMaterial; ball: number;
  label: CSS2DObject; shown: number; moons: number[]; op: number; target: number; want: number; lv: number; lw: number; lh?: number; below: boolean; phase: number;
};
type LinkRec = {
  id: string; a: string; b: string; cross: boolean; pts: THREE.Vector3[];
  line: Line2; mat: LineMaterial; op: number; target: number; base: number;
};
type Fader = { mat: THREE.Material & { opacity: number }; op: number; target: number; base: number; a: string; b?: string; cloud?: number; sprite?: THREE.Sprite };

const BG = 0x05070a;
const TAIL = 90; // specks of light in a comet's tail
const OVERVIEW = { height: 1.1 }; // how far above the web the overview camera sits (1 = 45°); more on tall screens, see lift()
const FLOAT_COLOR = new THREE.Color("#9a9482");
const WHITE = new THREE.Color("#ffffff");
const AMBER = new THREE.Color("#f4b860");

const STAR = new THREE.Vector3(0, 3, 0); // the one sun, in the middle
export const MOON = [1.3, 2.3, 3.6]; // an idea's size: normal, big, huge
const PLANETS = [0, 4, 5, 1], ROCKS = [2, 3]; // which photographed surfaces: gas giants, Venus and Mars for topics; the Moon and Mercury for ideas
const ORBITS = [5, 8, 12, 17, 23]; // how many moons fit on each orbit, going out
const SUN_BALL = new THREE.SphereGeometry(1, 48, 32);
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0) / 4294967296 };

export class CosmicScene {
  private renderer: THREE.WebGLRenderer;
  private labels: CSS2DRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private nodes = new Map<string, NodeRec>();
  private links: LinkRec[] = [];
  private branches: Fader[] = [];  // idea → its topic, subtopic → its topic
  private clouds: Fader[] = [];    // nebulae and orbit rings, per topic
  private sel: Selection | null = null;
  private view: View = { mode: "all" };
  private vis = new Map<string, number>(); // how visible each star may be in the current view (0 to 1)
  private visLinks = new Set<string>();
  private fly: { fromP: THREE.Vector3; toP: THREE.Vector3; fromT: THREE.Vector3; toT: THREE.Vector3; t0: number; dur: number } | null = null;
  private raf = 0;
  private last = performance.now();
  private w = 1; private h = 1;
  private ro: ResizeObserver;
  paused = false; // the tab is hidden: draw nothing
  private extent = 90; // how far the web reaches from the middle, so the overview fits it on screen
  private inset = 0;   // how much of the bottom of the screen a popup is covering
  private top = 112;   // the strip at the top taken by search and the view buttons
  private down: { x: number; y: number; t: number } | null = null;
  private tex = starlight();
  private sh!: Shared; private planets!: Planets; private skyBox!: THREE.Group; private galaxy!: ReturnType<typeof spiral>;
  private star!: { mat: THREE.ShaderMaterial; glow: THREE.SpriteMaterial }; private glints!: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>; private balls: NodeRec[] = [];
  private lights = 1; private waveT = -1; private frameNo = 0; private slow = 0; private v = new THREE.Vector3();
  onPick: (s: Selection | null) => void = () => {};
  onMove: () => void = () => {};
  onLost: () => void = () => {}; // the phone took the graphics away (it does this when memory is short)

  private calm = still(); private busyUntil = 0; // nothing moving but the slow spin: draw half as often, to save battery

  constructor(private host: HTMLElement, private data: WebData, from?: { p: THREE.Vector3; t: THREE.Vector3; spin: boolean }) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    DPR.value = Math.min(devicePixelRatio, 2); this.renderer.setPixelRatio(DPR.value);
    this.renderer.setClearColor(BG); this.renderer.debug.checkShaderErrors = import.meta.env.DEV; // the check makes the phone wait for every shader
    this.renderer.domElement.className = "cw-canvas";
    host.appendChild(this.renderer.domElement);
    this.labels = new CSS2DRenderer();
    this.labels.domElement.className = "cw-labels";
    host.appendChild(this.labels.domElement);

    this.camera = new THREE.PerspectiveCamera(55, 1, 0.5, 4000);
    this.camera.position.set(0, 260, 520); // starts far out, then glides in
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.08, rotateSpeed: 0.55, zoomSpeed: 0.9, panSpeed: 0.7, minDistance: 5, maxDistance: 600, autoRotate: !still(), autoRotateSpeed: 0.3 });
    this.controls.addEventListener("start", () => { this.controls.autoRotate = false; this.fly = null; this.busyUntil = Infinity; this.onMove() });
    this.controls.addEventListener("end", () => { this.busyUntil = performance.now() + 1500 });

    this.build();
    this.computeVis();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(host); this.resize();
    const el = this.renderer.domElement;
    el.addEventListener("webglcontextlost", this.lost);
    el.addEventListener("pointerdown", this.pDown); el.addEventListener("pointerup", this.pUp);
    if (from) { this.camera.position.copy(from.p); this.controls.target.copy(from.t); this.controls.autoRotate = from.spin }
    else this.flyTo(new THREE.Vector3(), this.overviewDist(), 2200, new THREE.Vector3(0, this.lift(), 1));
    // Shaders are prepared in the background; the first picture waits for them, the rest of the app doesn't.
    this.renderer.compileAsync(this.scene, this.camera).catch(() => {}).then(() => { if (!this.gone) { this.last = performance.now(); if (this.fly) { this.fly.t0 = this.last; this.busyUntil = this.last + this.fly.dur + 1500 } this.loop() } });
  }
  private gone = false;

  // ---------- a new idea arrives ----------
  // It falls in like a comet, spiralling round its topic's planet until it settles into its own place, then its lines appear.
  private comet: { n: NodeRec; sun: THREE.Vector3; axis: THREE.Vector3; p: number; after: number; head: THREE.Sprite; tail: THREE.Points; done: () => void } | null = null;
  land(id: string, done: () => void) {
    const n = this.nodes.get(id); if (!n) { done(); return }
    this.endComet(); this.select(null, false); this.controls.autoRotate = false;
    const star = this.nodes.get(n.topicId), sun = star ? star.pos.clone() : STAR.clone(), out = n.base.clone().sub(sun), d = out.length(), to = out.clone().multiplyScalar(-1 / (d || 1));
    // watch from the sunny side, so the planet, its moons and the way in are all in view and lit
    const now = star ? this.sunny(sun) : this.camera.position.clone().sub(this.controls.target).normalize(), side = now.addScaledVector(to, -now.dot(to)); if (side.lengthSq() < 0.01) side.set(0, 1, 0).addScaledVector(to, -to.y); side.normalize();
    this.flyTo(sun.clone().lerp(n.base, star ? 0.15 : 0.6), this.fitDist(star ? d + n.radius + 3 : Math.max(14, d * 0.6)), 2000, side.clone().addScaledVector(to, 0.3));
    if (still()) { done(); return } // it's simply there
    const glow = { map: this.tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending } as const;
    const head = new THREE.Sprite(new THREE.SpriteMaterial({ ...glow, color: 0xfff1d8, depthTest: false }));
    const geo = new THREE.BufferGeometry(); for (const k of ["position", "color"]) geo.setAttribute(k, new THREE.BufferAttribute(new Float32Array(TAIL * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const tail = new THREE.Points(geo, new THREE.PointsMaterial({ ...glow, size: 3.4, vertexColors: true, depthTest: false })); tail.frustumCulled = false;
    this.scene.add(head, tail); this.comet = { n, sun, axis: side, p: -0.12, after: 0, head, tail, done };
  }
  private endComet() {
    const c = this.comet; if (!c) return; this.comet = null;
    c.n.pos.copy(c.n.base); this.place(c.n);
    this.scene.remove(c.head, c.tail); c.head.material.dispose(); c.tail.geometry.dispose(); (c.tail.material as THREE.Material).dispose();
  }
  private place(n: NodeRec) { n.group.position.copy(n.pos); this.planets.move(n.ball, n.pos.x, n.pos.y, n.pos.z) }
  // Where it is at p (0 = deep space, 1 = home): each turn tighter and slower than the last.
  private inbound(c: NonNullable<typeof this.comet>, p: number, home: THREE.Vector3, to: THREE.Vector3) {
    const left = Math.pow(1 - clamp(p, 0, 1), 2.2);
    to.copy(home).sub(c.sun); const d = to.length() || 1;
    return to.multiplyScalar((d + 30 * Math.pow(left, 1.6)) / d).applyAxisAngle(c.axis, left * 6.6).add(c.sun);
  }
  private flyComet(dt: number, now: number) {
    const c = this.comet; if (!c) return;
    const { n } = c; this.busyUntil = now + 1500;
    if (c.p < 1) {
      c.p = Math.min(1, c.p + dt / 4.2);
      const home = (n.floating ? n.pos : n.base).clone(), pos = c.tail.geometry.getAttribute("position") as THREE.BufferAttribute, col = c.tail.geometry.getAttribute("color") as THREE.BufferAttribute, v = new THREE.Vector3(), away = new THREE.Vector3();
      const heat = Math.pow(1 - clamp(c.p, 0, 1), 0.7);
      for (let i = 0; i < TAIL; i++) { // like a real comet's, the tail trails behind and is blown outwards
        const f = i / TAIL; this.inbound(c, c.p - f * 0.2, home, v); away.copy(v).sub(c.sun).normalize(); v.addScaledVector(away, f * f * 5 * heat);
        const o = Math.pow(1 - f, 1.7) * 0.75 * heat; pos.setXYZ(i, v.x, v.y, v.z);
        col.setXYZ(i, o * (1 - f * 0.35), o * (0.92 - f * 0.12), o * (0.78 + f * 0.22)); // warm dust near the head, bluer gas behind
      }
      pos.needsUpdate = col.needsUpdate = true;
      this.inbound(c, c.p, home, n.pos); this.place(n);
      c.head.position.copy(n.pos); c.head.scale.setScalar(9 + 9 * heat); c.head.material.opacity = 0.35 + 0.65 * heat;
      if (c.p === 1) { this.sh.uWaveAt.value.copy(home); this.waveT = 0; c.tail.visible = false } // it lights up its neighbours
    } else {
      c.after += dt; const k = clamp(c.after / 1.1, 0, 1);
      c.head.position.copy(n.pos); c.head.scale.setScalar(9 + 26 * Math.sqrt(k)); c.head.material.opacity = (1 - k) * (1 - k);
      if (k === 1) { this.endComet(); c.done() }
    }
  }
  where() { return { p: (this.fly?.toP || this.camera.position).clone(), t: (this.fly?.toT || this.controls.target).clone(), spin: this.controls.autoRotate } }

  // ---------- building the web ----------
  private build() {
    const { topics, ideas, links } = this.data;
    const near = ideas.reduce((n, i) => n + 1 + Math.min(6, i.addOns?.length || 0), 0);
    this.lights = Math.min(MAX_LIGHTS, topics.length + 1); this.sh = shared(this.lights); loadSun();
    this.sh.uLightPos.value[0].copy(STAR); this.sh.uLightCol.value[0].set("#fff1dc");
    const gold = new THREE.Color("#ffd49a"), sun = new THREE.Mesh(SUN_BALL, sunMaterial(gold, this.sh)); sun.position.copy(STAR); sun.scale.setScalar(3.6);
    const glare = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, color: gold.clone().lerp(WHITE, 0.4), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); glare.position.copy(STAR); glare.scale.setScalar(84);
    this.star = { mat: sun.material, glow: glare.material }; this.scene.add(sun, glare);
    this.planets = new Planets(near + topics.length, this.lights, this.sh); this.scene.add(this.planets.mesh);
    const known = new Set(topics.map(t => t.id));
    const mains = topics.filter(t => !t.parentId || !known.has(t.parentId));
    const n = mains.length, R = n <= 1 ? 36 : n === 2 ? 44 : 46 + n * 4;
    const centers = new Map<string, THREE.Vector3>();
    mains.forEach((t, i) => {
      const a = (i / Math.max(1, n)) * Math.PI * 2 + 0.4;
      centers.set(t.id, new THREE.Vector3(Math.cos(a) * R, n > 2 ? (i % 2 ? 1 : -1) * 14 : 0, Math.sin(a) * R));
    });
    // subtopics circle their topic, on the side facing away from the middle so families don't overlap
    for (const m of mains) {
      const subs = topics.filter(t => t.parentId === m.id), c = centers.get(m.id)!;
      const out = Math.atan2(c.z, c.x) || 0;
      subs.forEach((s, j) => {
        const a = out + (subs.length === 1 ? 0.9 : (j / (subs.length - 1) - 0.5) * 2.2 + 0.4);
        centers.set(s.id, c.clone().add(new THREE.Vector3(Math.cos(a) * 36, (j % 2 ? 1 : -1) * 8, Math.sin(a) * 36)));
      });
    }
    for (const t of topics) {
      const c = centers.get(t.id); if (!c) continue;
      const sub = !!t.parentId && known.has(t.parentId), color = new THREE.Color(t.color);
      this.addNode({ id: t.id, kind: sub ? "sub" : "topic", topicId: t.id, pos: c, radius: sub ? 4.6 : 9.5, color, label: t.name });
      const neb = new THREE.Sprite(new THREE.SpriteMaterial({ color: color.clone().lerp(WHITE, 0.12), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, rotation: hash(t.id + "n") * 6.3 }));
      neb.position.copy(c); neb.scale.setScalar(sub ? 46 : 92); neb.renderOrder = -3; neb.visible = false; this.scene.add(neb);
      nebula(Math.floor(hash(t.id + "neb") * 4), x => { neb.material.map = x; neb.material.needsUpdate = true; neb.visible = true });
      this.clouds.push({ mat: neb.material, op: 0, target: 0.3, base: sub ? 0.2 : 0.3, a: t.id, cloud: sub ? 23 : 46, sprite: neb });
      if (sub) this.addBranch(centers.get(t.parentId!)!, c, color, 0.2, t.id, t.parentId!);

      // Its ideas are moons, each with its own place on an orbit. Oldest first, so a new one never moves the others.
      const mine = ideas.filter(i => i.topicId === t.id).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0) || (a.id < b.id ? -1 : 1));
      const tilt = new THREE.Euler(0.3 + hash(t.id) * 0.3, 0, -0.2 + hash(t.id + "z") * 0.4), gap = sub ? 4 : 5;
      for (let o = 0, from = 0; from < mine.length; o++) {
        const room = ORBITS[o] ?? 30, r = (sub ? 9.5 : 16.5) + o * gap, turn = hash(t.id + o) * 6.3;
        const pts = Array.from({ length: 129 }, (_, i) => { const a = (i / 128) * Math.PI * 2; return new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r) });
        const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.16, depthWrite: false }), loop = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat);
        loop.position.copy(c); loop.rotation.copy(tilt); this.scene.add(loop); this.clouds.push({ mat, op: 0.16, target: 0.16, base: 0.16, a: t.id });
        mine.slice(from, from + room).forEach((idea, j) => {
          const a = turn + j * 2.39996; // each lands in the widest gap left by the ones before it
          this.addIdea(idea, t.id, new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r).applyEuler(tilt).add(c), color);
        });
        from += room;
      }
    }

    // Ideas with no topic don't belong to any planet. With three or more topics they drift in the open space in the middle;
    // otherwise on a loose belt out past the topics.
    const topicsReach = Math.max(25, ...[...this.nodes.values()].map(n => n.pos.length() + 16));
    for (const idea of ideas.filter(i => i.topicId === FLOAT || !centers.has(i.topicId))) {
      const a = hash(idea.id) * Math.PI * 2, r = n >= 3 ? R * (0.2 + hash(idea.id + "r") * 0.2) : topicsReach + 14 + hash(idea.id + "r") * 14;
      this.addIdea(idea, FLOAT, new THREE.Vector3(Math.cos(a) * r, (hash(idea.id + "y") - 0.5) * 24, Math.sin(a) * r), FLOAT_COLOR, true);
    }

    this.extent = Math.max(30, ...[...this.nodes.values()].map(n => n.pos.length() + n.radius + 6));
    this.skyBox = sky(this.sh); this.scene.add(this.skyBox);
    this.galaxy = spiral(this.extent * 1.75, this.sh); this.scene.add(this.galaxy.group);
    // from far away a planet is a pinprick: a small glint keeps every idea findable
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(this.balls.length * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(this.balls.length * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.glints = new THREE.Points(g, new THREE.PointsMaterial({ size: 17 * DPR.value, sizeAttenuation: false, map: this.tex, vertexColors: true, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }));
    this.glints.frustumCulled = false; this.scene.add(this.glints);
    for (const l of links) {
      const A = this.nodes.get(l.a), B = this.nodes.get(l.b); if (!A || !B) continue;
      // a straight line from one idea to the other (the points along it are for telling when you tap it)
      const pa = A.pos, pb = B.pos, pts = Array.from({ length: 21 }, (_, i) => pa.clone().lerp(pb, i / 20));
      // a line between two topics fades from one topic's colour to the other's, so you can see which two it joins
      const ca = A.color.clone().lerp(WHITE, 0.2), cb = B.color.clone().lerp(WHITE, 0.2);
      const geo = new LineGeometry(); geo.setPositions([pa.x, pa.y, pa.z, pb.x, pb.y, pb.z]); geo.setColors([ca.r, ca.g, ca.b, cb.r, cb.g, cb.b]);
      // Threads of light added onto the galaxy, thinner the more there are, so a well-linked web isn't a cage of sticks.
      const base = (l.cross ? 0.13 : 0.2) * clamp(14 / links.length, 0.45, 1);
      const mat = new LineMaterial({ vertexColors: true, linewidth: 1 + l.strength * 0.3, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, worldUnits: false });
      mat.color.setScalar(base);
      const line = new Line2(geo, mat); line.computeLineDistances(); this.scene.add(line);
      this.links.push({ id: l.id, a: l.a, b: l.b, cross: l.cross, pts, line, mat, op: base, target: base, base });
    }
  }

  private addBranch(from: THREE.Vector3, to: THREE.Vector3, color: THREE.Color, op: number, a: string, b: string) {
    const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: op, depthWrite: false });
    this.scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([from, to]), mat));
    this.branches.push({ mat, op, target: op, base: op, a, b });
  }

  private addIdea(idea: WebData["ideas"][number], topicId: string, p: THREE.Vector3, color: THREE.Color, floating = false) {
    this.addNode({ id: idea.id, kind: "idea", topicId, pos: p, radius: MOON[0], color, label: idea.title, floating, moons: Math.min(6, idea.addOns?.length || 0), said: idea.said || 1 });
  }

  private addNode(o: { id: string; kind: Kind; topicId: string; pos: THREE.Vector3; radius: number; color: THREE.Color; label: string; floating?: boolean; moons?: number; said?: number }) {
    const group = new THREE.Group(); group.position.copy(o.pos); this.scene.add(group);
    const star = o.kind !== "idea";
    let ring: THREE.ShaderMaterial | undefined, light = -1;
    const seed = hash(o.id), moons: number[] = [], skins = star ? PLANETS : ROCKS;
    const ball = this.planets.add(o.pos, o.radius, o.color, skins[Math.floor(hash(o.id + "k") * skins.length)], hash(o.id + "s"), star ? 0.025 : 0.05 + seed * 0.05);
    if (star) {
      light = 1 + [...this.nodes.values()].filter(n => n.kind !== "idea").length;
      if (light < this.lights) this.sh.uLightPos.value[light].copy(o.pos); else light = -1;
    } else {
      if ((o.said || 1) > 1) { const r = rings(o.said!, AMBER, seed, this.lights, this.sh); r.scale.setScalar(o.radius); group.add(r); ring = r.material }
      // a speck circling it for each thing added to the idea later. They show when you're close.
      for (let i = 0; i < (o.moons || 0); i++) moons.push(this.planets.add(o.pos, 0.14 + ((seed * 10 + i) % 1) * 0.06, WHITE, 2 + (i % 2), (seed + i * 0.3) % 1, 0.1));
    }
    const div = document.createElement("div");
    div.className = "cw-label " + (o.kind === "topic" ? "cw-topic" : o.kind === "sub" ? "cw-subtopic" : o.floating ? "cw-idea cw-floating" : "cw-idea");
    div.textContent = o.label;
    if (star) div.style.setProperty("--c", "#" + o.color.getHexString());
    const label = new CSS2DObject(div); label.position.set(0, o.radius + (star ? 3 : 1.6), 0); label.center.set(0.5, 1); group.add(label);
    const n: NodeRec = { id: o.id, kind: o.kind, topicId: o.topicId, pos: o.pos.clone(), base: o.pos.clone(), radius: o.radius, floating: !!o.floating, group, color: o.color, light, grow: o.radius, ring, ball, label, shown: -1, moons, op: 1, target: 1, want: 0, lv: 0, lw: 0, below: false, phase: seed * 10 };
    this.nodes.set(o.id, n); if (!star) this.balls.push(n);
  }

  // How important you've said each idea is: its moon grows or shrinks to match, without redrawing the web.
  sizes(of: Map<string, number>) { for (const n of this.balls) n.grow = MOON[of.get(n.id) || 0] || MOON[0]; this.busyUntil = Math.max(this.busyUntil, performance.now() + 1500) }

  // ---------- views ----------
  private family(topicId: string) { return new Set(this.data.topics.filter(t => t.id === topicId || t.parentId === topicId).map(t => t.id)) }
  private computeVis() {
    this.vis.clear(); this.visLinks.clear();
    const v = this.view;
    if (v.mode === "all") {
      for (const n of this.nodes.values()) this.vis.set(n.id, 1);
      for (const l of this.links) this.visLinks.add(l.id);
    } else if (v.mode === "topic") {
      const fam = this.family(v.id);
      for (const n of this.nodes.values()) this.vis.set(n.id, fam.has(n.topicId) ? 1 : 0);
      for (const l of this.links) if (this.vis.get(l.a) && this.vis.get(l.b)) this.visLinks.add(l.id);
    } else {
      const ends = new Set<string>();
      for (const l of this.links) if (l.cross) { this.visLinks.add(l.id); ends.add(l.a); ends.add(l.b) }
      for (const n of this.nodes.values()) this.vis.set(n.id, ends.has(n.id) ? 1 : n.kind !== "idea" ? 0.45 : 0.07);
    }
  }
  setView(v: View, fly = true) { this.view = v; this.computeVis(); if (fly) this.overview(); else this.select(null, false) }
  private frame(pts: THREE.Vector3[], pad: number) {
    const c = pts.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / pts.length);
    this.flyTo(c, this.fitDist(Math.max(...pts.map(p => p.distanceTo(c))) + pad));
  }

  // ---------- highlighting ----------
  select(s: Selection | null, fly = true) {
    this.sel = s; this.busyUntil = Math.max(this.busyUntil, performance.now() + 2500);
    const full = new Set<string>(), half = new Set<string>(), hot = new Set<string>();
    const { links, constellations, ideas, topics } = this.data;
    if (s?.kind === "idea") {
      full.add(s.id); const t = ideas.find(i => i.id === s.id)?.topicId; if (t) half.add(t);
      for (const l of links) if ((l.a === s.id || l.b === s.id) && this.visLinks.has(l.id)) { hot.add(l.id); full.add(l.a === s.id ? l.b : l.a) }
    } else if (s?.kind === "link") {
      const l = links.find(x => x.id === s.id); if (l) { full.add(l.a); full.add(l.b); hot.add(l.id) }
    } else if (s?.kind === "constellation") {
      const c = constellations.find(x => x.id === s.id); if (c) { c.ideaIds.forEach(i => full.add(i)); for (const l of links) if (full.has(l.a) && full.has(l.b)) hot.add(l.id) }
    } else if (s?.kind === "topic") {
      const fam = this.family(s.id);
      for (const id of fam) full.add(id);
      ideas.filter(i => fam.has(i.topicId)).forEach(i => full.add(i.id));
      for (const l of links) if ((full.has(l.a) || full.has(l.b)) && this.visLinks.has(l.id)) { hot.add(l.id); if (!full.has(l.a)) half.add(l.a); if (!full.has(l.b)) half.add(l.b) }
      const p = topics.find(t => t.id === s.id)?.parentId; if (p) half.add(p);
    }
    if (s && s.kind !== "topic") for (const id of [...full]) { const t = this.nodes.get(id)?.topicId; if (t && t !== FLOAT && !full.has(t)) { half.add(t); const p = topics.find(x => x.id === t)?.parentId; if (p) half.add(p) } }
    const none = !s, cap = (id: string) => this.vis.get(id) ?? 0;
    for (const n of this.nodes.values()) n.target = Math.min(cap(n.id), none || full.has(n.id) ? 1 : half.has(n.id) ? 0.5 : 0.1);
    for (const l of this.links) l.target = !this.visLinks.has(l.id) ? 0 : none ? l.base : hot.has(l.id) ? 0.8 : l.base * 0.15;
    const crossMode = this.view.mode === "cross";
    for (const b of this.branches) {
      const shown = Math.min(cap(b.a), cap(b.b!)) >= 0.4 && !crossMode;
      b.target = !shown ? (crossMode ? 0.03 : 0) : none ? b.base : (full.has(b.a) || half.has(b.a)) && (full.has(b.b!) || half.has(b.b!)) ? b.base * 2.2 : 0.03;
    }
    for (const c of this.clouds) c.target = cap(c.a) <= 0 ? 0 : (none || full.has(c.a) || half.has(c.a) ? c.base : c.base * 0.3) * (crossMode ? 0.5 : 1);
    if (s && s.kind !== "link" && s.kind !== "constellation" && !still()) { // a flash of light spreads out from what you tapped
      const n = this.nodes.get(s.id); if (n) { this.sh.uWaveAt.value.copy(n.pos); this.waveT = 0 }
    }
    this.lit = full; if (fly) this.focus();
  }
  // Bring what's selected into the part of the screen the card leaves free.
  private lit = new Set<string>();
  private focus() {
    const s = this.sel; if (!s) return;
    if (s.kind === "topic") { // the planet in the middle, with as much of its family as fits without shrinking it to a dot
      const n = this.nodes.get(s.id), fam = this.family(s.id); if (!n) return;
      const far = Math.max(0, ...[...this.nodes.values()].filter(x => fam.has(x.topicId)).map(x => x.pos.distanceTo(n.pos)));
      this.flyTo(n.pos.clone(), this.fitDist(clamp(far + 3, n.radius * 1.8, 25)), 1100, this.sunny(n.pos));
    }
    else if (s.kind === "idea") {
      // Come round to its sunlit side, with some shadow left so it looks round, and never with its planet in the way.
      const n = this.nodes.get(s.id)!, planet = this.nodes.get(n.topicId), dist = this.fitDist(n.grow * 4.2 + 2), to = STAR.clone().sub(n.pos).normalize();
      const now = this.camera.position.clone().sub(this.controls.target).normalize(), side = now.addScaledVector(to, -now.dot(to)); if (side.lengthSq() < 0.01) side.set(0, 1, 0).addScaledVector(to, -to.y); side.normalize();
      let best = new THREE.Vector3(), room = -1;
      for (let i = 0; i < 8; i++) {
        const dir = to.clone().multiplyScalar(0.55).addScaledVector(side.clone().applyAxisAngle(to, (i % 2 ? -1 : 1) * Math.ceil(i / 2) * (Math.PI / 4)), 0.83);
        const clear = planet ? new THREE.Line3(n.pos, n.pos.clone().addScaledVector(dir, dist)).closestPointToPoint(planet.pos, true, this.v).distanceTo(planet.pos) - planet.radius : 9;
        if (clear > room) { room = clear; best = dir } if (clear > 2.5) break;
      }
      this.flyTo(n.pos.clone(), dist, 1100, best);
    }
    else if (s.kind === "link") { const l = this.links.find(x => x.id === s.id)!; this.frame(l.pts.filter((_, i) => i % 10 === 0).concat([l.pts[l.pts.length - 1]]), 5) }
    else this.frame([...this.lit].map(id => this.nodes.get(id)!.pos), 6);
  }
  // A direction to look from that shows a planet mostly lit: above, towards the sun and a little to one side.
  private sunny(at: THREE.Vector3) { const to = STAR.clone().sub(at).setY(0).normalize(); return new THREE.Vector3(to.x * 0.55 - to.z * 0.45, 0.72, to.z * 0.55 + to.x * 0.45) }
  // How far back the camera must sit for a ball of this size to fit in the visible part of the screen.
  private fitDist(radius: number) {
    const v = Math.tan((this.camera.fov * Math.PI) / 360) * Math.max(0.35, (this.h - this.inset - this.top) / this.h), hv = Math.tan((this.camera.fov * Math.PI) / 360) * this.camera.aspect;
    return clamp((radius / Math.min(v, hv)) * 1.12, 12, 560);
  }

  // Far enough back that the whole web fits, whichever way up the phone is.
  // On a tall phone screen look down more steeply, so the ring fills the height instead of a thin band across the middle.
  private lift() { return this.w < this.h ? 1.9 : OVERVIEW.height }
  // The web is roughly flat, spinning slowly about its middle, seen from above at an angle. Work out the closest the camera
  // can be with the furthest-out thing still on screen at any point in the spin (fitting a ball around it all instead
  // leaves a tall phone screen mostly empty).
  private overviewDist() {
    const t = Math.tan((this.camera.fov * Math.PI) / 360), v = t * Math.max(0.4, (this.h - this.top) / this.h), hv = t * this.camera.aspect;
    const all = [...this.nodes.values()];
    const rh = Math.max(20, ...all.map(n => Math.hypot(n.pos.x, n.pos.z) + n.radius + 3)), ym = Math.max(0, ...all.map(n => Math.abs(n.pos.y) + n.radius));
    const phi = Math.atan(this.lift()), sin = Math.sin(phi), cos = Math.cos(phi);
    const wide = rh * Math.sqrt(cos * cos + 1 / (hv * hv)), tall = rh * (cos + sin / v) + (ym * cos) / v;
    return clamp(Math.max(wide, tall) * 1.04, 40, 560);
  }
  // A popup covers the bottom of the screen: shift the picture up so what you tapped sits in the space that's left.
  setInset(px: number) { const grew = px > this.inset + 4; this.inset = px; this.applyInset(); if (grew) this.focus() } // the card has opened: fit into what's left
  setTop(px: number) { this.top = px; this.applyInset() }
  private applyInset() {
    const shift = (this.inset - this.top) / 2; // centre things in the space between the top bar and the popup
    this.camera.setViewOffset(this.w, this.h, 0, shift, this.w, this.h);
  }
  // Back to seeing everything in the current view.
  overview() {
    this.select(null, false);
    const shown = [...this.nodes.values()].filter(n => (this.vis.get(n.id) || 0) >= 1).map(n => n.pos);
    if (this.view.mode !== "all" && shown.length) { this.controls.autoRotate = false; this.frame(shown, 6); return }
    this.flyTo(new THREE.Vector3(), this.overviewDist(), 1200, new THREE.Vector3(0, this.lift(), 1)); this.controls.autoRotate = !still();
  }
  zoom(f: number) { const t = this.controls.target, d = this.camera.position.distanceTo(t); this.flyTo(t.clone(), clamp(d * f, this.controls.minDistance, this.controls.maxDistance), 400) }

  private flyTo(target: THREE.Vector3, dist: number, dur = 900, dir?: THREE.Vector3) {
    const d = (dir || this.camera.position.clone().sub(this.controls.target)).normalize();
    if (!Number.isFinite(d.x) || d.lengthSq() < 0.5) d.set(0, 0.4, 1).normalize();
    this.fly = { fromP: this.camera.position.clone(), toP: target.clone().add(d.multiplyScalar(dist)), fromT: this.controls.target.clone(), toT: target.clone(), t0: performance.now(), dur: still() ? 1 : dur };
    this.busyUntil = performance.now() + dur + 1500;
  }

  private lost = () => { this.paused = true; this.renderer.domElement.style.visibility = "hidden"; this.onLost() };

  // ---------- tapping ----------
  private pDown = (e: PointerEvent) => { if (e.isPrimary) this.down = { x: e.clientX, y: e.clientY, t: performance.now() } };
  private pUp = (e: PointerEvent) => {
    const d = this.down; this.down = null;
    if (!d || !e.isPrimary || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8 || performance.now() - d.t > 400) return;
    const r = this.renderer.domElement.getBoundingClientRect(), hit = this.pick(e.clientX - r.left, e.clientY - r.top);
    if (!hit && !this.sel) return;
    this.select(hit, !!hit); this.onPick(hit);
  };
  // Slide a name sideways so it isn't cut off by the screen's edge or hidden under the zoom buttons.
  private nudge(x: number, y: number, wd: number) {
    const right = this.w - (y < 210 ? 62 : 6), half = wd / 2;
    return x < half + 6 ? Math.min(half + 6 - x, half) : x > right - half ? -Math.min(x + half - right, half) : 0;
  }
  private toScreen(v: THREE.Vector3) {
    const p = this.v.copy(v).project(this.camera);
    return { x: (p.x + 1) / 2 * this.w, y: (1 - p.y) / 2 * this.h, behind: p.z > 1 };
  }
  private pick(x: number, y: number): Selection | null {
    let best: { s: Selection; score: number } | null = null;
    const f = this.h / 2 / Math.tan((this.camera.fov * Math.PI) / 360);
    for (const n of this.nodes.values()) {
      if (n.op < 0.3) continue;
      const s = this.toScreen(n.pos); if (s.behind) continue;
      const pr = (n.radius * f) / this.camera.position.distanceTo(n.pos), d = Math.hypot(s.x - x, s.y - y);
      if (d < Math.max(22, pr + 10)) { const score = d - pr; if (!best || score < best.score) best = { s: { kind: n.kind === "idea" ? "idea" : "topic", id: n.id }, score } }
    }
    if (best) return best.s;
    let bestL: { id: string; d: number } | null = null;
    for (const l of this.links) {
      if (l.op < 0.03) continue;
      let prev = this.toScreen(l.pts[0]);
      for (let i = 1; i < l.pts.length; i++) {
        const cur = this.toScreen(l.pts[i]);
        if (!prev.behind && !cur.behind) {
          const dx = cur.x - prev.x, dy = cur.y - prev.y, len2 = dx * dx + dy * dy || 1, k = clamp(((x - prev.x) * dx + (y - prev.y) * dy) / len2, 0, 1);
          const d = Math.hypot(prev.x + k * dx - x, prev.y + k * dy - y);
          if (d < 18 && (!bestL || d < bestL.d)) bestL = { id: l.id, d };
        }
        prev = cur;
      }
    }
    return bestL ? { kind: "link", id: bestL.id } : null;
  }

  // ---------- every frame ----------
  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    if (document.hidden || this.paused) return;
    const now = performance.now(), busy = now < this.busyUntil; if (!busy && now - this.last < 28) return;
    const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now;
    const k = 1 - Math.exp(-dt * 7), time = this.calm ? 0 : now / 1000;
    if (this.fly) {
      const f = this.fly, p = ease(clamp((now - f.t0) / f.dur, 0, 1));
      this.camera.position.lerpVectors(f.fromP, f.toP, p); this.controls.target.lerpVectors(f.fromT, f.toT, p);
      if (p >= 1) this.fly = null;
    }
    this.controls.update();
    this.light(dt, time, busy);
    const place = this.frameNo++ % 4 === 0; // deciding which names fit can lag a few frames; nobody sees it
    const cam = this.camera.position, focus = this.sel?.kind === "topic" ? this.family(this.sel.id) : this.view.mode === "topic" ? this.family(this.view.id) : null;
    const want: { n: NodeRec; o: number; prio: number; x: number; y: number }[] = [];
    const f = this.h / 2 / Math.tan((this.camera.fov * Math.PI) / 360);
    for (const n of this.nodes.values()) {
      if (n.floating) { // drift slowly, like something not tied to anything
        n.pos.set(n.base.x + Math.sin(time * 0.21 + n.phase) * 1.4, n.base.y + Math.sin(time * 0.33 + n.phase * 2) * 1.1, n.base.z + Math.cos(time * 0.17 + n.phase) * 1.4);
        n.group.position.copy(n.pos); this.planets.move(n.ball, n.pos.x, n.pos.y, n.pos.z);
      }
      if (n === this.comet?.n) this.flyComet(dt, now);
      n.op += (n.target - n.op) * k;
      n.group.visible = n.op > 0.01;
      if (n.radius !== n.grow) {
        n.radius = this.calm || Math.abs(n.grow - n.radius) < 0.01 ? n.grow : n.radius + (n.grow - n.radius) * k * 0.6; this.planets.size(n.ball, n.radius);
        const ring = n.group.children.find(c => c instanceof THREE.Mesh); ring?.scale.setScalar(n.radius);
      }
      this.planets.fade(n.ball, n.op);
      if (n.ring) n.ring.uniforms.uOp.value = n.op;
      const dist = cam.distanceTo(n.pos);
      let lo: number;
      if (n.kind === "topic") lo = 1;
      else if (n.kind === "sub") lo = Math.max(clamp((240 - dist) / 60, 0, 1), focus?.has(n.id) ? 1 : 0);
      else lo = Math.max(clamp((100 - dist) / 40, 0, 1), focus?.has(n.topicId) || (this.sel && n.target === 1 && this.sel.kind !== "topic") ? 1 : 0);
      if (n === this.comet?.n && this.comet.p < 1) lo = 0; // named once it has landed
      const o = lo * (n.kind === "idea" ? n.op : Math.max(n.op, n.target > 0 ? 0.6 : 0));
      if (place && o > (n.kind === "idea" ? 0.35 : 0.03)) { // a name too faint to read is only clutter
        const sc = this.toScreen(n.pos);
        if (!sc.behind && sc.x > -8 && sc.x < this.w + 8) want.push({ n, o, x: sc.x, y: sc.y - (n.radius * f) / dist - 4, prio: (n.kind === "topic" ? 1e6 : n.kind === "sub" ? 8e5 : 0) + (this.sel?.id === n.id ? 5e5 : 0) + n.target * 1e4 - dist });
      }
      if (n.moons.length) {
        const mo = clamp((50 - dist) / 22, 0, 1) * n.op;
        n.moons.forEach((m, i) => {
          this.planets.fade(m, mo); if (mo < 0.02) return;
          const a = time * 0.3 + (i * Math.PI * 2) / n.moons.length, r = n.radius * (n.ring ? 2.6 : 1.3) + 0.9 + (i % 2) * 0.5;
          this.planets.move(m, n.pos.x + Math.cos(a) * r, n.pos.y + Math.sin(a * 0.7 + i) * 0.5, n.pos.z + Math.sin(a) * r);
        });
      }
    }
    this.glint();
    // place names from most to least important; skip any that would overlap one already placed
    if (place) {
    want.sort((a, b) => b.prio - a.prio);
    const placed: { x1: number; y1: number; x2: number; y2: number; of?: NodeRec }[] = [{ x1: 0, x2: this.w, y1: -50, y2: this.top - 8 }, { x1: this.w - 60, x2: this.w + 400, y1: -50, y2: 196 }], show = new Map<NodeRec, number>();
    const size = new Map<NodeRec, number>();
    for (const n of this.nodes.values()) { // no names across planets, moons or rings
      const r = ((n.radius * f) / cam.distanceTo(n.pos)) * (n.ring ? 2.3 : 1); size.set(n, r); if (r < 5 || n.op < 0.3) continue;
      const p = this.toScreen(n.pos); if (!p.behind) placed.push({ x1: p.x - r, x2: p.x + r, y1: p.y - r, y2: p.y + r, of: n });
    }
    for (const w of want) {
      const el = w.n.label.element;
      if (!w.n.lw) { w.n.lw = el.offsetWidth; w.n.lh = el.offsetHeight }
      // above it if there's room, otherwise below; a topic's name shows either way
      const wd = w.n.lw || 80, hgt = w.n.lh || 20, x = w.x + this.nudge(w.x, w.y, wd), pr = size.get(w.n)!, mid = w.y + (w.n.radius * f) / cam.distanceTo(w.n.pos) + 4;
      const at = (below: boolean) => { const y = below ? mid + pr + 3 : mid - pr - 4 - hgt; return { x1: x - wd / 2, y1: y, x2: x + wd / 2, y2: y + hgt } };
      const free = (r: ReturnType<typeof at>) => !placed.some(p => p.of !== w.n && r.x1 < p.x2 && r.x2 > p.x1 && r.y1 < p.y2 && r.y2 > p.y1);
      const first = w.n.below; let side = first;
      if (!free(at(first))) { side = !first; if (!free(at(side))) { if (w.n.kind !== "topic" || placed.some(p => !p.of && at(first).y1 < p.y2 && at(first).y2 > p.y1 && at(first).x1 < p.x2 && at(first).x2 > p.x1)) continue; side = first } }
      w.n.below = side; placed.push(at(side)); show.set(w.n, w.o);
    }
    for (const n of this.nodes.values()) n.want = show.get(n) || 0;
    }
    for (const n of this.nodes.values()) {
      n.lv += (n.want - n.lv) * Math.min(1, k * 1.6);
      const o = n.lv < 0.03 ? 0 : Math.round(n.lv * 50) / 50; n.label.visible = o > 0;
      if (o > 0 && n.lw) { const s = this.toScreen(n.pos); n.label.center.set(0.5 - this.nudge(s.x, s.y, n.lw) / n.lw, n.below ? 0 : 1); const off = n.radius * (n.ring ? 2.3 : 1) + (n.radius > 1.6 ? 0.5 : 0.3); n.label.position.y = n.below ? -off : off }
      if (o !== n.shown) { n.shown = o; n.label.element.style.opacity = String(o) } // only touch the page when something changed
    }
    const due = this.comet && this.comet.p < 1 ? this.comet.n.id : ""; // its lines wait until it's there
    for (const l of this.links) {
      l.op = due && (l.a === due || l.b === due) ? 0 : l.op + (l.target - l.op) * k; l.mat.color.setScalar(l.op); l.line.visible = l.op > 0.01;
    }
    for (const b of this.branches) { b.op = due && b.a === due ? 0 : b.op + (b.target - b.op) * k; b.mat.opacity = b.op }
    for (const c of this.clouds) {
      c.op += (c.target - c.op) * k; // gas is thin: from inside a nebula you barely see it
      if (c.sprite) { const n = this.nodes.get(c.a)!; c.sprite.position.copy(n.pos).sub(cam).setLength(n.radius * 1.6).add(n.pos) } // behind its planet: at the same depth the two flicker
      c.mat.opacity = c.cloud ? c.op * clamp(cam.distanceTo(this.nodes.get(c.a)!.pos) / (c.cloud * 2.6), 0.22, 1) : c.op;
    }
    this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera);
  };

  // Everything to do with light: a sun that shimmers, the flash from a tap, and exposure that adjusts like a camera's.
  private light(dt: number, time: number, busy: boolean) {
    const sh = this.sh; sh.uTime.value = time; this.skyBox.position.copy(this.camera.position);
    if (this.waveT >= 0) { this.waveT += dt; sh.uWaveR.value = this.waveT * 26; sh.uWaveI.value = Math.max(0, 1 - this.waveT / 1.8); if (this.waveT > 1.8) this.waveT = -1 }
    const far = this.camera.position.distanceTo(STAR), glare = (3.6 * 3.6) / (far * far);
    this.star.mat.uniforms.uHeat.value = (1 + 0.04 * Math.sin(time * 0.7)) * (1 + 1.4 * clamp((far - 60) / 80, 0, 1)); // from afar only the glare is left; close up you see the surface
    this.star.glow.opacity = this.sel || this.view.mode !== "all" ? 0.6 : 0.9;
    for (const n of this.nodes.values()) if (n.light > 0) sh.uLightCol.value[n.light].copy(n.color).lerp(WHITE, 0.2).multiplyScalar((n.kind === "topic" ? 0.34 : 0.24) * n.op); // sunlight bounced off the planet
    const quiet = this.sel || this.view.mode !== "all" ? 0.5 : 1, want = quiet / (1 + glare * 22); // look at something bright and the background darkens
    sh.uExposure.value += (want - sh.uExposure.value) * (1 - Math.exp(-dt * 2.5));
    // If this phone can't keep up, draw slightly fewer pixels rather than stutter.
    if (busy) this.slow = dt > 0.028 ? this.slow + 1 : Math.max(0, this.slow - 1);
    if (this.slow > 50 && DPR.value > 1.25) { this.slow = 0; DPR.value = Math.max(1.25, DPR.value - 0.4); this.renderer.setPixelRatio(DPR.value); this.glints.material.size = 17 * DPR.value }
  }
  private glint() {
    const p = this.glints.geometry.getAttribute("position") as THREE.BufferAttribute, c = this.glints.geometry.getAttribute("color") as THREE.BufferAttribute;
    this.balls.forEach((n, i) => { const o = n.op * 0.8 * clamp((this.camera.position.distanceTo(n.pos) - 30) / 60, 0, 1); p.setXYZ(i, n.pos.x, n.pos.y, n.pos.z); c.setXYZ(i, n.color.r * o, n.color.g * o, n.color.b * o) });
    p.needsUpdate = c.needsUpdate = true;
  }

  private resize() {
    const r = this.host.getBoundingClientRect(); this.w = Math.max(1, r.width); this.h = Math.max(1, r.height);
    this.renderer.setSize(this.w, this.h); this.labels.setSize(this.w, this.h);
    this.camera.aspect = this.w / this.h; this.applyInset(); this.camera.updateProjectionMatrix();
    for (const l of this.links) l.mat.resolution.set(this.w, this.h);
  }

  dispose() {
    this.gone = true; cancelAnimationFrame(this.raf); this.galaxy.stop(); this.ro.disconnect(); this.controls.dispose();
    this.renderer.domElement.removeEventListener("pointerdown", this.pDown); this.renderer.domElement.removeEventListener("pointerup", this.pUp);
    this.scene.traverse(o => {
      const m = o as THREE.Mesh; if (m.geometry !== SUN_BALL) m.geometry?.dispose?.();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined; (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach(x => x.dispose());
    });
    this.tex.dispose(); this.renderer.dispose();
    this.renderer.domElement.remove(); this.labels.domElement.remove();
  }
}
