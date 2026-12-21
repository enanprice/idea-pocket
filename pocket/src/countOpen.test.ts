import { expect, test } from "vitest";
import { openKinds } from "./countOpen";

const none = () => false;
test("first ever Safari visit counts as both a first visit and a daily open", () => {
  expect(openKinds(false, false, none, "2026-12-21")).toEqual(["first_safari", "safari"]);
});
test("Home Screen app, already counted today: nothing", () => {
  const seen = (k: string) => k === "first_home" || k === "home:2026-12-21";
  expect(openKinds(true, false, seen, "2026-12-21")).toEqual([]);
  expect(openKinds(true, false, seen, "2026-12-22")).toEqual(["home"]);
});
test("in-app browsers count daily but never as a first visit", () => {
  expect(openKinds(false, true, none, "2026-12-21")).toEqual(["inapp"]);
});
