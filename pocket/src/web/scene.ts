// The 3D part of the Cosmic Web, drawn with three.js.
//
// What everything means (the same as the "?" key on screen):
//  - a topic is a bright star with a soft cloud and a thin orbit ring; a subtopic is a smaller star circling its topic;
//  - ideas sit around their topic like planets, joined to it by faint lines;
//  - an idea's tiny moons are the things you added to it later (a voice note or a written note each);
//  - an amber halo means you've said that idea more than once;
//  - ideas with no topic float on their own, out past the topics, gently drifting;
//  - lines between ideas mean they're alike in meaning. Inside one topic they take its colour; between topics they're white.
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
import { FLOAT, rootOf, type Selection, type View, type WebData } from "./types";

type Kind = "topic" | "sub" | "idea";
type NodeRec = {
  id: string; kind: Kind; topicId: string; pos: THREE.Vector3; base: THREE.Vector3; radius: number; floating: boolean;
  group: THREE.Group; mesh: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>; glow: THREE.Sprite; halo?: THREE.Sprite;
  label: CSS2DObject; moons: THREE.Sprite[]; op: number; target: number; lv: number; lw: number; phase: number;
};
type LinkRec = {
  id: string; a: string; b: string; cross: boolean; curve: THREE.QuadraticBezierCurve3; pts: THREE.Vector3[];
  line: Line2; mat: LineMaterial; pulse: THREE.Sprite; t: number; speed: number; op: number; target: number; base: number;
};
type Fader = { mat: THREE.Material & { opacity: number }; op: number; target: number; base: number; a: string; b?: string };

const BG = 0x05070a;
const OVERVIEW = { height: 1.1 }; // how far above the web the overview camera sits (1 = 45°); more on tall screens, see lift()
const FLOAT_COLOR = new THREE.Color("#9fb0a8");
const WHITE = new THREE.Color("#ffffff");
const AMBER = new THREE.Color("#f4b860");

