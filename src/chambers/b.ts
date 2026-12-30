import { box, cutWall, exitWay, room, slab, wall, type Box, type Level } from "../level";

// Levels 6-10, paralleling Portal chambers 05-09. All blue-only: the chamber sets orange.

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

// --- 6 "Pair" (Portal 05): two cubes, two buttons. One cube lies in a pit at the back (portal
// onto the pit wall, walk in, carry it out); the other sits on a high platform you reach through
// a portal on the wall behind it. 7 steps, 12 x 12 cells.
const pair: Level = (() => {
  const out = exitWay("x", 6, 1, 3, 0, ["b1", "b2"]);
  return {
    name: "Pair",
    hint: "Two cubes, two buttons",
    spawn: [0, 1, 5],
    yaw: 0,
    gun: 1,
    boxes: [
      slab(-6.25, 6.25, -3, 6.25, 0), // main floor
      slab(0, 6.25, -6.25, -3, 0), // under the platform
      slab(-6.25, 0, -6.25, -3, -3), // pit floor
      wall("z", -3, -1, [-6, 0], [-3, 0]), // pit sides
      wall("x", 0, -1, [-6, -3], [-3, 0]),
      box(4, 1.5, -4, 4, 3, 4), // the raised platform
      slab(-6.25, 6.25, -6.25, 6.25, 6.25), // ceiling
      // back wall: a panel down in the pit, one above the platform
      ...cutWall(
        "z",
        -6,
        1,
        [-6.25, 6.25],
        [-3, 6],
        [
          [-5, -1, -3, 0, "portal"],
          [2.5, 5.5, 3, 6, "portal"],
        ],
      ),
      wall("z", 6, -1, [-6.25, 6.25], [0, 6]),
      ...cutWall("x", -6, 1, [-6, 6], [-3, 6], [[0, 2.5, 0, 3, "portal"]]), // orange's panel
      ...cutWall("x", 6, -1, [-6, 6], [-3, 6], [[2, 4, 0, 2.5, "hole"]]),
      ...out.boxes,
    ],
    grills: [out.grill],
    exit: out.exit,
    things: [
      { kind: "cube", p: [-1.5, -2.5, -4.2] },
      { kind: "cube", p: [4, 3.5, -3] },
      { kind: "button", id: "b1", p: [1.5, 0, 4] },
      { kind: "button", id: "b2", p: [4, 0, 4.5] },
      { kind: "portal", color: 1, spots: [{ p: [-6, 1, 1.25], n: [1, 0, 0] }] },
      out.door!,
    ],
  };
})();

// --- 7 "Spark" (Portal 06): the first energy pellet. It shuttles across the room at head height;
// a portal where it hits sends it out of orange, high up, into the catcher, which powers the lift
// up to the exit. Most surfaces here don't take portals. 3 steps, 10 x 10 cells.
const spark: Level = (() => {
  const out = exitWay("x", 5, 1, 4, 4);
  return {
    name: "Spark",
    hint: "Feed the pellet to its catcher",
    spawn: [-3, 1, 3],
    yaw: 0,
    gun: 1,
    boxes: [
      ...room([-5, 5], [0, 7], [-5, 5], {}, ["n", "e"]),
      ...cutWall("z", -5, 1, [-5.25, 5.25], [0, 7], [[-3, -1, 3, 5, "portal"]]), // orange's panel
      ...cutWall(
        "x",
        5,
        -1,
        [-5, 5],
        [0, 7],
        [
          [-4, -2, 0, 2, "portal"], // where the pellet hits
          [3, 5, 4, 6.5, "hole"], // the way out, at the top of the lift
        ],
      ),
      ...out.boxes,
    ],
    grills: [out.grill],
    exit: out.exit,
    things: [
      { kind: "launcher", p: [-5, 1, -3], dir: [1, 0, 0] },
      { kind: "catcher", id: "c", p: [-2, 4, 5], dir: [0, 0, -1] },
      { kind: "portal", color: 1, spots: [{ p: [-2, 4, -5], n: [0, 0, 1] }] },
      { kind: "trigger", id: "ride", box: box(4, 0.9, 4, 1.6, 1.2, 1.6) },
      {
        kind: "mover", // the victory lift: up while fed and ridden
        s: [2, 0.25, 2],
        a: [4, 0.125, 4],
        b: [4, 3.875, 4],
        mode: "hold",
        on: ["c", "ride"],
      },
    ],
  };
})();

