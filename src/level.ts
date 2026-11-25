import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";
import { MARGIN, PORTAL_H, PORTAL_W } from "./portal";
import { metalPlates, whiteTiles, worldUVs } from "./textures";

/** Axis-aligned box: center, full size, and whether portals stick to it. */
export type Box = { p: [number, number, number]; s: [number, number, number]; portal?: boolean };

const box = (
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  portal = false,
): Box => ({ p: [x, y, z], s: [sx, sy, sz], portal });

/** A panel exactly one portal big: a portal shot anywhere on it lands dead centre. */
const FIT_W = PORTAL_W + 2 * MARGIN + 0.02;
const FIT_H = PORTAL_H + 2 * MARGIN + 0.02;

/**
 * A wall in the plane `axis = at` (0.5 m thick, behind that plane), spanning u0..u1 along the
 * other horizontal axis and y0..y1, with a light panel set into it (pu0..pu1, pv0..pv1).
 * `side` is the direction the face looks (+1 or -1).
 */
function panelWall(
  axis: "x" | "z",
  at: number,
  side: 1 | -1,
  [u0, u1]: [number, number],
  [y0, y1]: [number, number],
  [pu0, pu1]: [number, number],
  [pv0, pv1]: [number, number],
  fill: boolean | null = true, // the panel takes portals, is plain metal, or (null) is a hole
): Box[] {
  const c = at - side * 0.25;
  const make = (a: number, b: number, v: number, w: number, portal = false): Box => {
    const [uc, us, vc, vs] = [(a + b) / 2, b - a, (v + w) / 2, w - v];
    return axis === "x" ? box(c, vc, uc, 0.5, vs, us, portal) : box(uc, vc, c, us, vs, 0.5, portal);
  };
  return [
    make(u0, pu0, y0, y1),
    make(pu1, u1, y0, y1),
    ...(pv0 > y0 ? [make(pu0, pu1, y0, pv0)] : []),
    ...(y1 > pv1 ? [make(pu0, pu1, pv1, y1)] : []),
    ...(fill === null ? [] : [make(pu0, pu1, pv0, pv1, fill)]),
  ];
}

/** A plain wall in the plane `axis = at`, facing `side`, spanning u0..u1 and y0..y1. */
const span = (
  axis: "x" | "z",
  at: number,
  side: 1 | -1,
  [u0, u1]: [number, number],
  [y0, y1]: [number, number],
  portal = false,
): Box =>
  axis === "x"
    ? box(at - side * 0.25, (y0 + y1) / 2, (u0 + u1) / 2, 0.5, y1 - y0, u1 - u0, portal)
    : box((u0 + u1) / 2, (y0 + y1) / 2, at - side * 0.25, u1 - u0, y1 - y0, 0.5, portal);

/** A floor (or ceiling) slab over x0..x1, z0..z1 with its top at `top`. */
const slab = (
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  top: number,
  thick = 0.5,
  portal = false,
): Box => box((x0 + x1) / 2, top - thick / 2, (z0 + z1) / 2, x1 - x0, thick, z1 - z0, portal);

/**
 * The way out east through a wall at x = `x` (leave a 2 x 3 m hole at z - 1..z + 1): a door
 * (optional), a grill and a 5 m corridor with the elevator at its end.
 */
function exitEast(
  x: number,
  z: number,
  door = true,
): Pick<Level, "door" | "grills" | "exit"> & {
  corridor: Box[];
} {
  return {
    ...(door && { door: box(x + 0.25, 1.5, z, 0.5, 3, 2) }),
    grills: [box(x + 1.5, 1.5, z, 0.1, 3, 2)],
    exit: box(x + 5, 1.5, z, 2, 3, 2),
    corridor: [
      box(x + 3, -0.25, z, 5, 0.5, 3),
      box(x + 3, 3.25, z, 5, 0.5, 3),
      box(x + 3, 1.5, z + 1.25, 5, 3, 0.5),
      box(x + 3, 1.5, z - 1.25, 5, 3, 0.5),
      box(x + 5.75, 1.5, z, 0.5, 3, 3),
    ],
  };
}

