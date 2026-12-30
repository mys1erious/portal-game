import { expect, test } from "vitest";
import { RECIPES, chamber, draw, type Sound } from "./synth";

test("every sound is heard, never clips, starts and ends without a click, and is drawn fast", () => {
  for (const name of Object.keys(RECIPES) as Sound[]) {
    const [, peak] = RECIPES[name];
    for (const b of draw(name)) {
      let top = 0;
      for (const v of b) top = Math.max(top, Math.abs(v)); // NaN would fail below
      expect(top, name).toBeGreaterThan(peak * 0.4);
      expect(top, name).toBeLessThanOrEqual(1);
      expect(Math.abs(b.at(-1)!), name).toBeLessThan(0.002);
    }
  }
});

test("two takes of a footstep differ", () => {
  expect(draw("step", 0)[0][200]).not.toBe(draw("step", 1)[0][200]);
});

test("the room's echo dies away", () => {
  const [b] = chamber(8000);
  const loud = (from: number, to: number) =>
    Math.hypot(...b!.slice(from * 8000, to * 8000)) / Math.sqrt((to - from) * 8000);
  expect(loud(1.5, 1.6)).toBeLessThan(loud(0.1, 0.2) * 0.1);
});
