import { expect, test } from "vitest";
import { fbm } from "./noise";
import { toShore } from "./pool";
import type { Box } from "./level";

test("the shore: metres to the nearest wall, negative inside it, 1 in open water", () => {
  const wall: Box = { p: [0, 0, 0], s: [2, 4, 1] };
  expect(toShore([wall], 1.25, 0)).toBeCloseTo(0.25);
  expect(toShore([wall], 1.3, 0.9)).toBeCloseTo(0.5); // past the corner: straight to it
  expect(toShore([wall], 0, 0.4)).toBeCloseTo(-0.1);
  expect(toShore([wall], 9, 9)).toBe(1);
  expect(toShore([], 0, 0)).toBe(1);
});

test("the noise joins up with itself where it repeats", () => {
  for (const t of [0.13, 0.5, 0.77]) {
    expect(fbm(0, t, 4, 5, 11)).toBeCloseTo(fbm(1, t, 4, 5, 11), 9);
    expect(fbm(0.9999, t, 4, 5, 11)).toBeCloseTo(fbm(0.0001, t, 4, 5, 11), 1);
    expect(fbm(t, 0.9999, 4, 5, 11)).toBeCloseTo(fbm(t, 0.0001, 4, 5, 11), 1);
  }
});
