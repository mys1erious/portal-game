import { expect, test } from "vitest";
import { grown, recoil } from "./fx";

test("a portal grows out of a point, never shrinks, and is fully open after 0.45 s", () => {
  const sizes = Array.from({ length: 50 }, (_, i) => grown(i / 100));
  expect(sizes[0]).toBeLessThan(0.05);
  expect(sizes[10]).toBeCloseTo(0.4, 1);
  for (let i = 1; i < sizes.length; i++) expect(sizes[i]).toBeGreaterThanOrEqual(sizes[i - 1]!);
  expect(sizes[45]).toBe(1);
});

test("the gun kicks at once and is back before you can shoot twice more", () => {
  expect(recoil(0)).toBe(0);
  expect(recoil(0.09)).toBeCloseTo(1);
  expect(recoil(0.6)).toBeLessThan(0.05);
});