export type Level = {
  name: string;
  hint: string;
  spawn: THREE.Vector3;
  yaw: number;
  boxes: Box[];
  exit: Box; // reach this volume to finish
  cubes?: THREE.Vector3[]; // weighted cubes: where each drops in (again, from a dropper, if lost)
  buttons?: THREE.Vector3[]; // floor buttons: the door is open while all are pressed
  door?: Box; // rises out of the way while open
  turrets?: { p: THREE.Vector3; yaw: number }[]; // sentries, standing; yaw 0 faces +z
  /** Moving platforms (metal: no portals) going a <-> b; "caught" ones wait for the pellet. */
  platforms?: { s: [number, number, number]; a: THREE.Vector3; b: THREE.Vector3; on?: "caught" }[];
  grills?: Box[]; // emancipation grills
  gooY?: number; // fall below this and you die
  launcher?: { p: THREE.Vector3; dir: THREE.Vector3 }; // energy pellet launcher
  catcher?: Box; // catch a pellet here and the door opens for good
};

// --- 1 "Ledge": the cube sits on a 4 m ledge you cannot jump to. Portal up, bring it down to
// the button, the door opens, walk out through the grill. Light panels take portals.
const ledge: Level = (() => {
  const floor: Box[] = [];
  for (const x of [-6, -2, 2, 6])
    for (const z of [-6, -2, 2, 6])
      floor.push(box(x, -0.25, z, 4, 0.5, 4, !(x === 6 && z === -6) && (x + z) % 8 !== 0));
  return {
    name: "Ledge",
    hint: "Get the cube onto the button",
    spawn: new THREE.Vector3(0, 1, 5),
    yaw: 0,
    cubes: [new THREE.Vector3(7.2, 4.4, -5)], // front corner of the ledge, clear of where you land
    buttons: [new THREE.Vector3(-4, 0, -2)],
    door: box(-8.25, 1.5, 0, 0.5, 3, 2),
    grills: [box(-10, 1.5, 0, 0.1, 3, 2)],
    exit: box(-13.5, 1.5, 0, 2, 3, 2),
    boxes: [
      ...floor,
      box(0, 8.25, 0, 17, 0.5, 17), // ceiling
      // north wall (z = -8)
      box(-6, 4, -8.25, 4, 8, 0.5, true),
      box(-2, 4, -8.25, 4, 8, 0.5, true),
      box(2, 4, -8.25, 4, 8, 0.5),
      box(6, 2, -8.25, 4, 4, 0.5),
      box(6, 6, -8.25, 4, 4, 0.5, true), // above the ledge
      // south wall (z = 8)
      box(-6, 4, 8.25, 4, 8, 0.5, true),
      box(-2, 4, 8.25, 4, 8, 0.5, true),
      box(2, 4, 8.25, 4, 8, 0.5, true),
      box(6, 4, 8.25, 4, 8, 0.5),
      // east wall (x = 8)
      box(8.25, 4, -6.25, 0.5, 8, 4.5),
      box(8.25, 4, -2, 0.5, 8, 4, true),
      box(8.25, 4, 2, 0.5, 8, 4),
      box(8.25, 4, 6.25, 0.5, 8, 4.5, true),
      // west wall (x = -8) with the door opening at z = -1..1, y = 0..3
      box(-8.25, 4, -4.75, 0.5, 8, 7.5, true),
      box(-8.25, 4, 4.75, 0.5, 8, 7.5, true),
      box(-8.25, 5.5, 0, 0.5, 5, 2),
      box(6, 2, -6, 4, 4, 4), // the ledge
      // exit corridor
      box(-11.5, -0.25, 0, 6, 0.5, 3),
      box(-11.5, 3.25, 0, 6, 0.5, 3),
      box(-11.5, 1.5, 1.25, 6, 3, 0.5),
      box(-11.5, 1.5, -1.25, 6, 3, 0.5),
      box(-14.75, 1.5, 0, 0.5, 3, 3),
    ],
  };
})();

