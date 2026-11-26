import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";
import { metalPlates, whiteTiles, worldUVs } from "./textures";
import type { Hint } from "./hints";

// Levels are data. They are written in grid cells of 64 Hammer units (Portal's wall-panel
// module; Valve wiki "Detailing metal walls") and scaled to metres when loaded. Objects talk
// through named signals, like Source's entity I/O: a button, catcher or trigger turns its `id`
// on, and a door, mover, launcher or level portal acts while every id in its `on` list is on.

export const CELL = 64 * 0.01905; // metres per grid cell

export type V3 = [number, number, number];
/** Axis-aligned box: center, full size, and whether portals stick to it. */
export type Box = { p: V3; s: V3; portal?: boolean; glass?: boolean }; // glass: solid, see-through

export type Thing =
  | { kind: "cube"; p: V3; keep?: boolean } // keep: the one cube you bring all the way (no dropper)
  | { kind: "button"; id: string; p: V3 } // floor button: on while weighted
  | { kind: "pedestal"; id: string; p: V3; time: number } // press E: on for `time` s, ticking
  | { kind: "trigger"; id: string; box: Box } // on for good once you walk in
  | { kind: "launcher"; p: V3; dir: V3; on?: string[] } // fires energy pellets along `dir`
  | { kind: "catcher"; id: string; p: V3; dir: V3 } // `dir`: where its mouth faces; on once fed
  | { kind: "door"; box: Box; on: string[] } // rises while on
  | {
      kind: "mover"; // platform, lift, sliding panel or piston: a -> b while on (or back and forth)
      s: V3;
      a: V3;
      b: V3;
      on?: string[];
      mode?: "shuttle" | "hold"; // shuttle: back and forth while on; hold: at b while on
      speed?: number; // cells per second
      pause?: number; // seconds at each end (shuttle)
      portal?: boolean; // takes portals (a portal on it fizzles when it moves)
      crush?: boolean; // kills you if it closes on you
    }
  | {
      kind: "portal"; // a portal the level opens itself
      color: 0 | 1;
      spots: { p: V3; n: V3 }[]; // a point on a surface and that surface's normal
      every?: number; // seconds per spot: cycles through spots
      seq?: string[]; // or: spot index = how many of these signals are on (moves as you progress)
      on?: string[];
    }
  | { kind: "turret"; p: V3; yaw: number; caged?: boolean } // yaw 0 faces +z
  | { kind: "rocket"; p: V3 } // rocket turret
  | { kind: "target"; id: string; box: Box } // glass a rocket can break: on once hit
  | { kind: "incinerator"; id: string; box: Box } // burns what falls in; on once the kept cube does
  | { kind: "gun"; p: V3; gives: 1 | 2 }; // the portal device on a pedestal: blue only, or both

export type Level = {
  name: string;
  hint: string;
  spawn: V3;
  yaw: number;
  boxes: Box[];
  exit: Box; // reach this volume to finish
  gun?: 0 | 1 | 2; // portal colours you start with (default 2)
  grills?: Box[]; // emancipation grills
  gooY?: number; // fall below this and you die
  things?: Thing[];
  // on-screen key hints: `after` s into the level, or on walking into `box` (see hints.ts)
  tips?: { hint: Hint; after?: number; box?: Box }[];
};

// --- authoring helpers, all in cells ---------------------------------------------------
export const box = (
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  portal = false,
): Box => ({ p: [x, y, z], s: [sx, sy, sz], portal });

/** Wall thickness in cells (16 units). */
export const T = 0.25;

/** A floor or ceiling slab over x0..x1, z0..z1 with its top at `top`. */
export const slab = (
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  top: number,
  portal = false,
  thick = T,
): Box => box((x0 + x1) / 2, top - thick / 2, (z0 + z1) / 2, x1 - x0, thick, z1 - z0, portal);

