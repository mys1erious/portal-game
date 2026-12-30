import {
  box,
  cutWall,
  exitWay,
  room,
  slab,
  wall,
  type Box,
  type Level,
  type Thing,
  type V3,
} from "../level";

// The escape, paralleling Portal's escape after chamber 19 (Portal Wiki "Portal Escape" parts
// 1-4). Not test chambers: back-of-house maintenance areas, all metal, with a few white panels
// where portals go. Both portal colours from the start.

/** A floor or ceiling slab over x0..x1, z0..z1 with a white panel at px0..px1, pz0..pz1. */
const panelSlab = (
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  top: number,
  [a, b, c, d]: [number, number, number, number],
): Box[] => [
  slab(x0, a, z0, z1, top),
  slab(b, x1, z0, z1, top),
  slab(a, b, z0, c, top),
  slab(a, b, d, z1, top),
  slab(a, b, c, d, top, true),
];

/** A piston 2 wide, 2.5 tall and 1 thick that slams across a corridor and kills what it hits. */
const piston = (a: V3, b: V3, speed: number, pause: number): Thing => ({
  kind: "mover",
  s: [2, 2.5, 1],
  a,
  b,
  speed,
  pause,
  mode: "shuttle",
  crush: true,
});

// --- "Breakout" (escape parts 1-2): a platform carries you into a fire. On the way, open a portal
// beside the door above the flames and one on the wall you pass, and step through. Then a catwalk
// high over goo, a fling off it (drop from the
// catwalk into a floor portal on a low island, out of a high wall portal and over the goo), a
// corridor of crushing pistons you get past by timing, and a piston column you ride up to the
// way out. The door is a checkpoint. About 21 steps, 20 x 60 cells.
const breakout: Level = (() => {
  const out = exitWay("z", -32, -1, 10, 9);
  return {
    name: "Breakout",
    hint: "Get off the ride, fling over the goo, time the pistons",
    spawn: [1, 5, 24.5],
    yaw: 0,
    gun: 2,
    gooY: 0.5,
    boxes: [
      // the ride: the dock, a pale wall you pass, the fire, and the door above it
      ...room([-1.5, 3.5], [0, 11.5], [3.5, 26], {}, ["n", "w"]),
      ...cutWall("x", -1.5, 1, [3.5, 26], [0, 11.5], [[11.5, 17.5, 4, 6, "portal"]]),
      ...cutWall(
        "z",
        3.5,
        1,
        [-1.75, 3.75],
        [0, 11.5],
        [
          [-1, 1, 8, 10.5, "hole"],
          [1.5, 3.25, 8, 10, "portal"],
        ],
      ),
      slab(-1.5, 3.5, 22, 26, 4, false, 4), // dock
      slab(-1.5, 3.5, 6, 10, 1, false, 1), // under the fire
      slab(-1.5, 3.5, 3.5, 6, 8, false, 8), // in front of the door
      // the hall
      ...room([-4, 16], [0, 14], [-32, 3], {}, ["n", "w", "s"]),
      ...cutWall("z", 3, -1, [-4.25, 16.25], [0, 14], [[-1, 1, 8, 10.5, "hole"]]),
      ...cutWall("x", -4, 1, [-32, 3], [0, 14], [[-9, -7, 8.5, 11, "portal"]]), // fling exit
      ...cutWall("z", -32, 1, [-4.25, 16.25], [0, 14], [[9, 11, 9, 11.5, "hole"]]),
      box(0, 4, 1.5, 3, 8, 3), // where you come in
      slab(-0.625, 0.625, -10, 0, 8), // the catwalk
      ...panelSlab(0.75, 3.75, -8, -5, 2, [1.25, 3.25, -7.5, -5.5]), // the low island
      box(11, 2, -6.5, 10, 4, 7), // where the fling lands
      // the piston corridor: two from the west wall, one from the ceiling
      slab(8.75, 11.25, -24, -10, 4, false, 4),
      ...cutWall(
        "x",
        9,
        1,
        [-24, -10],
        [4, 6.5],
        [
          [-13.5, -12.5, 4, 6.5, "hole"],
          [-17.5, -16.5, 4, 6.5, "hole"],
        ],
      ),
      wall("x", 11, -1, [-24, -10], [4, 6.5]),
      slab(8.75, 11.25, -20.5, -10, 6.75),
      slab(8.75, 11.25, -24, -21.5, 6.75),
      box(10, 4.5, -29, 4, 9, 6), // the top of the piston column's shaft
      ...out.boxes,
    ],
    grills: [out.grill],
    exit: out.exit,
    things: [
      piston([8, 5.25, -13], [10, 5.25, -13], 2.5, 1.5),
      piston([8, 5.25, -17], [10, 5.25, -17], 2, 1),
      piston([10, 7.75, -21], [10, 5.25, -21], 3, 1.5),
      {
        kind: "mover", // the piston column you ride up
        s: [2, 4, 2],
        a: [10, 2, -25],
        b: [10, 7, -25],
        mode: "shuttle",
        speed: 1.5,
        pause: 2.5,
      },
      // the ride
      {
        kind: "mover",
        s: [2, 0.25, 2],
        a: [-0.45, 3.875, 21],
        b: [-0.45, 3.875, 9],
        on: ["ride"],
        speed: 1,
        pause: 3,
        reset: true,
      },
      { kind: "trigger", id: "ride", box: box(-0.45, 4.6, 21, 1.6, 1, 1.6) },
      { kind: "incinerator", id: "fire", box: box(1, 3.3, 8, 5, 4.6, 4) },
      { kind: "trigger", id: "out", box: box(0, 9, 2.5, 2, 2, 2), spawn: [0, 9, 2] },
    ],
  };
})();