// --- 2 "Fling": you start on an 8 m balcony; the exit is across a goo pit. Drop into a floor
// portal, fly out of a high wall portal: speed in, speed out.
const fling: Level = {
  name: "Fling",
  hint: "Speedy thing goes in, speedy thing comes out",
  spawn: new THREE.Vector3(-2, 9, 4),
  yaw: 0,
  gooY: -2,
  exit: box(11, 1.5, 0, 2, 3, 3),
  boxes: [
    box(-2, -2, -2, 8, 4, 8, true), // light floor below the balcony (x -6..2, z -6..2)
    box(-2, 2, 4, 8, 12, 4), // balcony, top at 8 (z 2..6)
    box(5, -4.25, 0, 6, 0.5, 12), // pit floor, under the goo (x 2..8)
    box(10, -2, 0, 4, 4, 12), // exit platform (x 8..12)
    // west wall (x = -6): light band 3..9 m up over the floor
    box(-6.25, 1.5, -2, 0.5, 3, 8),
    box(-6.25, 6, -2, 0.5, 6, 8, true),
    box(-6.25, 11.5, -2, 0.5, 5, 8),
    box(-6.25, 7, 4, 0.5, 14, 4),
    box(3, 5, -6.25, 18.5, 18, 0.5), // north
    box(3, 5, 6.25, 18.5, 18, 0.5), // south
    box(12.25, 5, 0, 0.5, 18, 12), // east
    box(3, 14.25, 0, 18.5, 0.5, 12.5), // ceiling
  ],
};

// --- 3 "Pellet": a launcher fires an energy pellet across the room. Bend its path with two
// portals into the catcher to open the door; don't let it touch you.
const pellet: Level = {
  name: "Pellet",
  hint: "Guide the pellet into the catcher",
  spawn: new THREE.Vector3(2, 1, 2),
  yaw: Math.PI / 2, // facing west
  launcher: { p: new THREE.Vector3(-4, FIT_H / 2, -7.6), dir: new THREE.Vector3(0, 0, 1) },
  catcher: box(7.6, 5, 4, 0.8, 1, 1),
  door: box(8.25, 1.5, -4, 0.5, 3, 2),
  grills: [box(9.5, 1.5, -4, 0.1, 3, 2)],
  exit: box(13, 1.5, -4, 2, 3, 2),
  boxes: [
    box(0, -0.25, 0, 16, 0.5, 16),
    box(0, 8.25, 0, 17, 0.5, 17),
    box(0, 4, -8.25, 17, 8, 0.5), // north: the launcher's wall
    // south: a one-portal panel right where the pellet hits
    ...panelWall("z", 8, -1, [-8.5, 8.5], [0, 8], [-4 - FIT_W / 2, -4 + FIT_W / 2], [0, FIT_H]),
    // west: a one-portal panel level with the catcher
    ...panelWall(
      "x",
      -8,
      1,
      [-8, 8],
      [0, 8],
      [4 - FIT_W / 2, 4 + FIT_W / 2],
      [5 - FIT_H / 2, 5 + FIT_H / 2],
    ),
    // east, with the door opening at z = -5..-3
    box(8.25, 4, -6.75, 0.5, 8, 3.5),
    box(8.25, 4, 2.5, 0.5, 8, 11),
    box(8.25, 5.5, -4, 0.5, 5, 2),
    // exit corridor
    box(11, -0.25, -4, 5, 0.5, 3),
    box(11, 3.25, -4, 5, 0.5, 3),
    box(11, 1.5, -2.75, 5, 3, 0.5),
    box(11, 1.5, -5.25, 5, 3, 0.5),
    box(13.75, 1.5, -4, 0.5, 3, 3),
  ],
};