// --- 8 "Ferry" (Portal 07): the moving platform. A portal on the scorched spot sends the pellet
// into its catcher, which starts the scaffold; orange then moves to the ceiling over its path.
// Drop through a floor portal onto it as it passes and ride it to the high doorway. 4 steps,
// 8 x 18 cells.
const ferry: Level = (() => {
  const out = exitWay("z", -12, -1, 0, 3);
  return {
    name: "Ferry",
    hint: "Catch the platform as it passes",
    spawn: [0, 1, 5],
    yaw: 0,
    gun: 1,
    boxes: [
      ...panelSlab(-4.25, 4.25, -12.25, 6.25, 0, [-3, -1, 3, 5]),
      ...panelSlab(-4.25, 4.25, -12.25, 6.25, 8.25, [-1.5, 1.5, -1.5, 1.5]),
      wall("x", -4, 1, [-12, 6], [0, 8]),
      ...cutWall(
        "x",
        4,
        -1,
        [-12, 6],
        [0, 8],
        [
          [-5, -3, 4, 6, "portal"], // orange first, toward the catcher
          [2, 4, 4, 6, "portal"], // the scorched spot
        ],
      ),
      wall("z", 6, -1, [-4.25, 4.25], [0, 8]),
      ...cutWall("z", -12, 1, [-4.25, 4.25], [0, 8], [[-1, 1, 3, 5.5, "hole"]]),
      box(0, 1.5, -10.5, 8, 3, 3), // the far ledge
      ...out.boxes,
    ],
    grills: [out.grill],
    exit: out.exit,
    things: [
      { kind: "launcher", p: [-4, 5, 3], dir: [1, 0, 0] },
      { kind: "catcher", id: "c", p: [-4, 5, -4], dir: [1, 0, 0] },
      {
        kind: "portal",
        color: 1,
        spots: [
          { p: [4, 5, -4], n: [-1, 0, 0] },
          { p: [0, 8, 0], n: [0, -1, 0] }, // over the scaffold's start
        ],
        seq: ["c"],
      },
      {
        kind: "mover",
        s: [2.5, 0.25, 2.5],
        a: [0, 2.875, 0],
        b: [0, 2.875, -7.75],
        on: ["c"],
        speed: 1,
        pause: 4,
      },
    ],
  };
})();

