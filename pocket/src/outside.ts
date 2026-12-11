// Step 7: sending a first step to Apple Reminders (through a Shortcut you make once) or to your Calendar (a .ics file).
// iPhone treats both differently from desktop browsers, so Settings has "try it" buttons to find what works.

// Apple Reminders: web pages can't add reminders directly, but they can run a Shortcut by name and hand it text.
export const SHORTCUT_NAME = "Twiceover to Reminders";
export const shortcutUrl = (text: string) => `shortcuts://run-shortcut?name=${encodeURIComponent(SHORTCUT_NAME)}&input=text&text=${encodeURIComponent(text)}`;
export const shortcutReady = () => localStorage.getItem("pocket-shortcut") === "1";

// Calendar: one event with an alert at the start.
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
// Lines longer than 75 bytes must be folded (a space at the start of the next line).
const fold = (line: string) => { const out: string[] = []; let s = line; while (s.length > 70) { out.push(s.slice(0, 70)); s = " " + s.slice(70) } out.push(s); return out.join("\r\n") };

export function icsFor(e: { title: string; notes?: string; start: Date; minutes?: number; uid: string }) {
  const end = new Date(e.start.getTime() + (e.minutes ?? 30) * 60e3);
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Twiceover//Ideas//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "BEGIN:VEVENT", `UID:${e.uid}@pocket`, `DTSTAMP:${stamp(new Date())}`, `DTSTART:${stamp(e.start)}`, `DTEND:${stamp(end)}`,
    fold(`SUMMARY:${esc(e.title)}`), ...(e.notes ? [fold(`DESCRIPTION:${esc(e.notes)}`)] : []),
    "BEGIN:VALARM", "ACTION:DISPLAY", fold(`DESCRIPTION:${esc(e.title)}`), "TRIGGER:PT0M", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR", ""
  ].join("\r\n");
}

// Tomorrow at your reminder hour (or 9am), local time.
export function tomorrowAt(hour: number, now = new Date()) {
  const d = new Date(now); d.setDate(d.getDate() + 1); d.setHours(hour, 0, 0, 0); return d;
}

export type IcsWay = "open" | "download" | "share";
export const IcsWays: { id: IcsWay; label: string }[] = [
  { id: "open", label: "Way 1: open it" }, { id: "download", label: "Way 2: download it" }, { id: "share", label: "Way 3: share sheet" }
];
export const icsWay = (): IcsWay => (localStorage.getItem("pocket-ics-way") as IcsWay) || "open";

export async function openIcs(ics: string, way: IcsWay = icsWay()) {
  if (way === "open") { location.href = "data:text/calendar;charset=utf-8," + encodeURIComponent(ics); return }
  if (way === "share") {
    const file = new File([ics], "pocket-step.ics", { type: "text/calendar" });
    if (!navigator.canShare?.({ files: [file] })) throw new Error("This phone can't share files from here.");
    await navigator.share({ files: [file] }); return;
  }
  const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: "pocket-step.ics" });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60e3);
}