// --- 4 "Carry": the button is across a goo channel you can't jump. Hold the cube and walk it
// through a portal on your side into one on the far side. A cube lost in the goo drops in again.
const carryOut = exitEast(8, 2);
const carry: Level = {
  name: "Carry",
  hint: "Hold the cube as you walk through a portal",
  spawn: new THREE.Vector3(-5, 1, 4),
  yaw: 0,
  gooY: -2,
  cubes: [new THREE.Vector3(-6, 0.4, 2)],
  buttons: [new THREE.Vector3(6, 0, 0)],
  door: carryOut.door,
  grills: carryOut.grills,
  exit: carryOut.exit,
  boxes: [
    slab(-8, -2, -6, 6, 0, 4.5), // your side
    slab(4, 8, -6, 6, 0, 4.5), // the button's side
    slab(-2, 4, -6, 6, -4), // channel floor, under the goo
    slab(-8.5, 8.5, -6.5, 6.5, 6.5), // ceiling
    span("z", -6, 1, [-8.5, -2], [0, 6], true),
    span("z", -6, 1, [-2, 4], [-4.5, 6]),
    span("z", -6, 1, [4, 8.5], [0, 6], true),
    span("z", 6, -1, [-8.5, 8.5], [-4.5, 6]),
    span("x", -8, 1, [-6, 6], [-4.5, 6]),
    ...panelWall("x", 8, -1, [-6, 6], [0, 6], [1, 3], [0, 3], null),
    ...carryOut.corridor,
  ],
};

// --- 5 "Twin": two buttons, two cubes. One cube sits on a 4 m shelf, the other in a 3 m pit.
const twinOut = exitEast(8, 4);
const twin: Level = {
  name: "Twin",
  hint: "Two buttons, two cubes",
  spawn: new THREE.Vector3(-2, 1, 6),
  yaw: 0,
  cubes: [new THREE.Vector3(-4.7, 4.4, -6.5), new THREE.Vector3(4, -2.6, -3)],
  buttons: [new THREE.Vector3(-2, 0, 2), new THREE.Vector3(3, 0, 4)],
  door: twinOut.door,
  grills: twinOut.grills,
  exit: twinOut.exit,
  boxes: [
    // floor around the pit (x 2..6, z -6..-2); its north face takes portals
    slab(-8, 2, -8, 8, 0, 3.5),
    slab(6, 8, -8, 8, 0, 3.5),
    slab(2, 6, -8, -6, 0, 3.5, true),
    slab(2, 6, -2, 8, 0, 3.5),
    slab(2, 6, -6, -2, -3), // pit floor
    slab(-8, -4, -8, -4, 4, 4), // the shelf
    slab(-8.5, 8.5, -8.5, 8.5, 8.5), // ceiling
    span("z", -8, 1, [-8.5, -4], [4, 8], true), // over the shelf
    span("z", -8, 1, [-8.5, -4], [0, 4]),
    span("z", -8, 1, [-4, 8.5], [-3.5, 8]),
    span("z", 8, -1, [-8.5, 0], [0, 8], true),
    span("z", 8, -1, [0, 8.5], [-3.5, 8]),
    span("x", -8, 1, [-8, 8], [0, 8]),
    ...panelWall("x", 8, -1, [-8, 8], [-3.5, 8], [3, 5], [0, 3], null),
    ...twinOut.corridor,
  ],
};

// --- 6 "Duck": an energy pellet bounces across the corridor at head height, then a duct only
// 1 m high. Crouch (Ctrl or C) under the one and through the other.
const duckOut = exitEast(10, 0, false);
const duck: Level = {
  name: "Duck",
  hint: "Crouch: Ctrl or C",
  spawn: new THREE.Vector3(-6, 1, 0),
  yaw: -Math.PI / 2, // facing east
  launcher: { p: new THREE.Vector3(2, 1.3, -1.35), dir: new THREE.Vector3(0, 0, 1) },
  grills: duckOut.grills,
  exit: duckOut.exit,
  boxes: [
    slab(-8.5, 10.5, -3.5, 3.5, 0),
    // start room x -8..-2
    slab(-8.5, -2, -3.5, 3.5, 4.5),
    span("x", -8, 1, [-3.5, 3.5], [0, 4]),
    span("z", -3, 1, [-8.5, -2], [0, 4]),
    span("z", 3, -1, [-8.5, -2], [0, 4]),
    ...panelWall("x", -2, -1, [-3.5, 3.5], [0, 4], [-1.5, 1.5], [0, 3], null),
    // corridor x -2..6 with the pellet crossing at x = 2
    slab(-2, 6, -2, 2, 3.5),
    span("z", -1.5, 1, [-2, 6], [0, 3]),
    span("z", 1.5, -1, [-2, 6], [0, 3]),
    // duct x 6..10, 1 m high
    ...panelWall("x", 6, -1, [-2, 2], [0, 3], [-0.75, 0.75], [0, 1], null),
    slab(6.5, 10, -1.25, 1.25, 1.5),
    span("z", -0.75, 1, [6.5, 10], [0, 1]),
    span("z", 0.75, -1, [6.5, 10], [0, 1]),
    ...panelWall("x", 10, -1, [-1.5, 1.5], [0, 3], [-0.75, 0.75], [0, 1], null),
    ...duckOut.corridor,
  ],
};

