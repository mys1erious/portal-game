import { expect, test } from "vitest";
import { cables } from "./cables";
import { toMetres } from "./level";
import { LEVELS } from "./levels";
import { atlas, lamps, lightKey } from "./light";
import baked from "../public/light/index.json";
import { SCRIPTS } from "./script";

const levels = LEVELS.map((l) => toMetres(l));

test("every level gets lamps, and its lightmap faces never overlap", () => {
  for (const l of levels) {
    expect(lamps(l).length, l.name).toBeGreaterThan(0);
    const { size, rects } = atlas(l.boxes);
    const used = new Uint8Array(size * size);
    for (const r of rects)
      for (let y = r.y; y < r.y + r.h; y++)
        for (let x = r.x; x < r.x + r.w; x++) {
          if (used[y * size + x]) throw new Error(`${l.name}: overlap at ${x},${y}`);
          used[y * size + x] = 1;
        }
  }
});

test("each button that opens a door has an unbroken cable to it", () => {
  for (const l of levels) {
    const runs = cables(l);
    for (const t of l.things ?? []) {
      if (t.kind !== "door") continue;
      for (const id of t.on) {
        const wired = l.things!.some(
          (s) =>
            (s.kind === "button" || s.kind === "pedestal" || s.kind === "catcher") && s.id === id,
        );
        if (wired)
          expect(
            runs.map((c) => c.id),
            `${l.name}: ${id}`,
          ).toContain(id);
      }
    }
    for (const c of runs)
      for (let i = 1; i < c.runs.length; i++)
        c.runs[i]!.a.forEach((v, k) => expect(v).toBeCloseTo(c.runs[i - 1]!.b[k]!, 5));
  }
});

test("the baked light of every level is up to date (if not: npm run bake)", () => {
  const now = Object.keys(SCRIPTS).flatMap((style) =>
    levels.map((l) => [`${style}/${l.name.toLowerCase()}`, lightKey(l)]),
  );
  expect(baked).toEqual(Object.fromEntries(now));
});
