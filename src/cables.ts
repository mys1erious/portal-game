import { CELL, type Level, type Thing, type V3 } from "./level";

// Cables show what a switch does: a line inlaid in the floor and walls runs from every switch to
// what it powers, and lights up while the switch is on. Routes are found over the level's own
// surfaces (Dijkstra over quarter-cell squares, turns cost extra), so levels don't author them.

const G = CELL / 4; // grid step, m: walls are 1/4 cell thick and everything sits on this grid
const DIRS: V3[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];
const TURN = 8;
const ON_CREAM = 5; // stay off the light panels: doors go there

/** A stretch of cable: from `a` to `b` on a surface with normal `n`, `at` metres along. */
export type Run = { a: V3; b: V3; n: V3; at: number };
export type Cable = { id: string; runs: Run[]; length: number };

type Air = { solid: Uint8Array; cream: Uint8Array; lo: V3; dim: V3 };

/** Quarter-cell voxels: 0 air, 1 inside a wall, 2 inside a glass pane. */
function voxels(level: Level): Air {
  const lo: V3 = [Infinity, Infinity, Infinity];
  const hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const b of level.boxes)
    for (const k of [0, 1, 2] as const) {
      lo[k] = Math.min(lo[k], Math.floor((b.p[k] - b.s[k] / 2) / G) - 1);
      hi[k] = Math.max(hi[k], Math.ceil((b.p[k] + b.s[k] / 2) / G) + 1);
    }
  const dim: V3 = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
  const solid = new Uint8Array(dim[0] * dim[1] * dim[2]);
  const cream = new Uint8Array(solid.length);
  for (const b of level.boxes) {
    const r = [0, 1, 2].map((k) => {
      const a = Math.ceil((b.p[k]! - b.s[k]! / 2) / G - 0.5 - lo[k]! - 1e-6);
      const z = Math.floor((b.p[k]! + b.s[k]! / 2) / G - 0.5 - lo[k]! + 1e-6);
      return [Math.max(0, a), Math.min(dim[k]! - 1, z)] as const;
    });
    for (let x = r[0]![0]; x <= r[0]![1]; x++)
      for (let y = r[1]![0]; y <= r[1]![1]; y++)
        for (let z = r[2]![0]; z <= r[2]![1]; z++) {
          const i = (x * dim[1] + y) * dim[2] + z;
          solid[i] = Math.max(solid[i]!, b.glass ? 2 : 1);
          if (b.portal) cream[i] = 1;
        }
  }
  return { solid, cream, lo, dim };
}

/** Shortest neat route over surfaces from near `from` to near `to`; null when there is none. */
function route(air: Air, from: V3, to: V3): { v: V3; d: number }[] | null {
  const { solid, cream, lo, dim } = air;
  const [, Y, Z] = dim;
  const inside = (x: number, y: number, z: number) =>
    x >= 0 && y >= 0 && z >= 0 && x < dim[0] && y < Y && z < Z;
  const at = (x: number, y: number, z: number) => (x * Y + y) * Z + z;
  const isAir = (x: number, y: number, z: number) => inside(x, y, z) && solid[at(x, y, z)] === 0;
  const isWall = (x: number, y: number, z: number) => inside(x, y, z) && solid[at(x, y, z)] === 1;

  /** The surface square closest to a point (voxel and the direction of its wall). */
  const nearest = (p: V3): { v: V3; d: number } | null => {
    const c = p.map((q, k) => q / G - 0.5 - lo[k]!) as V3;
    let best: { v: V3; d: number } | null = null;
    let far = 6.4; // steps: anything further away is not "at" the point
    const R = 7;
    for (let x = Math.round(c[0]) - R; x <= c[0] + R; x++)
      for (let y = Math.round(c[1]) - R; y <= c[1] + R; y++)
        for (let z = Math.round(c[2]) - R; z <= c[2] + R; z++) {
          if (!isAir(x, y, z)) continue;
          for (let d = 0; d < 6; d++) {
            const [dx, dy, dz] = DIRS[d]!;
            if (!isWall(x + dx, y + dy, z + dz)) continue;
            const dist = Math.hypot(x + dx / 2 - c[0], y + dy / 2 - c[1], z + dz / 2 - c[2]);
            if (dist < far) {
              far = dist;
              best = { v: [x, y, z], d };
            }
          }
        }
    return best;
  };
  const start = nearest(from);
  const goal = nearest(to);
  if (!start || !goal) return null;

  // a state is (voxel, wall direction, heading); heading 6 = not moving yet
  const key = (v: V3, d: number, h: number) => (at(...v) * 6 + d) * 7 + h;
  type Node = { v: V3; d: number; h: number; cost: number; prev: Node | null };
  const done = new Uint8Array(solid.length * 42);
  const buckets: Node[][] = [[{ ...start, h: 6, cost: 0, prev: null }]];
  for (let c = 0; c < buckets.length; c++)
    for (const n of buckets[c] ?? []) {
      const k = key(n.v, n.d, n.h);
      if (done[k]) continue;
      done[k] = 1;
      if (n.d === goal.d && n.v.every((q, i) => q === goal.v[i])) {
        const path: { v: V3; d: number }[] = [];
        for (let q: Node | null = n; q; q = q.prev) path.push({ v: q.v, d: q.d });
        return path.reverse();
      }
      const [x, y, z] = n.v;
      const wall = DIRS[n.d]!;
      for (let h = 0; h < 6; h++) {
        if (h >> 1 === n.d >> 1) continue; // along the surface only
        const [ux, uy, uz] = DIRS[h]!;
        const next: V3 = [x + ux, y + uy, z + uz];
        let to: { v: V3; d: number; h: number } | null = null;
        if (isAir(...next)) {
          const past: V3 = [next[0] + wall[0], next[1] + wall[1], next[2] + wall[2]];
          if (isWall(...past)) to = { v: next, d: n.d, h };
          else if (isAir(...past)) to = { v: past, d: h ^ 1, h: n.d }; // around an outer corner
        } else if (isWall(...next)) to = { v: n.v, d: h, h: n.d ^ 1 }; // up an inner corner
        if (!to) continue;
        const behind = DIRS[to.d]!;
        const onCream = cream[at(to.v[0] + behind[0], to.v[1] + behind[1], to.v[2] + behind[2])];
        const cost =
          c + 1 + (n.h !== 6 && h !== n.h && to.d === n.d ? TURN : 0) + (onCream ? ON_CREAM : 0);
        (buckets[cost] ??= []).push({ ...to, cost, prev: n });
      }
    }
  return null;
}