/** A wall in the plane `axis = at`, its face looking toward `side`, spanning u0..u1, y0..y1. */
export const wall = (
  axis: "x" | "z",
  at: number,
  side: 1 | -1,
  [u0, u1]: [number, number],
  [y0, y1]: [number, number],
  portal = false,
): Box =>
  axis === "x"
    ? box(at - (side * T) / 2, (y0 + y1) / 2, (u0 + u1) / 2, T, y1 - y0, u1 - u0, portal)
    : box((u0 + u1) / 2, (y0 + y1) / 2, at - (side * T) / 2, u1 - u0, y1 - y0, T, portal);

/**
 * A wall with rectangular holes or panels cut into it: `cuts` are [u0, u1, y0, y1, fill] where
 * fill is "hole", "portal" (a white panel) or "metal". The rest of the wall is `rest`.
 */
export function cutWall(
  axis: "x" | "z",
  at: number,
  side: 1 | -1,
  [u0, u1]: [number, number],
  [y0, y1]: [number, number],
  cuts: [number, number, number, number, "hole" | "portal" | "metal"][],
  rest = false,
): Box[] {
  // split along u at every cut edge, then each column along y
  const us = [...new Set([u0, u1, ...cuts.flatMap((c) => [c[0], c[1]])])].sort((a, b) => a - b);
  const out: Box[] = [];
  for (let i = 0; i < us.length - 1; i++) {
    const [a, b] = [us[i]!, us[i + 1]!];
    const here = cuts.filter((c) => c[0] <= a && c[1] >= b).sort((p, q) => p[2] - q[2]);
    let y = y0;
    for (const c of here) {
      if (c[2] > y) out.push(wall(axis, at, side, [a, b], [y, c[2]], rest));
      if (c[4] !== "hole") out.push(wall(axis, at, side, [a, b], [c[2], c[3]], c[4] === "portal"));
      y = c[3];
    }
    if (y1 > y) out.push(wall(axis, at, side, [a, b], [y, y1], rest));
  }
  return out;
}

/**
 * A closed room x0..x1, y0..y1, z0..z1 (inner faces). `portal` makes every surface take portals;
 * `open` leaves out sides ("n" = -z, "s" = +z, "w" = -x, "e" = +x, "floor", "ceil") to fill in
 * with cutWall yourself.
 */
export function room(
  [x0, x1]: [number, number],
  [y0, y1]: [number, number],
  [z0, z1]: [number, number],
  portal: { walls?: boolean; floor?: boolean; ceil?: boolean } = {},
  open: ("n" | "s" | "w" | "e" | "floor" | "ceil")[] = [],
): Box[] {
  const X: [number, number] = [x0 - T, x1 + T];
  const out: Box[] = [];
  if (!open.includes("floor")) out.push(slab(x0 - T, x1 + T, z0 - T, z1 + T, y0, portal.floor));
  if (!open.includes("ceil")) out.push(slab(x0 - T, x1 + T, z0 - T, z1 + T, y1 + T, portal.ceil));
  if (!open.includes("n")) out.push(wall("z", z0, 1, X, [y0, y1], portal.walls));
  if (!open.includes("s")) out.push(wall("z", z1, -1, X, [y0, y1], portal.walls));
  if (!open.includes("w")) out.push(wall("x", x0, 1, [z0, z1], [y0, y1], portal.walls));
  if (!open.includes("e")) out.push(wall("x", x1, -1, [z0, z1], [y0, y1], portal.walls));
  return out;
}

/**
 * The way out: a chamber door opening in the wall `axis = at` (you leave toward `side`), a grill
 * just past it and a short corridor with the elevator at its end. The door is 1 x 2 cells (Valve's
 * test chamber door opening is 56 x 104 units). Cut a hole u-1..u+1 (2 wide), y..y+2 yourself.
 */
