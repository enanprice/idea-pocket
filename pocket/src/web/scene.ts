// The 3D part of the Cosmic Web, drawn with three.js.
//
// How it's laid out:
//  - each topic is a bright star with a soft coloured cloud around it, spaced around the middle of space;
//  - its ideas sit around it like planets, joined to it by faint "branch" lines;
//  - links between ideas are thicker glowing lines with a small light travelling along them.
//    Links inside a topic take the topic's colour; links between topics are white and curve through the middle.
//
// How it stays readable:
//  - idea names only appear when you're close enough, or when their topic is in focus;
//  - tapping something brightens it and what it touches, and dims everything else;
//  - the camera glides to whatever you tap.
//
// Tapping is worked out on the flat screen (distance from your finger to each star and line),
// which is far more forgiving on a phone than trying to hit a 1-pixel 3D line.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { Line2 } from "three/examples/jsm/lines/Line2.js";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import type { Selection, WebData } from "./types";

type NodeRec = {
  id: string; kind: "topic" | "idea"; topicId: string; pos: THREE.Vector3; radius: number;
  group: THREE.Group; mesh: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>; glow: THREE.Sprite;
  label: CSS2DObject; moons: THREE.Sprite[]; op: number; target: number; lv: number; lw: number;
};
type LinkRec = {
  id: string; a: string; b: string; cross: boolean; curve: THREE.QuadraticBezierCurve3; pts: THREE.Vector3[];
  line: Line2; mat: LineMaterial; pulse: THREE.Sprite; t: number; speed: number; op: number; target: number; base: number;
};
type BranchRec = { ideaId: string; topicId: string; mat: THREE.LineBasicMaterial; op: number; target: number };

const BG = 0x05070a;
const OVERVIEW = { height: 1.15 };

function glowTexture(): THREE.Texture {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d")!, grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(255,255,255,1)"); grad.addColorStop(0.18, "rgba(255,255,255,.55)");
  grad.addColorStop(0.45, "rgba(255,255,255,.12)"); grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