// --- 9 "Mire" (Portal 08): goo, the first chamber that can kill you. The pellet flies on a
// slant: portal where it lands, and out of orange it bounces off a wall into the catcher. That
// runs a scaffold across the goo to a ledge; from the ledge a portal takes you up to the exit.
// 7 steps, 12 x 20 cells.
const mire: Level = (() => {
  const out = exitWay("z", -14, -1, 4, 4);
  return {
    name: "Mire",
    hint: "Bounce it in, then ride across",
    spawn: [0, 1, 4.5],
    yaw: 0,
    gun: 1,
    gooY: -1,
    boxes: [
      slab(-6.25, 6.25, 2, 6.25, 0, false, 3), // start floor
      slab(-6.25, 6.25, -14.25, 6.25, -3), // pit floor, under the goo
      box(-4.25, -1.5, -8.5, 3.5, 3, 3), // the ledge
      box(4, 0.5, -12, 4, 7, 4), // the exit landing, high
      slab(-6.25, 6.25, -14.25, 6.25, 8.25), // ceiling
      ...cutWall("x", -6, 1, [-14, 6], [-3, 8], [[-9.5, -7.5, 0, 3, "portal"]]), // ledge wall
      ...cutWall(
        "x",
        6,
        -1,
        [-14, 6],
        [-3, 8],
        [
          [-13, -11, 4, 7, "portal"], // orange's second spot, over the landing
          [-1, 1, 4, 6, "portal"], // where the pellet lands
        ],
      ),
      wall("z", 6, -1, [-6.25, 6.25], [-3, 8]),
      ...cutWall(
        "z",
        -14,
        1,
        [-6.25, 6.25],
        [-3, 8],
        [
          [-1, 1, 4, 6, "portal"], // orange's first spot
          [3, 5, 4, 6.5, "hole"],
        ],
      ),
      ...out.boxes,
    ],
    grills: [out.grill],
    exit: out.exit,
    things: [
      { kind: "launcher", p: [0, 5, 6], dir: [Math.SQRT1_2, 0, -Math.SQRT1_2] },
      { kind: "catcher", id: "c", p: [-6, 5, 4], dir: [1, 0, 0] },
      {
        kind: "portal",
        color: 1,
        spots: [
          { p: [0, 5, -14], n: [0, 0, 1] },
          { p: [6, 4.9, -12], n: [-1, 0, 0] },
        ],
        seq: ["c"],
      },
      {
        kind: "mover",
        s: [2.5, 0.25, 2.5],
        a: [-1.25, -0.125, 0.75],
        b: [-1.25, -0.125, -8.75],
        on: ["c"],
        speed: 1,
        pause: 3,
      },
    ],
  };
})();

// --- 10 "Sieve" (Portal 09): the grill as the puzzle. A wall splits the room; its doorway has a
// grill that would destroy the cube, and a square opening high up. Portal up to the platform with
// the cube, shoot through the opening onto the far wall, walk through with it, place it. 6 steps,
// 12 x 12 cells.
const sieve: Level = (() => {
  const out = exitWay("z", -6, -1, 3, 0, ["btn"]);
  return {
    name: "Sieve",
    hint: "The grill eats cubes. Go around it",
    spawn: [-2, 1, -4],
    yaw: Math.PI,
    gun: 1,
    boxes: [
      ...room([-6, 6], [0, 7], [-6, 6], {}, ["n", "s", "w", "e"]),
      ...cutWall("z", -6, 1, [-6.25, 6.25], [0, 7], [[2, 4, 0, 2.5, "hole"]]),
      ...cutWall("z", 6, -1, [-6.25, 6.25], [0, 7], [[-4, -2, 0, 3, "portal"]]),
      ...cutWall("x", -6, 1, [-6, 6], [0, 7], [[-1, 1, 3.5, 6, "portal"]]), // orange's panel
      ...cutWall("x", 6, -1, [-6, 6], [0, 7], [[-1.5, 1.5, 0, 3, "portal"]]),
      // the dividing wall: a grilled doorway and a square opening
      ...cutWall(
        "x",
        0,
        -1,
        [-6, 6],
        [0, 7],
        [
          [3, 5, 0, 2.5, "hole"],
          [-1, 1, 2.75, 4.75, "hole"],
        ],
      ),
      box(-4.5, 1.75, 0, 3, 3.5, 4), // the raised platform
      ...out.boxes,
    ],
    grills: [out.grill, box(0.125, 1.25, 4, 0.05, 2.5, 2)],
    exit: out.exit,
    things: [
      { kind: "cube", p: [-3, 0.5, 3] },
      { kind: "button", id: "btn", p: [4, 0, 2] },
      { kind: "portal", color: 1, spots: [{ p: [-6, 4.4, 0], n: [1, 0, 0] }] },
      out.door!,
    ],
  };
})();

export const levels: Level[] = [pair, spark, ferry, mire, sieve];