export function exitWay(
  axis: "x" | "z",
  at: number,
  side: 1 | -1,
  u: number,
  y: number,
  on?: string[],
): { boxes: Box[]; grill: Box; exit: Box; door?: Thing } {
  const len = 5;
  const p = (along: number, across: number, up: number): V3 =>
    axis === "x" ? [at + side * along, up, u + across] : [u + across, up, at + side * along];
  const s = (along: number, across: number, up: number): V3 =>
    axis === "x" ? [along, up, across] : [across, up, along];
  const b = (pp: V3, ss: V3): Box => ({ p: pp, s: ss });
  return {
    boxes: [
      b(p(len / 2, 0, y - T / 2), s(len, 2 + 2 * T, T)),
      b(p(len / 2, 0, y + 2.5 + T / 2), s(len, 2 + 2 * T, T)),
      b(p(len / 2, 1 + T / 2, y + 1.25), s(len, T, 2.5)),
      b(p(len / 2, -1 - T / 2, y + 1.25), s(len, T, 2.5)),
      b(p(len + T / 2, 0, y + 1.25), s(T, 2 + 2 * T, 2.5)),
    ],
    grill: b(p(1.2, 0, y + 1.25), s(0.05, 2, 2.5)),
    exit: b(p(len - 1, 0, y + 1.25), s(1.6, 1.6, 2.5)),
    ...(on && { door: { kind: "door", box: b(p(T / 2, 0, y + 1), s(T, 2, 2)), on } as Thing }),
  };
}

// --- loading ---------------------------------------------------------------------------
const DIRS = new Set(["dir", "n"]);
/** Every length in the level (not directions, times or ids) from cells to metres. */
export function toMetres<T>(x: T, key = ""): T {
  if (typeof x === "number") return (DIRS.has(key) || !LENGTHS.has(key) ? x : x * CELL) as T;
  if (Array.isArray(x)) return x.map((v) => toMetres(v, key)) as T;
  if (x && typeof x === "object")
    return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, toMetres(v, k)])) as T;
  return x;
}
const LENGTHS = new Set(["p", "s", "a", "b", "spawn", "gooY", "speed"]);

export const vec3 = (v: V3) => new THREE.Vector3(...v);

export type Host = { center: THREE.Vector3; half: THREE.Vector3; portal: boolean };

const edges = new THREE.LineBasicMaterial({ color: 0x24272c });
const glassMat = new THREE.MeshStandardMaterial({
  color: 0xbfe6ff,
  transparent: true,
  opacity: 0.18,
  roughness: 0.05,
  depthWrite: false,
});

export function boxMesh(b: Box, material: THREE.Material, tiled = false): THREE.Mesh {
  const geo = new THREE.BoxGeometry(...b.s);
  if (tiled) worldUVs(geo, new THREE.Vector3(...b.p));
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(...b.p);
  mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), edges));
  return mesh;
}

/** Builds meshes and fixed colliders; returns collider handle -> box, for the portal gun. */
export function buildLevel(
  level: Level,
  scene: THREE.Scene,
  world: RAPIER.World,
): Map<number, Host> {
  const hosts = new Map<number, Host>();
  for (const b of level.boxes) {
    scene.add(
      b.glass ? boxMesh(b, glassMat) : boxMesh(b, b.portal ? whiteTiles : metalPlates, true),
    );
    const half = new THREE.Vector3(...b.s).multiplyScalar(0.5);
    const c = world.createCollider(
      RAPIER.ColliderDesc.cuboid(half.x, half.y, half.z).setTranslation(...b.p),
    );
    hosts.set(c.handle, { center: new THREE.Vector3(...b.p), half, portal: !!b.portal });
  }
  return hosts;
}

/** Is `p` inside box `b`? */
export const inside = (b: Box, p: THREE.Vector3) =>
  Math.abs(p.x - b.p[0]) <= b.s[0] / 2 &&
  Math.abs(p.y - b.p[1]) <= b.s[1] / 2 &&
  Math.abs(p.z - b.p[2]) <= b.s[2] / 2;