// --- 7 "Ride": a platform shuttles over the goo once the pellet reaches its catcher.
const rideOut = exitEast(8, -4, false);
const ride: Level = {
  name: "Ride",
  hint: "Power the platform, then ride it",
  spawn: new THREE.Vector3(-7, 1, 0),
  yaw: -Math.PI / 2,
  gooY: -2,
  launcher: { p: new THREE.Vector3(-5, FIT_H / 2, -7.6), dir: new THREE.Vector3(0, 0, 1) },
  catcher: box(7.6, 5, 4, 0.8, 1, 1),
  platforms: [
    {
      s: [3, 0.5, 3],
      a: new THREE.Vector3(-1.5, -0.25, -4),
      b: new THREE.Vector3(3.5, -0.25, -4),
      on: "caught",
    },
  ],
  grills: rideOut.grills,
  exit: rideOut.exit,
  boxes: [
    slab(-8, -3, -8, 8, 0, 4.5),
    slab(5, 8, -8, 8, 0, 4.5),
    slab(-3, 5, -8, 8, -4),
    slab(-8.5, 8.5, -8.5, 8.5, 8.5),
    span("z", -8, 1, [-8.5, 8.5], [-4.5, 8]), // the launcher's wall
    ...panelWall("z", 8, -1, [-8.5, 8.5], [-4.5, 8], [-5 - FIT_W / 2, -5 + FIT_W / 2], [0, FIT_H]),
    ...panelWall(
      "x",
      -8,
      1,
      [-8, 8],
      [-4.5, 8],
      [4 - FIT_W / 2, 4 + FIT_W / 2],
      [5 - FIT_H / 2, 5 + FIT_H / 2],
    ),
    ...panelWall("x", 8, -1, [-8, 8], [-4.5, 8], [-5, -3], [0, 3], null),
    ...rideOut.corridor,
  ],
};

// --- 8 "Sentry": a turret guards the way out. From behind the low wall, drop a cube into a
// floor portal so it falls out of the ceiling onto the turret.
const sentryOut = exitEast(8, 0, false);
const sentry: Level = {
  name: "Sentry",
  hint: "Knock the turret over",
  spawn: new THREE.Vector3(-6.5, 1, -4),
  yaw: 0,
  cubes: [new THREE.Vector3(-6, 0.4, 4.5)],
  turrets: [{ p: new THREE.Vector3(5, 0.6, 0), yaw: -Math.PI / 2 }],
  grills: sentryOut.grills,
  exit: sentryOut.exit,
  boxes: [
    slab(-8.5, -3.5, -6.5, -2, 0),
    slab(-8.5, -3.5, -2, 2, 0, 0.5, true), // floor portal spot
    slab(-8.5, -3.5, 2, 6.5, 0),
    slab(-3.5, 8.5, -6.5, 6.5, 0),
    slab(-8.5, 3, -6.5, 6.5, 7.5),
    slab(3, 7, -6.5, -2, 7.5),
    slab(3, 7, -2, 2, 7.5, 0.5, true), // ceiling over the turret
    slab(3, 7, 2, 6.5, 7.5),
    slab(7, 8.5, -6.5, 6.5, 7.5),
    span("z", -6, 1, [-8.5, 8.5], [0, 7]),
    span("z", 6, -1, [-8.5, 8.5], [0, 7]),
    span("x", -8, 1, [-6, 6], [0, 7]),
    box(-3.25, 1.1, -1.25, 0.5, 2.2, 9.5), // the low wall, open at its north end (z 3.5..6)
    ...panelWall("x", 8, -1, [-6, 6], [0, 7], [-1, 1], [0, 3], null),
    ...sentryOut.corridor,
  ],
};