/** Turns a route into straight runs lying on the surfaces. */
function toRuns(air: Air, path: { v: V3; d: number }[]): { runs: Run[]; length: number } {
  const centre = (q: { v: V3; d: number }) =>
    q.v.map((c, k) => (c + 0.5 + air.lo[k]! + DIRS[q.d]![k]! * 0.5) * G) as V3;
  const runs: Run[] = [];
  let length = 0;
  const add = (a: V3, b: V3, d: number) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    if (len < 1e-6) return;
    const n = DIRS[d]!.map((c) => -c || 0) as V3;
    const last = runs.at(-1);
    const same = last && last.n.every((c, k) => c === n[k]);
    const dir = (p: V3, q: V3) => {
      const l = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
      return q.map((c, k) => (c - p[k]!) / l);
    };
    if (same && dir(last.a, last.b).every((c, k) => Math.abs(c - dir(a, b)[k]!) < 1e-6)) last.b = b;
    else runs.push({ a, b, n, at: length });
    length += len;
  };
  for (let i = 1; i < path.length; i++) {
    const [p, q] = [path[i - 1]!, path[i]!];
    const [a, b] = [centre(p), centre(q)];
    if (p.d === q.d) add(a, b, p.d);
    else {
      // meet at the edge the two surfaces share
      const w = DIRS[p.d]!;
      const u = DIRS[q.d]!;
      const e = a.map((c, k) => (w[k] ? c : u[k] ? b[k]! : c)) as V3;
      add(a, e, p.d);
      add(e, b, q.d);
    }
  }
  return { runs, length };
}

/** Where a cable leaves a switch or reaches a machine; null for things without one. */
function plug(t: Thing): V3 | null {
  const behind = (p: V3, dir: V3): V3 => p.map((c, k) => c + dir[k]! * 0.1) as V3;
  switch (t.kind) {
    case "button":
    case "pedestal":
      return t.p;
    case "catcher":
    case "launcher":
      return behind(t.p, t.dir);
    case "door": // just above the frame, on the side you come from
      return [t.box.p[0], t.box.p[1] + t.box.s[1] / 2 + G, t.box.p[2]];
    case "mover":
      return t.a;
    default:
      return null;
  }
}

/** Every cable of a level (in metres): switch -> each thing that waits for it. */
export function cables(level: Level): Cable[] {
  const things = level.things ?? [];
  const sources = things.filter(
    (t) => t.kind === "button" || t.kind === "pedestal" || t.kind === "catcher",
  );
  if (!sources.length) return [];
  const air = voxels(level);
  const out: Cable[] = [];
  for (const s of sources)
    for (const t of things) {
      if (!("on" in t) || !t.on?.includes(s.id)) continue;
      const [from, to] = [plug(s), plug(t)];
      const path = from && to && route(air, from, to);
      if (path && path.length > 1) out.push({ id: s.id, ...toRuns(air, path) });
    }
  return out;
}