// --- "Overrun" (escape parts 3-4): turrets, then a rocket turret. A turret guards the first
// room: from behind the crates, drop a cube on it through a ceiling portal. A caged one covers
// the hall: crouch along the low wall. Then the rocket turret: stand in front of a portal, step
// aside as it fires, and the rocket comes out high across the room into the control-room glass,
// which opens the last door. About 16 steps, 12 x 50 cells.
const overrun: Level = (() => {
  const out = exitWay("z", -44, -1, -3, 0, ["glass"]);
  return {
    name: "Overrun",
    hint: "Get past the turrets, then use the rocket",
    spawn: [-2, 1, 3],
    yaw: 0,
    gun: 2,
    boxes: [
      ...room([-4, 0], [0, 3], [0.25, 4], {}, ["n"]), // where you come in
      // room 1: crates to hide behind, the turret at the back
      ...room([-6, 6], [0, 5], [-12, 0], {}, ["s", "n", "floor", "ceil"]),
      ...panelSlab(-6.25, 6.25, -12.25, 0.25, 0, [-5, -3, -2.5, -0.5]),
      ...panelSlab(-6.25, 6.25, -12.25, 0.25, 5.25, [1, 3, -11, -9]),
      ...cutWall("z", 0, -1, [-6.25, 6.25], [0, 5], [[-3, -1, 0, 2.5, "hole"]]),
      box(-3, 0.75, -3.25, 6, 1.5, 0.5), // the crates
      ...cutWall("z", -12, 1, [-6.25, 6.25], [0, 5], [[-3, -1.75, 0, 2.5, "hole"]]),
      // room 2: the hall, a low wall along it
      ...room([-3, 3], [0, 4], [-29.75, -12.25], {}, ["n", "s"]),
      box(-1.375, 0.275, -21.125, 0.75, 0.55, 17.25),
      // room 3: the rocket turret
      ...cutWall(
        "z",
        -30,
        -1,
        [-6.25, 6.25],
        [0, 7],
        [
          [-3, -1.75, 0, 2.5, "hole"],
          [2, 4, 0, 2.5, "portal"],
        ],
      ),
      ...room([-6, 6], [0, 7], [-44, -30], {}, ["s", "n", "w", "e"]),
      ...cutWall("x", -6, 1, [-44, -30], [0, 7], [[-40, -35, 3, 6.5, "hole"]]), // the window
      ...room([-10, -6.25], [0, 7], [-41, -34], {}, ["e"]), // the control room behind it
      ...cutWall("x", 6, -1, [-44, -30], [0, 7], [[-39, -36, 4, 6.5, "portal"]]),
      ...cutWall("z", -44, 1, [-6.25, 6.25], [0, 7], [[-4, -2, 0, 2.5, "hole"]]),
      box(-2.25, 3.5, -32.25, 2.5, 7, 1.5), // a pillar to hide behind
      box(3, 0.25, -43, 0.75, 0.5, 0.75), // the rocket turret's mount
      ...out.boxes,
    ],
    grills: [out.grill],
    exit: out.exit,
    things: [
      { kind: "cube", p: [-1, 0.5, -1.5] },
      { kind: "turret", p: [2, 0.42, -10], yaw: 0 },
      { kind: "turret", p: [1, 0.42, -29], yaw: 0, caged: true },
      { kind: "rocket", p: [3, 1, -43] },
      { kind: "target", id: "glass", box: box(-6.125, 4.75, -37.5, 0.25, 3.5, 5) },
      out.door!,
    ],
  };
})();

export const levels: Level[] = [breakout, overrun];
