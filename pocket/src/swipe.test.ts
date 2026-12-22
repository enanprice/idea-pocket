import { expect, it } from "vitest";
import { swipeVerdict } from "./Swipe";

it("only counts a swipe you meant", () => {
  expect(swipeVerdict(140, 350, 0)).toBe("do");
  expect(swipeVerdict(-140, 350, 0)).toBe("kill");
  expect(swipeVerdict(80, 350, 0.1)).toBeNull();     // let go early
  expect(swipeVerdict(-80, 350, -0.9)).toBe("kill"); // a quick flick
  expect(swipeVerdict(-20, 350, -2)).toBeNull();     // a twitch
  expect(swipeVerdict(-160, 350, 0.6)).toBeNull();   // changed your mind on the way
});
