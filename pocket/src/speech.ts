// Free writing-out: the phone's own speech recognition (the same thing as the keyboard's mic button) writes down what you
// say while you record. No AI keys, no cost. Less accurate than the AI version, and iPhones sometimes stop it early,
// so it's a best effort: whatever it heard is kept; if it heard nothing, the note is just audio (and can be written out
// by AI later, if that's switched on). It never touches the recording itself.

type Alt = { transcript: string };
type Result = { isFinal: boolean; 0: Alt; length: number };
type RecEvent = { resultIndex: number; results: ArrayLike<Result> };
type Rec = {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((e: RecEvent) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
};
type RecCtor = new () => Rec;

const ctor = (): RecCtor | undefined => {
  const w = globalThis as unknown as { SpeechRecognition?: RecCtor; webkitSpeechRecognition?: RecCtor };
  return w.SpeechRecognition || w.webkitSpeechRecognition;
};
export const speechAvailable = () => !!ctor();
const KEY = "pocket-phone-words";
export const phoneWordsOn = () => localStorage.getItem(KEY) !== "0"; // on unless you switched it off in Settings
export const setPhoneWords = (on: boolean) => localStorage.setItem(KEY, on ? "1" : "0");

export class LiveWords {
  private rec?: Rec;
  private finals: string[] = [];
  private interim = "";
  private running = false;
  private restarts = 0;
  problem = "";

  constructor(private onText?: (t: string) => void, private make: (() => Rec) | undefined = ctor() ? () => new (ctor()!)() : undefined) {}

  // Call straight from the tap: iPhones only allow it in response to one.
  start(): boolean {
    if (!this.make) return false;
    this.running = true;
    return this.open();
  }

  private open(): boolean {
    try {
      const r = this.make!();
      r.lang = navigator.language || "en-GB"; r.continuous = true; r.interimResults = true;
      r.onresult = e => {
        let interim = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const res = e.results[i], t = res[0]?.transcript || "";
          if (res.isFinal) this.finals.push(t.trim()); else interim += t;
        }
        this.interim = interim.trim();
        this.onText?.(this.text());
      };
      r.onerror = e => {
        if (e.error === "not-allowed" || e.error === "service-not-allowed") { this.problem = "Speech recognition isn't allowed for Twiceover."; this.running = false }
        else if (e.error !== "no-speech" && e.error !== "aborted") this.problem = e.error;
      };
      // iPhones end recognition after a pause or about a minute. Keep it going while you're still recording.
      r.onend = () => {
        if (this.interim) { this.finals.push(this.interim); this.interim = "" }
        if (this.running && this.restarts++ < 20) this.open();
      };
      r.start();
      this.rec = r;
      return true;
    } catch (e) {
      this.problem = (e as Error)?.message || String(e);
      this.running = false;
      return false;
    }
  }

  text() { return [...this.finals, this.interim].filter(Boolean).join(" ").replace(/\s+/g, " ").trim() }

  // Stop and hand back what it heard. Waits a moment for the last words to arrive, but never long.
  finish(waitMs = 700): Promise<string> {
    this.running = false;
    const r = this.rec;
    if (!r) return Promise.resolve(this.text());
    return new Promise(resolve => {
      const done = () => { clearTimeout(t); resolve(this.text()) };
      const t = setTimeout(done, waitMs);
      r.onend = () => { if (this.interim) { this.finals.push(this.interim); this.interim = "" } done() };
      try { r.stop() } catch { done() }
    });
  }

  cancel() { this.running = false; try { this.rec?.abort() } catch { /* already stopped */ } }
}

// A title from the first words, for notes written out on the phone (no AI).
export function wordsTitle(text: string, n = 6) {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (!words.length) return undefined;
  const t = words.slice(0, n).join(" ").replace(/[.,;:!?-]+$/, "");
  return (t.charAt(0).toUpperCase() + t.slice(1) + (words.length > n ? "…" : "")).slice(0, 70);
}
