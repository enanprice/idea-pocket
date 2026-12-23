// Records your voice with the phone's built-in recorder (MediaRecorder).
//
// - Format: iPhones record audio/mp4; most other browsers record webm. We ask for the first one the browser supports.
// - Every second, the newest piece of audio is written to the phone's database as a "draft", so a crash loses at most a second.
// - Recordings stop on their own at 3 minutes (keeps transcription costs predictable later).
// - While recording, the screen is kept awake if the phone allows it, and the mic level is reported for the light in the button.
import type { PocketDB } from "./db";
import { newId } from "./db";

export const MAX_MS = 3 * 60 * 1000;
export const WARN_MS = MAX_MS - 15 * 1000;

// In order of preference. mp4 first: it's what iPhones make, and it plays everywhere.
export const MIME_CHOICES = ["audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"];
export function pickMime(isSupported: (t: string) => boolean = t => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(t)): string {
  return MIME_CHOICES.find(t => { try { return isSupported(t) } catch { return false } }) || ""; // "" = let the browser pick
}

export type Finished = { blob: Blob; mime: string; startedAt: number; durationMs: number; draftId: string };
type Events = { onLevel?: (v: number) => void; onTick?: (ms: number) => void; onLimit?: () => void;
  onCut?: () => void;    // the phone stopped the mic (a call, Siri): save what we have
  onNoRoom?: () => void; // the safety copy couldn't be written: storage is probably full
};
export const active = new Set<string>(); // recordings happening right now on this page, so rescue leaves them alone

// Plain-English reasons for the things that can go wrong when asking for the mic.
export function micErrorMessage(e: unknown): string {
  const name = (e as { name?: string })?.name;
  if (name === "NotAllowedError" || name === "SecurityError")
    return "Twiceover isn't allowed to use the microphone. On iPhone: Settings › Apps › Safari › Microphone › Allow (or Ask), then open Twiceover again.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No microphone found on this device.";
  if (name === "NotReadableError") return "The microphone is busy. Is a call or another app using it?";
  if (typeof MediaRecorder === "undefined") return "This browser can't record audio. On iPhone, open Twiceover in Safari.";
  return "Couldn't start recording: " + ((e as Error)?.message || String(e));
}

// The light rises fast and fades slowly, like a lamp's filament, so it follows your voice without flickering.
// Quiet speech still shows (the curve lifts it) and a silent room stays dark.
const STEADY = 0.35; // the glow when the phone can't tell us how loud it is
export function follow(level: number, rms: number, ms: number): number {
  const want = Math.min(1, Math.max(0, rms - 0.006) * 8) ** 0.6;
  return level + (want - level) * (1 - Math.exp(-ms / (want > level ? 45 : 260)));
}

export class VoiceRecorder {
  private rec?: MediaRecorder;
  private stream?: MediaStream;
  private ctx?: AudioContext; private ears: AudioNode[] = []; // held on to: Safari can throw away a listener nothing refers to
  private chunks: Blob[] = [];
  private tick?: ReturnType<typeof setInterval>;
  private raf = 0;
  private wake?: { release: () => Promise<void> };
  private limitHit = false;
  private endedAt = 0;
  private warned = false;
  startedAt = 0;
  draftId = "";
  mime = "";

  constructor(private d: PocketDB, private topicId: string | null, private ev: Events = {}, private replyTo?: string) {}