export class CosmicScene {
  private renderer: THREE.WebGLRenderer;
  private labels: CSS2DRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private nodes = new Map<string, NodeRec>();
  private links: LinkRec[] = [];
  private branches: BranchRec[] = [];
  private nebulae: { sprite: THREE.Sprite; topicId: string; op: number; target: number }[] = [];
  private sel: Selection | null = null;
  private fly: { fromP: THREE.Vector3; toP: THREE.Vector3; fromT: THREE.Vector3; toT: THREE.Vector3; t0: number; dur: number } | null = null;
  private raf = 0;
  private last = performance.now();
  private w = 1; private h = 1;
  private ro: ResizeObserver;
  private extent = 90; // how far the web reaches from the middle, so the overview fits it on screen
  private inset = 0;   // how much of the bottom of the screen a popup is covering
  private top = 64;    // the strip at the top taken by the topic buttons
  private down: { x: number; y: number; t: number } | null = null;
  private tex = glowTexture();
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
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.08, rotateSpeed: 0.55, zoomSpeed: 0.9, panSpeed: 0.7, minDistance: 5, maxDistance: 520, autoRotate: true, autoRotateSpeed: 0.35 });
    this.controls.addEventListener("start", () => { this.controls.autoRotate = false; this.fly = null; this.onMove() });

    this.build();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(host); this.resize();
    const el = this.renderer.domElement;
    el.addEventListener("pointerdown", this.pDown); el.addEventListener("pointerup", this.pUp);
    this.flyTo(new THREE.Vector3(), this.overviewDist(), 2200, new THREE.Vector3(0, OVERVIEW.height, 1));
    this.loop();
  }

  // ---------- building the web ----------
  private build() {
    const { topics, ideas, links } = this.data;
    this.stars();
    const n = topics.length, R = n <= 1 ? 0 : n === 2 ? 45 : 62;
    const centers = new Map<string, THREE.Vector3>();
    topics.forEach((t, i) => {
      const a = (i / Math.max(1, n)) * Math.PI * 2 + 0.4;
      centers.set(t.id, new THREE.Vector3(Math.cos(a) * R, n > 2 ? (i % 2 ? 1 : -1) * 15 : 0, Math.sin(a) * R));
    });
    const degree = new Map<string, number>();
    for (const l of links) { degree.set(l.a, (degree.get(l.a) || 0) + 1); degree.set(l.b, (degree.get(l.b) || 0) + 1) }

    for (const t of topics) {
      const c = centers.get(t.id)!, color = new THREE.Color(t.color);
      this.addNode({ id: t.id, kind: "topic", topicId: t.id, pos: c, radius: 2.6, color, label: t.name });
      const neb = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, color, transparent: true, opacity: 0.1, depthWrite: false, blending: THREE.AdditiveBlending }));
      neb.position.copy(c); neb.scale.setScalar(78); this.scene.add(neb);
      this.nebulae.push({ sprite: neb, topicId: t.id, op: 0.1, target: 0.1 });

      // ideas spread evenly on a shell around their topic (a "Fibonacci sphere")
      const mine = ideas.filter(i => i.topicId === t.id), k = mine.length;
      mine.forEach((idea, j) => {
        const y = k === 1 ? 0 : 1 - (j / (k - 1)) * 2, rr = Math.sqrt(1 - y * y), th = j * 2.39996;
        const dist = 15 + (j % 3) * 3.2;
        const p = new THREE.Vector3(Math.cos(th) * rr, y * 0.75, Math.sin(th) * rr).multiplyScalar(dist).add(c);
        const radius = 0.85 + 0.22 * (degree.get(idea.id) || 0);
        this.addNode({ id: idea.id, kind: "idea", topicId: t.id, pos: p, radius, color, label: idea.title });
        const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.18, depthWrite: false });
        const g = new THREE.BufferGeometry().setFromPoints([c, p]);
        this.scene.add(new THREE.Line(g, mat));
        this.branches.push({ ideaId: idea.id, topicId: t.id, mat, op: 0.18, target: 0.18 });
      });
    }

    this.extent = Math.max(30, ...[...this.nodes.values()].map(n => n.pos.length() + n.radius + 6));
    for (const l of links) {
      const A = this.nodes.get(l.a), B = this.nodes.get(l.b); if (!A || !B) continue;
      const pa = A.pos, pb = B.pos, mid = pa.clone().add(pb).multiplyScalar(0.5), len = pa.distanceTo(pb);
      let ctrl: THREE.Vector3;
      if (l.cross) ctrl = mid.clone().multiplyScalar(0.75).add(new THREE.Vector3(0, 6 + len * 0.1, 0));
      else { const tc = this.nodes.get(A.topicId)!.pos; ctrl = mid.clone().add(mid.clone().sub(tc).normalize().multiplyScalar(5 + len * 0.3)) }
      const curve = new THREE.QuadraticBezierCurve3(pa.clone(), ctrl, pb.clone()), pts = curve.getPoints(40);
      const color = l.cross ? new THREE.Color("#f3f0ff") : A.mesh.material.color.clone().lerp(new THREE.Color("#ffffff"), 0.25);
      const geo = new LineGeometry(); geo.setPositions(pts.flatMap(v => [v.x, v.y, v.z]));
      const base = l.cross ? 0.32 : 0.6;
      const mat = new LineMaterial({ color: color.getHex(), linewidth: (l.cross ? 1.2 : 1.5) + l.strength * 0.45, transparent: true, opacity: base, depthWrite: false, blending: THREE.AdditiveBlending, worldUnits: false });
      const line = new Line2(geo, mat); line.computeLineDistances(); this.scene.add(line);
      const pulse = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, color, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
      pulse.scale.setScalar(2.2); this.scene.add(pulse);
      this.links.push({ id: l.id, a: l.a, b: l.b, cross: l.cross, curve, pts, line, mat, pulse, t: Math.random(), speed: 0.08 + Math.random() * 0.12, op: base, target: base, base });
    }
  }

  private addNode(o: { id: string; kind: "topic" | "idea"; topicId: string; pos: THREE.Vector3; radius: number; color: THREE.Color; label: string }) {
    const group = new THREE.Group(); group.position.copy(o.pos); this.scene.add(group);
    const core = o.kind === "topic" ? o.color.clone().lerp(new THREE.Color("#ffffff"), 0.55) : o.color.clone().lerp(new THREE.Color("#ffffff"), 0.15);
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshBasicMaterial({ color: core, transparent: true }));
    mesh.scale.setScalar(o.radius); group.add(mesh);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, color: o.color, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.scale.setScalar(o.radius * (o.kind === "topic" ? 10 : 7)); group.add(glow);
    const div = document.createElement("div");
    div.className = o.kind === "topic" ? "cw-label cw-topic" : "cw-label cw-idea"; div.textContent = o.label;
    if (o.kind === "topic") div.style.setProperty("--c", "#" + o.color.getHexString());
    const label = new CSS2DObject(div); label.position.set(0, o.radius + (o.kind === "topic" ? 3.2 : 1.6), 0); label.center.set(0.5, 1); group.add(label);
    // three tiny moons around each idea: its "what", "why" and "first step". They show when you're close.
    const moons: THREE.Sprite[] = [];
    if (o.kind === "idea") for (let i = 0; i < 3; i++) {
      const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, color: o.color, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
      m.scale.setScalar(0.9); group.add(m); moons.push(m);
    }
    this.nodes.set(o.id, { id: o.id, kind: o.kind, topicId: o.topicId, pos: o.pos.clone(), radius: o.radius, group, mesh, glow, label, moons, op: 1, target: 1, lv: 0, lw: 0 });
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
    add(700, 20, 170, 0.35, 0.35);   // dust between the topics, so zooming in feels like moving through space
  }

  // ---------- highlighting ----------
  select(s: Selection | null, fly = true) {
    this.sel = s;
    const full = new Set<string>(), half = new Set<string>(), hot = new Set<string>();
    const { links, constellations, ideas } = this.data;
    if (s?.kind === "idea") {
      full.add(s.id); const t = ideas.find(i => i.id === s.id)?.topicId; if (t) half.add(t);
      for (const l of links) if (l.a === s.id || l.b === s.id) { hot.add(l.id); full.add(l.a === s.id ? l.b : l.a) }
    } else if (s?.kind === "link") {
      const l = links.find(x => x.id === s.id); if (l) { full.add(l.a); full.add(l.b); hot.add(l.id) }
    } else if (s?.kind === "constellation") {
      const c = constellations.find(x => x.id === s.id); if (c) { c.ideaIds.forEach(i => full.add(i)); for (const l of links) if (full.has(l.a) && full.has(l.b)) hot.add(l.id) }
    } else if (s?.kind === "topic") {
      full.add(s.id); ideas.filter(i => i.topicId === s.id).forEach(i => full.add(i.id));
      for (const l of links) if (full.has(l.a) || full.has(l.b)) { hot.add(l.id); if (!full.has(l.a)) half.add(l.a); if (!full.has(l.b)) half.add(l.b) }
    }
    if (s && s.kind !== "topic") for (const id of [...full]) { const t = this.nodes.get(id)?.topicId; if (t && !full.has(t)) half.add(t) }
    const none = !s;
    for (const n of this.nodes.values()) n.target = none || full.has(n.id) ? 1 : half.has(n.id) ? 0.5 : 0.1;
    for (const l of this.links) l.target = none ? l.base : hot.has(l.id) ? 1 : 0.05;
    for (const b of this.branches) b.target = none ? 0.18 : full.has(b.ideaId) && (full.has(b.topicId) || half.has(b.topicId)) ? 0.4 : 0.04;
    for (const nb of this.nebulae) nb.target = none || full.has(nb.topicId) || half.has(nb.topicId) ? 0.1 : 0.03;
    if (!fly || !s) return;
    const frame = (pts: THREE.Vector3[], pad: number) => {
      const c = pts.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / pts.length);
      this.flyTo(c, this.fitDist(Math.max(...pts.map(p => p.distanceTo(c))) + pad));
    };
    if (s.kind === "topic") frame(ideas.filter(i => i.topicId === s.id).map(i => this.nodes.get(i.id)!.pos).concat([this.nodes.get(s.id)!.pos]), 4);
    else if (s.kind === "idea") this.flyTo(this.nodes.get(s.id)!.pos, this.fitDist(9));
    else if (s.kind === "link") { const l = this.links.find(x => x.id === s.id)!; frame(l.pts.filter((_, i) => i % 10 === 0).concat([l.pts[l.pts.length - 1]]), 5) }
    else frame([...full].map(id => this.nodes.get(id)!.pos), 6);
  }
  // How far back the camera must sit for a ball of this size to fit in the visible part of the screen.
  private fitDist(radius: number) {
    const v = Math.tan((this.camera.fov * Math.PI) / 360) * Math.max(0.35, (this.h - this.inset - this.top) / this.h), hv = Math.tan((this.camera.fov * Math.PI) / 360) * this.camera.aspect;
    return clamp((radius / Math.min(v, hv)) * 1.12, 12, 480);
  }

  // Far enough back that the whole web fits, whichever way up the phone is.
  private overviewDist() {
    const v = Math.tan((this.camera.fov * Math.PI) / 360), hv = v * this.camera.aspect;
    return clamp(this.extent / Math.min(v, hv) * 1.05, 60, 480);
  }
  // A popup covers the bottom of the screen: shift the picture up so what you tapped sits in the space that's left.
  setInset(px: number) { this.inset = px; this.applyInset() }
  private applyInset() {
    const shift = (this.inset - this.top) / 2; // centre things in the space between the top buttons and the popup
    this.camera.setViewOffset(this.w, this.h, 0, shift, this.w, this.h);
  }
  overview() { this.select(null, false); this.flyTo(new THREE.Vector3(), this.overviewDist(), 1200, new THREE.Vector3(0, OVERVIEW.height, 1)); this.controls.autoRotate = true }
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
      if (d < Math.max(22, pr + 10)) { const score = d - pr; if (!best || score < best.score) best = { s: { kind: n.kind, id: n.id }, score } }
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
    const cam = this.camera.position, focusTopic = this.sel?.kind === "topic" ? this.sel.id : null;
    const want: { n: NodeRec; o: number; prio: number; x: number; y: number }[] = [];
    const f = this.h / 2 / Math.tan((this.camera.fov * Math.PI) / 360);
    for (const n of this.nodes.values()) {
      n.op += (n.target - n.op) * k;
      n.mesh.material.opacity = n.op;
      const selected = this.sel && this.sel.id === n.id;
      (n.glow.material as THREE.SpriteMaterial).opacity = n.op * (selected ? 0.75 + 0.25 * Math.sin(time * 3) : 0.85);
      const dist = cam.distanceTo(n.pos);
      let lo: number;
      if (n.kind === "topic") lo = dist < 28 ? 0.35 : 1;
      else lo = Math.max(clamp((100 - dist) / 40, 0, 1), focusTopic === n.topicId || (this.sel && n.target === 1 && this.sel.kind !== "topic") ? 1 : 0);
      const o = lo * (n.kind === "topic" ? Math.max(n.op, 0.25) : n.op);
      if (o > 0.03) {
        const sc = this.toScreen(n.pos);
        if (!sc.behind) want.push({ n, o, x: sc.x, y: sc.y - (n.radius * f) / dist - 4, prio: (n.kind === "topic" ? 1e6 : 0) + (this.sel?.id === n.id ? 5e5 : 0) + n.target * 1e4 - dist });
      }
      if (n.moons.length) {
        const mo = clamp((45 - dist) / 20, 0, 1) * n.op;
        n.moons.forEach((m, i) => {
          const a = time * 0.6 + (i * Math.PI * 2) / 3, r = n.radius + 1.8;
          m.position.set(Math.cos(a) * r, Math.sin(a * 0.7) * 0.6, Math.sin(a) * r);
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
      const hgt = w.n.kind === "topic" ? 20 : 16, r = { x1: w.x - w.n.lw / 2 - 3, y1: w.y - hgt - 2, x2: w.x + w.n.lw / 2 + 3, y2: w.y + 2 };
      if (w.n.kind === "topic" || !placed.some(p => r.x1 < p.x2 && r.x2 > p.x1 && r.y1 < p.y2 && r.y2 > p.y1)) { placed.push(r); show.set(w.n, w.o) }
    }
    for (const n of this.nodes.values()) {
      n.lv += ((show.get(n) || 0) - n.lv) * Math.min(1, k * 1.6);
      const el = n.label.element; el.style.opacity = n.lv.toFixed(2); el.style.visibility = n.lv < 0.03 ? "hidden" : "visible";
    }
    for (const l of this.links) {
      l.op += (l.target - l.op) * k; l.mat.opacity = l.op;
      l.t = (l.t + dt * l.speed * (l.target === 1 ? 2 : 1)) % 1;
      l.pulse.position.copy(l.curve.getPoint(l.t));
      (l.pulse.material as THREE.SpriteMaterial).opacity = Math.min(1, l.op * 1.2) * Math.sin(l.t * Math.PI);
    }
    for (const b of this.branches) { b.op += (b.target - b.op) * k; b.mat.opacity = b.op }
    for (const nb of this.nebulae) { nb.op += (nb.target - nb.op) * k; (nb.sprite.material as THREE.SpriteMaterial).opacity = nb.op }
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
    this.tex.dispose(); this.renderer.dispose();
    this.renderer.domElement.remove(); this.labels.domElement.remove();
  }
}
