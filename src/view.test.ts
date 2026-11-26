import { expect, test } from "vitest";
import { EyeSmoother, TIME_TO_DUCK, spline } from "./view";

const U = 0.01905;
const ground = { crouching: false, grounded: true, still: true };

test("crouching eases the eye down over 0.4 s instead of snapping", () => {
  const v = new EyeSmoother();
  v.update(64 * U, 1 / 60, ground);
  const low = 28 * U;
  const first = v.update(low, 1 / 60, { ...ground, crouching: true });
  expect(first).toBeGreaterThan(60 * U); // barely moved on the first frame
  let y = first;
  for (let t = 0; t < TIME_TO_DUCK; t += 1 / 60)
    y = v.update(low, 1 / 60, { ...ground, crouching: true });
  expect(y).toBeCloseTo(low, 6);
});

test("a step up is followed at 150 u/s, at most 18 u behind", () => {
  const v = new EyeSmoother();
  v.update(64 * U, 1 / 60, ground);
  const up = (64 + 18) * U;
  const y1 = v.update(up, 1 / 60, ground);
  expect(y1).toBeCloseTo(64 * U + 2.5 * U, 6); // 150 u/s × 1/60 s
  let y = y1;
  for (let i = 0; i < 10; i++) y = v.update(up, 1 / 60, ground);
  expect(y).toBeCloseTo(up, 6); // 18 u at 150 u/s takes 0.12 s
});

test("riding a lift or after a teleport, no smoothing", () => {
  const v = new EyeSmoother();
  v.update(1, 1 / 60, ground);
  expect(v.update(1.3, 1 / 60, { ...ground, still: false })).toBe(1.3);
  v.snap();
  expect(v.update(9, 1 / 60, ground)).toBe(9);
});

test("SimpleSpline runs 0 to 1 with flat ends", () => {
  expect([spline(0), spline(0.5), spline(1)]).toEqual([0, 0.5, 1]);
});