  async start() {
    this.wakeMeter(); // before anything waits: an iPhone only starts sound inside the tap itself
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    const want = pickMime();
    const rec = new MediaRecorder(this.stream, want ? { mimeType: want, audioBitsPerSecond: 64000 } : undefined);
    this.mime = rec.mimeType || want || "audio/mp4";
    this.draftId = newId(); this.startedAt = Date.now();
    const { draftId, startedAt, mime, topicId, replyTo } = this;
    rec.ondataavailable = e => {
      if (!e.data || !e.data.size) return;
      this.chunks.push(e.data);
      // a copy on the phone, in case the app is killed before you tap save
      this.d.drafts.add({ draftId, startedAt, mime, topicId, ...(replyTo ? { replyTo } : {}), blob: e.data }).catch(() => { if (!this.warned) { this.warned = true; this.ev.onNoRoom?.() } });
    };
    rec.onstop = () => { this.endedAt = Date.now(); this.ev.onCut?.() }; // stop() replaces this, so it only fires when the phone did it
    rec.start(1000); active.add(draftId);
    this.rec = rec;

    this.tick = setInterval(() => {
      const ms = Date.now() - this.startedAt;
      this.ev.onTick?.(ms);
      if (ms >= MAX_MS && !this.limitHit) { this.limitHit = true; this.ev.onLimit?.() }
    }, 200);
    this.meter();
    try { this.wake = await (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request("screen") } catch { /* not allowed: fine */ }
  }

  private wakeMeter() {
    if (!this.ev.onLevel) return;
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctx(); this.ctx.resume().catch(() => {});
    } catch { /* no light: recording still works */ }
  }

  // How loud you are, 0 to 1, many times a second. Only drives the light in the button.
  private meter() {
    const ctx = this.ctx; if (!this.stream || !this.ev.onLevel) return; if (!ctx) { this.ev.onLevel(STEADY); return }
    try {
      const an = ctx.createAnalyser(), mic = ctx.createMediaStreamSource(this.stream), mute = ctx.createGain(); an.fftSize = 512; mute.gain.value = 0;
      mic.connect(an); an.connect(mute); mute.connect(ctx.destination); this.ears = [mic, an, mute]; // silent, but Safari only runs what leads to the speaker
      const buf = new Float32Array(an.fftSize); let level = 0, last = performance.now(), asked = last, heard = last;
      const loop = () => {
        an.getFloatTimeDomainData(buf);
        let sum = 0; for (const v of buf) sum += v * v;
        const now = performance.now(); level = follow(level, Math.sqrt(sum / buf.length), now - last); last = now;
        if (sum > 0 && ctx.state === "running") heard = now;
        if (ctx.state !== "running" && now - asked > 500) { asked = now; ctx.resume().catch(() => {}) } // a call, Siri or dictation can pause it
        // Some phones never tell us how loud it is. A steady glow then still says "recording".
        this.ev.onLevel?.(now - heard < 1200 ? level : STEADY);
        this.raf = requestAnimationFrame(loop);
      };
      loop();
    } catch { this.ev.onLevel(STEADY) }
  }

  // Stop and hand back the finished recording. Saving it is the caller's job (see saveRecording).
  stop(): Promise<Finished> {
    const rec = this.rec;
    return new Promise((resolve, reject) => {
      if (!rec || (rec.state === "inactive" && !this.chunks.length)) { this.cleanup(); reject(new Error("Not recording")); return }
      const done = () => {
        const durationMs = Math.min(MAX_MS, (this.endedAt || Date.now()) - this.startedAt);
        this.cleanup();
        resolve({ blob: new Blob(this.chunks, { type: this.mime }), mime: this.mime, startedAt: this.startedAt, durationMs, draftId: this.draftId });
      };
      if (rec.state === "inactive") { done(); return } // already stopped by the phone
      rec.onstop = done;
      rec.stop();
    });
  }

  // Throw this one away, including its draft pieces.
  async cancel() {
    if (this.rec && this.rec.state !== "inactive") { this.rec.onstop = null; this.rec.ondataavailable = null; this.rec.stop() }
    this.cleanup();
    await this.d.drafts.where("draftId").equals(this.draftId).delete().catch(() => {});
  }

  // Let go of the mic straight away, so the phone's orange mic dot goes off.
  private cleanup() {
    active.delete(this.draftId); clearInterval(this.tick); cancelAnimationFrame(this.raf);
    this.stream?.getTracks().forEach(t => t.stop());
    this.ctx?.close().catch(() => {});
    this.wake?.release().catch(() => {});
    this.stream = undefined; this.ctx = undefined; this.ears = []; this.wake = undefined;
  }
}
