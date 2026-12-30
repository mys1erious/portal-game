import { expect, test } from "vitest";
import { flatten, pitch } from "./flat.mjs";

test("a voice that slides from 180 to 260 Hz comes out as a few held notes, as long and as loud", () => {
  const rate = 16000;
  let phase = 0;
  const x = Float32Array.from({ length: rate * 1.5 }, (_, i) => {
    phase += (180 + (80 * i) / (rate * 1.5)) / rate;
    return 0.4 * [1, 2, 3, 4].reduce((s, n) => s + Math.sin(2 * Math.PI * n * phase) / n, 0);
  });
  const y = flatten(x, rate);
  const held = (f0) => {
    const v = f0.filter(Boolean);
    return v.filter((f, i) => i > 8 && Math.abs(f / v[i - 8] - 1) < 0.004).length / v.length;
  };
  const loud = (a) => Math.hypot(...a.slice(2000, 20000));
  expect(held(pitch(x, rate))).toBeLessThan(0.3);
  expect(held(pitch(y, rate))).toBeGreaterThan(0.7);
  expect(y.length).toBe(x.length);
  expect(loud(y) / loud(x)).toBeGreaterThan(0.7);
  expect(loud(y) / loud(x)).toBeLessThan(1.4);
});
