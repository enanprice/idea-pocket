// Calendar files and the Shortcuts link for first steps (step 7).
import { describe, expect, it } from "vitest";
import { icsFor, shortcutUrl, tomorrowAt } from "./outside";

describe("calendar file", () => {
  it("is one event with an alert, escaped and folded the way calendars expect", () => {
    const ics = icsFor({ title: "Call Sam, about the van; today", notes: "First step for: Boat", start: new Date(Date.UTC(2026, 11, 11, 9)), uid: "n1" });
    const lines = ics.split("\r\n");
    expect(lines[0]).toBe("BEGIN:VCALENDAR");
    expect(ics).toContain("DTSTART:20261211T090000Z");
    expect(ics).toContain("DTEND:20261211T093000Z");
    expect(ics).toContain("SUMMARY:Call Sam\\, about the van\; today");
    expect(ics).toContain("TRIGGER:PT0M");
    expect(lines.every(l => l.length <= 75)).toBe(true);
    const long = icsFor({ title: "x".repeat(200), start: new Date(0), uid: "n2" }).split("\r\n");
    expect(long.every(l => l.length <= 75)).toBe(true);
    expect(long.filter(l => l.startsWith(" ")).length).toBeGreaterThan(1);
  });
  it("defaults to tomorrow at your reminder hour", () => {
    const d = tomorrowAt(8, new Date(2026, 11, 31, 22));
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2027, 0, 1, 8]);
  });
});

describe("shortcut link", () => {
  it("runs the named Shortcut with the step as text", () => {
    expect(shortcutUrl("Call Sam & co")).toBe("shortcuts://run-shortcut?name=Twiceover%20to%20Reminders&input=text&text=Call%20Sam%20%26%20co");
  });
});