// --- 9 "Loop": a floor portal under a ceiling portal is an endless fall; while you fall, move the
// ceiling one onto the high west wall and fly over the goo.
const loopOut = exitEast(16, 0, false);
const loop: Level = {
  name: "Loop",
  hint: "Fall forever, then leave sideways",
  spawn: new THREE.Vector3(-7, 1, 2.5),
  yaw: -Math.PI / 2,
  gooY: -2,
  grills: loopOut.grills,
  exit: loopOut.exit,
  boxes: [
    slab(-8, -2, -4, 4, 0, 4.5, true), // floor portal side
    slab(-2, 8, -4, 4, -4), // under the goo
    slab(8, 16, -4, 4, 0, 4.5), // landing
    slab(-8.5, -2, -4.5, 4.5, 12.5, 0.5, true), // ceiling portal side
    slab(-2, 16.5, -4.5, 4.5, 12.5),
    span("x", -8, 1, [-4, 4], [-4.5, 6]),
    span("x", -8, 1, [-4, 4], [6, 12], true), // launch wall
    span("z", -4, 1, [-8.5, 16.5], [-4.5, 12]),
    span("z", 4, -1, [-8.5, 16.5], [-4.5, 12]),
    ...panelWall("x", 16, -1, [-4, 4], [0, 12], [-1, 1], [0, 3], null),
    ...loopOut.corridor,
  ],
};

// --- 10 "Finale": send the pellet across the room and back into its catcher to start the
// platform, ride over the goo with the cube, put it on the button, leave.
const finaleOut = exitEast(10, 2);
const finale: Level = {
  name: "Finale",
  hint: "Everything you've learned",
  spawn: new THREE.Vector3(-6, 1, 0),
  yaw: -Math.PI / 2,
  gooY: -2,
  cubes: [new THREE.Vector3(-6, 0.4, -6)],
  buttons: [new THREE.Vector3(7.5, 0, -1)],
  launcher: { p: new THREE.Vector3(-7.6, FIT_H / 2, 6), dir: new THREE.Vector3(1, 0, 0) },
  catcher: box(-7.6, 5, -4, 0.8, 1, 1),
  platforms: [
    {
      s: [3, 0.5, 3],
      a: new THREE.Vector3(-1.5, -0.25, -4),
      b: new THREE.Vector3(3.5, -0.25, -4),
      on: "caught",
    },
  ],
  door: finaleOut.door,
  grills: finaleOut.grills,
  exit: finaleOut.exit,
  boxes: [
    slab(-8, -3, -8, 8, 0, 4.5),
    slab(5, 10, -8, 8, 0, 4.5),
    slab(-3, 5, -8, 8, -4),
    slab(-8.5, 10.5, -8.5, 8.5, 8.5),
    span("z", -8, 1, [-8.5, 10.5], [-4.5, 8]),
    span("z", 8, -1, [-8.5, 10.5], [-4.5, 8]),
    span("x", -8, 1, [-8, 8], [-4.5, 8]),
    // east wall, north to south: a high one-portal panel, the door, a low one-portal panel
    ...panelWall(
      "x",
      10,
      -1,
      [-8, 0],
      [-4.5, 8],
      [-4 - FIT_W / 2, -4 + FIT_W / 2],
      [5 - FIT_H / 2, 5 + FIT_H / 2],
    ),
    ...panelWall("x", 10, -1, [0, 4], [-4.5, 8], [1, 3], [0, 3], null),
    ...panelWall("x", 10, -1, [4, 8], [-4.5, 8], [6 - FIT_W / 2, 6 + FIT_W / 2], [0, FIT_H]),
    ...finaleOut.corridor,
  ],
};

export const LEVELS: Level[] = [
  ledge,
  fling,
  pellet,
  carry,
  twin,
  duck,
  ride,
  sentry,
  loop,
  finale,
];

export type Host = { center: THREE.Vector3; half: THREE.Vector3; portal: boolean };

const edges = new THREE.LineBasicMaterial({ color: 0x24272c });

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
    scene.add(boxMesh(b, b.portal ? whiteTiles : metalPlates, true));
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