function glowTexture(): THREE.Texture {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d")!, grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(255,255,255,1)"); grad.addColorStop(0.18, "rgba(255,255,255,.55)");
  grad.addColorStop(0.45, "rgba(255,255,255,.12)"); grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function ringTexture(): THREE.Texture {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.strokeStyle = "rgba(255,255,255,.95)"; g.lineWidth = 5; g.beginPath(); g.arc(64, 64, 50, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = "rgba(255,255,255,.35)"; g.lineWidth = 2; g.beginPath(); g.arc(64, 64, 60, 0, Math.PI * 2); g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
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
  private extent = 90; // how far the web reaches from the middle, so the overview fits it on screen
  private inset = 0;   // how much of the bottom of the screen a popup is covering
  private top = 112;   // the strip at the top taken by search and the view buttons
  private down: { x: number; y: number; t: number } | null = null;
  private tex = glowTexture();
  private ring = ringTexture();
  onPick: (s: Selection | null) => void = () => {};
  onMove: () => void = () => {};

  constructor(private host: HTMLElement, private data: WebData) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setClearColor(BG);
    this.renderer.domElement.className = "cw-canvas";
    host.appendChild(this.renderer.domElement);
    this.labels = new CSS2DRenderer();
    this.labels.domElement.className = "cw-labels";
    host.appendChild(this.labels.domElement);

    this.camera = new THREE.PerspectiveCamera(55, 1, 0.5, 4000);
    this.camera.position.set(0, 260, 520); // starts far out, then glides in
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.08, rotateSpeed: 0.55, zoomSpeed: 0.9, panSpeed: 0.7, minDistance: 5, maxDistance: 600, autoRotate: true, autoRotateSpeed: 0.3 });
    this.controls.addEventListener("start", () => { this.controls.autoRotate = false; this.fly = null; this.onMove() });

    this.build();
    this.computeVis();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(host); this.resize();
    const el = this.renderer.domElement;
    el.addEventListener("pointerdown", this.pDown); el.addEventListener("pointerup", this.pUp);
    this.flyTo(new THREE.Vector3(), this.overviewDist(), 2200, new THREE.Vector3(0, this.lift(), 1));
    this.loop();
  }

  // ---------- building the web ----------
  private build() {
    const { topics, ideas, links } = this.data;
    this.stars();
    const known = new Set(topics.map(t => t.id));
    const mains = topics.filter(t => !t.parentId || !known.has(t.parentId));
    const n = mains.length, R = n <= 1 ? 0 : n === 2 ? 44 : 46 + n * 2.5;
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
        centers.set(s.id, c.clone().add(new THREE.Vector3(Math.cos(a) * 23, (j % 2 ? 1 : -1) * 6, Math.sin(a) * 23)));
      });
    }
    const degree = new Map<string, number>();
    for (const l of links) { degree.set(l.a, (degree.get(l.a) || 0) + 1); degree.set(l.b, (degree.get(l.b) || 0) + 1) }

    for (const t of topics) {
      const c = centers.get(t.id); if (!c) continue;
      const sub = !!t.parentId && known.has(t.parentId), color = new THREE.Color(t.color);
      this.addNode({ id: t.id, kind: sub ? "sub" : "topic", topicId: t.id, pos: c, radius: sub ? 1.7 : 2.6, color, label: t.name });
      const neb = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, color, transparent: true, opacity: 0.1, depthWrite: false, blending: THREE.AdditiveBlending }));
      neb.position.copy(c); neb.scale.setScalar(sub ? 40 : 78); this.scene.add(neb);
      this.clouds.push({ mat: neb.material, op: 0.1, target: 0.1, base: sub ? 0.08 : 0.1, a: t.id });
      // a thin, tilted orbit ring: where the topic's ideas live
      const r = sub ? 10 : 15, pts = Array.from({ length: 97 }, (_, i) => { const a = (i / 96) * Math.PI * 2; return new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r) });
      const ringMat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.14, depthWrite: false });
      const loop = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), ringMat);
      loop.position.copy(c); loop.rotation.set(0.35 + hash(t.id) * 0.3, 0, -0.2 + hash(t.id + "z") * 0.4); this.scene.add(loop);
      this.clouds.push({ mat: ringMat, op: 0.14, target: 0.14, base: 0.14, a: t.id });
      if (sub) this.addBranch(centers.get(t.parentId!)!, c, color, 0.3, t.id, t.parentId!);

      // this topic's own ideas, spread evenly on a shell around it (a "Fibonacci sphere")
      const mine = ideas.filter(i => i.topicId === t.id), k = mine.length;
      mine.forEach((idea, j) => {
        const y = k === 1 ? 0 : 1 - (j / (k - 1)) * 2, rr = Math.sqrt(1 - y * y), th = j * 2.39996;
        const dist = (sub ? 10 : 12) + (j % 3) * (sub ? 2.6 : 2.8);
        const p = new THREE.Vector3(Math.cos(th) * rr, y * 0.7, Math.sin(th) * rr).multiplyScalar(dist).add(c);
        this.addIdea(idea, t.id, p, color, degree.get(idea.id) || 0);
        this.addBranch(c, p, color, 0.16, idea.id, t.id);
      });
    }

    // Ideas with no topic don't belong to any star. With three or more topics they drift in the open space in the middle;
    // otherwise on a loose belt out past the topics.
    const topicsReach = Math.max(25, ...[...this.nodes.values()].map(n => n.pos.length() + 16));
    for (const idea of ideas.filter(i => i.topicId === FLOAT || !centers.has(i.topicId))) {
      const a = hash(idea.id) * Math.PI * 2, r = n >= 3 ? R * (0.12 + hash(idea.id + "r") * 0.26) : topicsReach + 14 + hash(idea.id + "r") * 14;
      this.addIdea(idea, FLOAT, new THREE.Vector3(Math.cos(a) * r, (hash(idea.id + "y") - 0.5) * 24, Math.sin(a) * r), FLOAT_COLOR, degree.get(idea.id) || 0, true);
    }

    this.extent = Math.max(30, ...[...this.nodes.values()].map(n => n.pos.length() + n.radius + 6));
    const rootOfIdea = (id: string) => { const t = this.nodes.get(id)?.topicId; return !t || t === FLOAT ? "f:" + id : rootOf(topics, t) };
    for (const l of links) {
      const A = this.nodes.get(l.a), B = this.nodes.get(l.b); if (!A || !B) continue;
      const pa = A.pos, pb = B.pos, mid = pa.clone().add(pb).multiplyScalar(0.5), len = pa.distanceTo(pb);
      let ctrl: THREE.Vector3;
      if (l.cross || A.floating) ctrl = mid.clone().multiplyScalar(0.75).add(new THREE.Vector3(0, 6 + len * 0.1, 0));
      else { const tc = this.nodes.get(rootOfIdea(l.a))?.pos || mid; ctrl = mid.clone().add(mid.clone().sub(tc).normalize().multiplyScalar(5 + len * 0.3)) }
      const curve = new THREE.QuadraticBezierCurve3(pa.clone(), ctrl, pb.clone()), pts = curve.getPoints(40);
      // a line between two topics fades from one topic's colour to the other's, so you can see which two it joins
      const ca = A.mesh.material.color.clone().lerp(WHITE, 0.2), cb = B.mesh.material.color.clone().lerp(WHITE, 0.2), color = ca.clone().lerp(cb, 0.5);
      const geo = new LineGeometry(); geo.setPositions(pts.flatMap(v => [v.x, v.y, v.z]));
      geo.setColors(pts.flatMap((_, i) => { const c = ca.clone().lerp(cb, i / (pts.length - 1)); return [c.r, c.g, c.b] }));
      const base = l.cross ? 0.42 : 0.55;
      // Solid, and dimmed by darkening its colour rather than see-through: see-through wide lines double up where their pieces overlap and look dotted.
      const mat = new LineMaterial({ vertexColors: true, linewidth: (l.cross ? 1 : 1.2) + l.strength * 0.4, depthWrite: false, worldUnits: false });
      mat.color.setScalar(base);
      const line = new Line2(geo, mat); line.computeLineDistances(); this.scene.add(line);
      const pulse = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, color, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
      pulse.scale.setScalar(2.2); this.scene.add(pulse);
      this.links.push({ id: l.id, a: l.a, b: l.b, cross: l.cross, curve, pts, line, mat, pulse, t: Math.random(), speed: 0.08 + Math.random() * 0.12, op: base, target: base, base });
    }
  }

  private addBranch(from: THREE.Vector3, to: THREE.Vector3, color: THREE.Color, op: number, a: string, b: string) {
    const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: op, depthWrite: false });
    this.scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([from, to]), mat));
    this.branches.push({ mat, op, target: op, base: op, a, b });
  }

  private addIdea(idea: WebData["ideas"][number], topicId: string, p: THREE.Vector3, color: THREE.Color, degree: number, floating = false) {
    const extra = Math.min(6, idea.addOns?.length || 0);
    const radius = 0.8 + 0.2 * degree + 0.1 * extra;
    this.addNode({ id: idea.id, kind: "idea", topicId, pos: p, radius, color, label: idea.title, floating, moons: extra, halo: (idea.said || 1) > 1 });
  }

  private addNode(o: { id: string; kind: Kind; topicId: string; pos: THREE.Vector3; radius: number; color: THREE.Color; label: string; floating?: boolean; moons?: number; halo?: boolean }) {
    const group = new THREE.Group(); group.position.copy(o.pos); this.scene.add(group);
    const star = o.kind !== "idea";
    const core = star ? o.color.clone().lerp(new THREE.Color("#ffffff"), o.kind === "topic" ? 0.55 : 0.4) : o.color.clone().lerp(new THREE.Color("#ffffff"), 0.15);
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshBasicMaterial({ color: core, transparent: true }));
    mesh.scale.setScalar(o.radius); group.add(mesh);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, color: o.color, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.scale.setScalar(o.radius * (o.kind === "topic" ? 10 : o.kind === "sub" ? 8 : o.floating ? 5 : 7)); group.add(glow);
    let halo: THREE.Sprite | undefined;
    if (o.halo) {
      halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.ring, color: AMBER, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending }));
      halo.scale.setScalar(o.radius * 4.2); group.add(halo);
    }
    const div = document.createElement("div");
    div.className = "cw-label " + (o.kind === "topic" ? "cw-topic" : o.kind === "sub" ? "cw-subtopic" : o.floating ? "cw-idea cw-floating" : "cw-idea");
    div.textContent = o.label;
    if (star) div.style.setProperty("--c", "#" + o.color.getHexString());
    const label = new CSS2DObject(div); label.position.set(0, o.radius + (star ? 3 : 1.6), 0); label.center.set(0.5, 1); group.add(label);
    // one tiny moon for each thing added to the idea later. They show when you're close.
    const moons: THREE.Sprite[] = [];
    for (let i = 0; i < (o.moons || 0); i++) {
      const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, color: new THREE.Color("#ffffff").lerp(o.color, 0.4), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
      m.scale.setScalar(0.85); group.add(m); moons.push(m);
    }
    this.nodes.set(o.id, { id: o.id, kind: o.kind, topicId: o.topicId, pos: o.pos.clone(), base: o.pos.clone(), radius: o.radius, floating: !!o.floating, group, mesh, glow, halo, label, moons, op: 1, target: 1, lv: 0, lw: 0, phase: hash(o.id) * 10 });
  }

  private stars() {
    const add = (count: number, rMin: number, rMax: number, size: number, opacity: number) => {
      const pos = new Float32Array(count * 3), col = new Float32Array(count * 3), tint = [new THREE.Color("#ffffff"), new THREE.Color("#cfe0ff"), new THREE.Color("#ffe8c8"), new THREE.Color("#d9ccff")];
      for (let i = 0; i < count; i++) {
        const v = new THREE.Vector3().randomDirection().multiplyScalar(rMin + Math.random() * (rMax - rMin));
        pos.set([v.x, v.y, v.z], i * 3); const c = tint[i % tint.length]; col.set([c.r, c.g, c.b], i * 3);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.BufferAttribute(col, 3));
      this.scene.add(new THREE.Points(g, new THREE.PointsMaterial({ size, sizeAttenuation: true, vertexColors: true, transparent: true, opacity, depthWrite: false })));
    };
    add(2600, 500, 1400, 2.4, 0.8);  // distant stars
    add(700, 20, 190, 0.35, 0.35);   // dust between the topics, so zooming in feels like moving through space
  }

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
  setView(v: View) { this.view = v; this.computeVis(); this.overview() }
  private frame(pts: THREE.Vector3[], pad: number) {
    const c = pts.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / pts.length);
    this.flyTo(c, this.fitDist(Math.max(...pts.map(p => p.distanceTo(c))) + pad));
  }

  // ---------- highlighting ----------
  select(s: Selection | null, fly = true) {
    this.sel = s;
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
    for (const l of this.links) l.target = !this.visLinks.has(l.id) ? 0 : none ? l.base : hot.has(l.id) ? 1 : 0.05;
    const crossMode = this.view.mode === "cross";
    for (const b of this.branches) {
      const shown = Math.min(cap(b.a), cap(b.b!)) >= 0.4 && !crossMode;
      b.target = !shown ? (crossMode ? 0.03 : 0) : none ? b.base : (full.has(b.a) || half.has(b.a)) && (full.has(b.b!) || half.has(b.b!)) ? b.base * 2.2 : 0.03;
    }
    for (const c of this.clouds) c.target = cap(c.a) <= 0 ? 0 : (none || full.has(c.a) || half.has(c.a) ? c.base : c.base * 0.3) * (crossMode ? 0.5 : 1);
    if (!fly || !s) return;
    if (s.kind === "topic") this.frame([...full].map(id => this.nodes.get(id)?.pos).filter((p): p is THREE.Vector3 => !!p), 4);
    else if (s.kind === "idea") this.flyTo(this.nodes.get(s.id)!.pos.clone(), this.fitDist(9));
    else if (s.kind === "link") { const l = this.links.find(x => x.id === s.id)!; this.frame(l.pts.filter((_, i) => i % 10 === 0).concat([l.pts[l.pts.length - 1]]), 5) }
    else this.frame([...full].map(id => this.nodes.get(id)!.pos), 6);
  }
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
  setInset(px: number) { this.inset = px; this.applyInset() }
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
    this.flyTo(new THREE.Vector3(), this.overviewDist(), 1200, new THREE.Vector3(0, this.lift(), 1)); this.controls.autoRotate = true;
  }
  zoom(f: number) { const t = this.controls.target, d = this.camera.position.distanceTo(t); this.flyTo(t.clone(), clamp(d * f, this.controls.minDistance, this.controls.maxDistance), 400) }

  private flyTo(target: THREE.Vector3, dist: number, dur = 900, dir?: THREE.Vector3) {
    const d = (dir || this.camera.position.clone().sub(this.controls.target)).normalize();
    if (!Number.isFinite(d.x) || d.lengthSq() < 0.5) d.set(0, 0.4, 1).normalize();
    this.fly = { fromP: this.camera.position.clone(), toP: target.clone().add(d.multiplyScalar(dist)), fromT: this.controls.target.clone(), toT: target.clone(), t0: performance.now(), dur };
  }

  // ---------- tapping ----------
  private pDown = (e: PointerEvent) => { if (e.isPrimary) this.down = { x: e.clientX, y: e.clientY, t: performance.now() } };
  private pUp = (e: PointerEvent) => {
    const d = this.down; this.down = null;
    if (!d || !e.isPrimary || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8 || performance.now() - d.t > 400) return;
    const r = this.renderer.domElement.getBoundingClientRect(), hit = this.pick(e.clientX - r.left, e.clientY - r.top);
    if (!hit && !this.sel) return;
    this.select(hit, !!hit); this.onPick(hit);
  };
  private toScreen(v: THREE.Vector3) {
    const p = v.clone().project(this.camera);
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
      if (l.op < 0.2) continue;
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
    if (document.hidden) return;
    const now = performance.now(), dt = Math.min(0.05, (now - this.last) / 1000); this.last = now;
    const k = 1 - Math.exp(-dt * 7), time = now / 1000;
    if (this.fly) {
      const f = this.fly, p = ease(clamp((now - f.t0) / f.dur, 0, 1));
      this.camera.position.lerpVectors(f.fromP, f.toP, p); this.controls.target.lerpVectors(f.fromT, f.toT, p);
      if (p >= 1) this.fly = null;
    }
    this.controls.update();
    const cam = this.camera.position, focus = this.sel?.kind === "topic" ? this.family(this.sel.id) : this.view.mode === "topic" ? this.family(this.view.id) : null;
    const want: { n: NodeRec; o: number; prio: number; x: number; y: number }[] = [];
    const f = this.h / 2 / Math.tan((this.camera.fov * Math.PI) / 360);
    for (const n of this.nodes.values()) {
      if (n.floating) { // drift slowly, like something not tied to anything
        n.pos.set(n.base.x + Math.sin(time * 0.21 + n.phase) * 1.4, n.base.y + Math.sin(time * 0.33 + n.phase * 2) * 1.1, n.base.z + Math.cos(time * 0.17 + n.phase) * 1.4);
        n.group.position.copy(n.pos);
      }
      n.op += (n.target - n.op) * k;
      n.mesh.material.opacity = n.op; n.group.visible = n.op > 0.01;
      const selected = this.sel && this.sel.id === n.id;
      (n.glow.material as THREE.SpriteMaterial).opacity = n.op * (selected ? 0.75 + 0.25 * Math.sin(time * 3) : 0.85);
      if (n.halo) { (n.halo.material as THREE.SpriteMaterial).opacity = n.op * (0.55 + 0.25 * Math.sin(time * 1.6 + n.phase)); n.halo.material.rotation = time * 0.2 }
      const dist = cam.distanceTo(n.pos);
      let lo: number;
      if (n.kind === "topic") lo = dist < 28 ? 0.35 : 1;
      else if (n.kind === "sub") lo = dist < 18 ? 0.4 : Math.max(clamp((240 - dist) / 60, 0, 1), focus?.has(n.id) ? 1 : 0);
      else lo = Math.max(clamp((100 - dist) / 40, 0, 1), focus?.has(n.topicId) || (this.sel && n.target === 1 && this.sel.kind !== "topic") ? 1 : 0);
      const o = lo * (n.kind === "idea" ? n.op : Math.max(n.op, n.target > 0 ? 0.25 : 0));
      if (o > 0.03) {
        const sc = this.toScreen(n.pos);
        if (!sc.behind) want.push({ n, o, x: sc.x, y: sc.y - (n.radius * f) / dist - 4, prio: (n.kind === "topic" ? 1e6 : n.kind === "sub" ? 8e5 : 0) + (this.sel?.id === n.id ? 5e5 : 0) + n.target * 1e4 - dist });
      }
      if (n.moons.length) {
        const mo = clamp((50 - dist) / 22, 0, 1) * n.op;
        n.moons.forEach((m, i) => {
          const a = time * 0.55 + (i * Math.PI * 2) / n.moons.length, r = n.radius + 1.7 + (i % 2) * 0.6;
          m.position.set(Math.cos(a) * r, Math.sin(a * 0.7 + i) * 0.7, Math.sin(a) * r);
          (m.material as THREE.SpriteMaterial).opacity = mo;
        });
      }
    }
    // place names from most to least important; skip any that would overlap one already placed
    want.sort((a, b) => b.prio - a.prio);
    const placed: { x1: number; y1: number; x2: number; y2: number }[] = [], show = new Map<NodeRec, number>();
    for (const w of want) {
      const el = w.n.label.element;
      if (!w.n.lw) w.n.lw = el.offsetWidth || 80;
      const hgt = w.n.kind === "topic" ? 22 : 16, r = { x1: w.x - w.n.lw / 2 - 3, y1: w.y - hgt - 2, x2: w.x + w.n.lw / 2 + 3, y2: w.y + 2 };
      if (w.n.kind === "topic" || !placed.some(p => r.x1 < p.x2 && r.x2 > p.x1 && r.y1 < p.y2 && r.y2 > p.y1)) { placed.push(r); show.set(w.n, w.o) }
    }
    for (const n of this.nodes.values()) {
      n.lv += ((show.get(n) || 0) - n.lv) * Math.min(1, k * 1.6);
      const el = n.label.element; el.style.opacity = n.lv.toFixed(2); el.style.visibility = n.lv < 0.03 ? "hidden" : "visible";
    }
    for (const l of this.links) {
      l.op += (l.target - l.op) * k; l.mat.color.setScalar(l.op); l.line.visible = l.op > 0.01;
      l.t = (l.t + dt * l.speed * (l.target === 1 ? 2 : 1)) % 1;
      l.pulse.position.copy(l.curve.getPoint(l.t));
      (l.pulse.material as THREE.SpriteMaterial).opacity = Math.min(1, l.op * 1.2) * Math.sin(l.t * Math.PI);
    }
    for (const b of this.branches) { b.op += (b.target - b.op) * k; b.mat.opacity = b.op }
    for (const c of this.clouds) { c.op += (c.target - c.op) * k; c.mat.opacity = c.op }
    this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera);
  };

  private resize() {
    const r = this.host.getBoundingClientRect(); this.w = Math.max(1, r.width); this.h = Math.max(1, r.height);
    this.renderer.setSize(this.w, this.h); this.labels.setSize(this.w, this.h);
    this.camera.aspect = this.w / this.h; this.applyInset(); this.camera.updateProjectionMatrix();
    for (const l of this.links) l.mat.resolution.set(this.w, this.h);
  }

  dispose() {
    cancelAnimationFrame(this.raf); this.ro.disconnect(); this.controls.dispose();
    this.renderer.domElement.removeEventListener("pointerdown", this.pDown); this.renderer.domElement.removeEventListener("pointerup", this.pUp);
    this.scene.traverse(o => {
      const m = o as THREE.Mesh; m.geometry?.dispose?.();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined; (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach(x => x.dispose());
    });
    this.tex.dispose(); this.ring.dispose(); this.renderer.dispose();
    this.renderer.domElement.remove(); this.labels.domElement.remove();
  }
}
