import { describe, expect, test } from "vitest";
import { Vector3 } from "three";
import { crossed, engaged, pairMatrix, placePortal, teleport, type Frame } from "./portal";

// One portal on every kind of surface: 4 walls, floor, ceiling.
const box = { center: new Vector3(0, 0, 0), half: new Vector3(4, 4, 4) };
const view = new Vector3(0.3, -0.2, -1).normalize();
const surfaces: [string, Vector3][] = [
  ["+x", new Vector3(1, 0, 0)],
  ["-x", new Vector3(-1, 0, 0)],
  ["+z", new Vector3(0, 0, 1)],
  ["-z", new Vector3(0, 0, -1)],
  ["floor", new Vector3(0, 1, 0)],
  ["ceiling", new Vector3(0, -1, 0)],
];
const frames = surfaces.map(([name, n]) => {
  const f = placePortal(n.clone().multiplyScalar(4), n, box.center, box.half, view, null);
  if (!f) throw new Error(`no fit on ${name}`);
  return [name, f] as [string, Frame];
});

describe("pairMatrix", () => {
  for (const [a, A] of frames)
    for (const [b, B] of frames)
      test(`${a} -> ${b}`, () => {
        const m = pairMatrix(A, B);
        // just past A's opening, slightly to its right, moving in
        const pos = A.center.clone().addScaledVector(A.normal, -0.01).addScaledVector(A.right, 0.2);
        const vel = A.normal.clone().multiplyScalar(-5);
        teleport(m, pos, vel);
        // comes out in front of B, mirrored left/right, moving out at the same speed
        const want = B.center
          .clone()
          .addScaledVector(B.normal, 0.01)
          .addScaledVector(B.right, -0.2);
        expect(pos.distanceTo(want)).toBeLessThan(1e-9);
        expect(vel.distanceTo(B.normal.clone().multiplyScalar(5))).toBeLessThan(1e-9);
        // and going back undoes it
        const round = pairMatrix(B, A).multiply(m);
        const p = new Vector3(1, 2, 3);
        expect(p.clone().applyMatrix4(round).distanceTo(p)).toBeLessThan(1e-9);
      });
});

describe("placePortal", () => {
  const wall = { c: new Vector3(0, 4, -8.25), h: new Vector3(2, 4, 0.25) }; // 4x8 panel, face at z=-8
  const n = new Vector3(0, 0, 1);

  test("clamps a hit near the edge so the portal fits on the panel", () => {
    const f = placePortal(new Vector3(1.9, 0.1, -8), n, wall.c, wall.h, view, null)!;
    expect(f.center.x).toBeCloseTo(2 - 0.6 - 0.08);
    expect(f.center.y).toBeCloseTo(1 + 0.08);
    expect(f.center.z).toBeCloseTo(-8);
    expect(f.up.y).toBe(1);
  });

  test("rejects a panel too small for a portal", () => {
    const small = new Vector3(0.5, 4, 0.25);
    expect(placePortal(new Vector3(0, 4, -8), n, wall.c, small, view, null)).toBeNull();
  });

  test("a shot onto the other portal bumps to its nearest free side", () => {
    const a = placePortal(new Vector3(-1, 4, -8), n, wall.c, wall.h, view, null)!;
    const b = placePortal(new Vector3(0, 4.5, -8), n, wall.c, wall.h, view, a)!;
    expect(b.center.x).toBeCloseTo(-1 + 1.2, 2); // pushed right, just clear of a
    expect(b.center.y).toBeCloseTo(4.5);
    // dead centre on a: still lands beside it, never on top
    const c = placePortal(new Vector3(-1, 4, -8), n, wall.c, wall.h, view, a)!;
    expect(Math.abs(c.center.x - a.center.x) >= 1.2 || Math.abs(c.center.y - 4) >= 2).toBe(true);
    expect(placePortal(new Vector3(0.3, 4, -8), n, wall.c, wall.h, view, a)!.center.x).toBe(0.3);
  });

  test("fails only when no side of the other portal fits on the panel", () => {
    const tight = new Vector3(1.25, 1.2, 0.25); // 2.5 x 2.4 panel: room for one portal
    const a = placePortal(new Vector3(-1, 4, -8), n, wall.c, tight, view, null)!;
    expect(placePortal(new Vector3(0.5, 4, -8), n, wall.c, tight, view, a)).toBeNull();
  });

  test("floor portal's top points where the player looks", () => {
    const floor = placePortal(
      new Vector3(0, 4, 0),
      new Vector3(0, 1, 0),
      box.center,
      box.half,
      view,
      null,
    )!;
    expect(floor.up.z).toBe(-1);
  });
});

describe("crossing", () => {
  test("only through the opening, front to back", () => {
    expect(crossed(new Vector3(0, 0, 0.1), new Vector3(0, 0, -0.1))).toBe(true);
    expect(crossed(new Vector3(0, 0, -0.1), new Vector3(0, 0, 0.1))).toBe(false);
    expect(crossed(new Vector3(0.7, 0, 0.1), new Vector3(0.7, 0, -0.1))).toBe(false);
    // fast diagonal move: inside at the plane even though the end point is outside
    expect(crossed(new Vector3(0, 0, 0.5), new Vector3(1, 0, -0.5))).toBe(true);
  });

  test("engaged near the mouth only", () => {
    expect(engaged(new Vector3(0, 0, 0.5))).toBe(true);
    expect(engaged(new Vector3(0, 0, 1.5))).toBe(false);
    expect(engaged(new Vector3(0, 1.2, 0.5))).toBe(false);
  });
});
