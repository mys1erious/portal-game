import { T, cutWall, exitWay, room, slab, wall, type Box, type Level, type Thing } from "../level";

// Levels 16-20, paralleling Portal's chambers 15-19: the long multi-room chambers, every one
// with both portal colours. All in grid cells (see level.ts).

const glass = (b: Box): Box => ({ ...b, glass: true });

/**
 * A floor or ceiling slab over x0..x1, z0..z1 (top at `top`) with rectangles cut into it, like
 * cutWall: `cuts` are [x0, x1, z0, z1, fill], fill "hole" or "portal" (a white panel).
 */
function cutSlab(
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  top: number,
  cuts: [number, number, number, number, "hole" | "portal"][],
  thick = T,
): Box[] {
  const xs = [...new Set([x0, x1, ...cuts.flatMap((c) => [c[0], c[1]])])].sort((a, b) => a - b);
  const out: Box[] = [];
  for (let i = 0; i < xs.length - 1; i++) {
    const [a, b] = [xs[i]!, xs[i + 1]!];
    const here = cuts.filter((c) => c[0] <= a && c[1] >= b).sort((p, q) => p[2] - q[2]);
    let z = z0;
    for (const c of here) {
      if (c[2] > z) out.push(slab(a, b, z, c[2], top, false, thick));
      if (c[4] === "portal") out.push(slab(a, b, c[2], c[3], top, true, thick));
      z = c[3];
    }
    if (z1 > z) out.push(slab(a, b, z, z1, top, false, thick));
  }
  return out;
}

/** A 2-wide, 2.5-tall hallway along x (centre line z) or along z (centre line x), floor at y. */
const hallX = (x0: number, x1: number, z: number, y: number): Box[] => [
  slab(x0, x1, z - 1 - T, z + 1 + T, y),
  slab(x0, x1, z - 1 - T, z + 1 + T, y + 2.5 + T),
  wall("z", z - 1, 1, [x0, x1], [y, y + 2.5]),
  wall("z", z + 1, -1, [x0, x1], [y, y + 2.5]),
];
const hallZ = (z0: number, z1: number, x: number, y: number): Box[] => [
  slab(x - 1 - T, x + 1 + T, z0, z1, y),
  slab(x - 1 - T, x + 1 + T, z0, z1, y + 2.5 + T),
  wall("x", x - 1, 1, [z0, z1], [y, y + 2.5]),
  wall("x", x + 1, -1, [z0, z1], [y, y + 2.5]),
];

/** A 2 x 2 platform or lift, 1/4 cell thick, its top at `top`. */
const plate = (x: number, top: number, z: number): [number, number, number] => [x, top - T / 2, z];
const S2: [number, number, number] = [2, T, 2];

/** A lift that rises a -> b once its trigger (just above it at the bottom) is walked into. */
const lift = (id: string, x: number, z: number, y0: number, y1: number, on: string[] = []) =>
  [
    {
      kind: "mover",
      s: S2,
      a: plate(x, y0, z),
      b: plate(x, y1, z),
      on: [...on, id],
      mode: "hold",
      speed: 1.5,
    },
    { kind: "trigger", id, box: { p: [x, y0 + 0.6, z], s: [1.6, 1, 1.6] } },
  ] satisfies Thing[];

// --- 16 "Rush" (Portal 15): three parts joined by hallways. (A) A glass wall splits the first
// room, too far for one fling: fall from the start ledge into a floor portal, and while you fly out
// of the wall, open the floor portal again where you come down. The second fall adds to the first
// and carries you over, onto the ledge out. A grill hangs across the flight and clears both portals,
// so if you land short you place them again. (B) Two pellet puzzles: one feeds a lift to a balcony,
// the other a ceiling catcher; the balcony's timed switch opens the door below for a few seconds.
// (C) A long scaffold run over goo through two hallway doorways, then a lift up to the exit.
// Each part is a checkpoint.
const rush: Level = (() => {
  const out = exitWay("z", 29, 1, 27, 7);
  const holeC: [number, number, number, number, "hole"] = [25.5, 28.5, 2.5, 6, "hole"];
  return {
    name: "Rush",
    hint: "Fall twice: the second fling starts as fast as the first one ended",
    spawn: [1.5, 3.5, 0],
    yaw: -Math.PI / 2,
    gooY: -1,
    boxes: [
      // A: the fling room, split by glass
      ...room([0, 18], [0, 10], [-4, 4], {}, ["w", "n", "e", "floor"]),
      slab(0, 3, -4, 4, 2.5, false, 2.5), // start ledge
      // the panel you fall on, and the one you come down on
      ...cutSlab(3, 18, -4 - T, 4 + T, 0, [
        [3.5, 5.75, -1.5, 1.5, "portal"],
        [6.5, 11.5, -1.5, 1.5, "portal"],
      ]),
      ...cutWall("x", 0, 1, [-4, 4], [0, 10], [[-1, 1, 3, 5, "portal"]]),
      ...cutWall("z", -4, 1, [-T, 18 + T], [0, 10], [[13, 15, 0, 2, "portal"]]),
      ...cutWall(
        "x",
        18,
        -1,
        [-4, 4],
        [0, 10],
        [
          [-3.5, -1.5, 4.5, 7.5, "portal"],
          [1, 3, 3, 5.5, "hole"],
        ],
      ),
      glass(wall("x", 12, 1, [-4, 4], [0, 4])),
      slab(15.5, 18, -4, 4, 3, false, 3), // the ledge out
      ...hallX(18, 21, 2, 3),
      // B: two pellets, a lift, the balcony switch
      ...room([21, 33], [3, 10], [-4, 8], {}, ["w", "e", "s", "floor"]),
      ...cutSlab(21 - T, 33 + T, -4 - T, 8 + T, 3, [[25, 27, 2, 4, "portal"]]),
      ...cutWall(
        "x",
        21,
        1,
        [-4, 8],
        [3, 10],
        [
          [1, 3, 3, 5.5, "hole"],
          [-1, 1, 7.5, 9.5, "portal"],
        ],
      ),
      ...cutWall("x", 33, -1, [-4, 8], [3, 10], [[-3, -1, 4.5, 6.5, "portal"]]),
      ...cutWall(
        "z",
        8,
        -1,
        [21 - T, 33 + T],
        [3, 10],
        [
          [23, 25, 4.5, 6.5, "portal"],
          [26, 28, 3, 5, "hole"],
        ],
      ),
      slab(29, 33, 4, 8, 7, false, 4), // balcony
      // C: the scaffold run over goo, through two doorways, to the lift
      wall("x", 25, 1, [8, 29], [-2, 10]),
      wall("x", 29, -1, [8, 29], [-2, 10]),
      slab(25 - T, 29 + T, 8, 29, 10 + T),
      slab(25 - T, 29 + T, 11, 29, -2),
      slab(25, 29, 8, 11, 3, false, 5), // dock
      slab(25, 29, 26, 27, 3, false, 5), // end platform
      ...cutWall("z", 16, 1, [25, 29], [-2, 10], [holeC]),
      ...cutWall("z", 21, 1, [25, 29], [-2, 10], [holeC]),
      ...cutWall("z", 29, -1, [25 - T, 29 + T], [-2, 10], [[26, 28, 7, 9.5, "hole"]]),
      ...out.boxes,
    ],
    grills: [{ p: [12.6, 5, 0], s: [0.05, 10, 8] }, out.grill],
    exit: out.exit,
    things: [
      {
        kind: "trigger",
        id: "a",
        box: { p: [19.5, 4.25, 2], s: [2, 2.5, 2] },
        spawn: [19.5, 4, 2],
      },
      { kind: "trigger", id: "b", box: { p: [27, 4, 10], s: [4, 2, 2] }, spawn: [27, 4, 9.5] },
      { kind: "launcher", p: [24, 5.5, -4], dir: [0, 0, 1] },
      { kind: "catcher", id: "c1", p: [21, 5.5, -2], dir: [1, 0, 0] },
      { kind: "launcher", p: [33, 8.5, 0], dir: [-1, 0, 0] },
      { kind: "catcher", id: "c2", p: [26, 10, 3], dir: [0, -1, 0] },
      ...lift("up1", 28, 5, 3, 7, ["c1"]),
      { kind: "pedestal", id: "p1", p: [31.5, 7, 6], time: 6 },
      { kind: "door", box: { p: [27, 4, 8 + T / 2], s: [2, 2, T] }, on: ["p1", "c2"] },
      { kind: "mover", s: S2, a: plate(27, 3, 12), b: plate(27, 3, 25), on: ["c2"], speed: 1.25 },
      ...lift("up2", 27, 28, 3, 7),
    ],
  };
})();

// --- 17 "Gauntlet" (Portal 16): four turret rooms in a row. (1) A wall with a high window keeps
// you out of the turret's sight: drop a cube into a floor portal so it falls from the ceiling
// onto the turret, follow it down, and put the room's cube on the button. (2) The turret guards a
// walkway over goo from its far end: portal onto the wall behind it, pick it up from behind and
// drop it in the goo. (3) A caged turret can't be moved: stay behind the low cover. (4) Two
// turrets beside the exit door: portal in behind them from the alcove, drop both in the trench,
// then bring the alcove's cube across to the button. 5 stages.
const gauntlet: Level = (() => {
  const out = exitWay("z", -35, -1, 24.5, 0, ["b4"]);
  return {
    name: "Gauntlet",
    hint: "Turrets can't see behind them",
    spawn: [1, 1, -1],
    yaw: -Math.PI / 2,
    gooY: -2,
    boxes: [
      // 1: the window room
      ...room([0, 12], [0, 6], [-5, 5], {}, ["e", "floor", "ceil"]),
      ...cutSlab(-T, 12 + T, -5 - T, 5 + T, 0, [[1.5, 3.5, 1, 3, "portal"]]),
      ...cutSlab(-T, 12 + T, -5 - T, 5 + T, 6 + T, [
        [6, 8, 2, 4, "portal"],
        [8.5, 10.5, -0.6, 0.6, "portal"],
      ]),
      ...cutWall("x", 5, -1, [-5, 5], [0, 6], [[-3, 3, 2.5, 5, "hole"]]),
      ...cutWall("x", 12, -1, [-5, 5], [0, 6], [[2, 4, 0, 2, "hole"]]),
      ...hallX(12, 15, 3, 0),
      // 2: the walkway over goo
      ...room([15, 25], [-3, 6], [-5, 7], {}, ["w", "n", "s", "floor"]),
      slab(15, 25, -5, 0, 0, false, 3), // walkway
      slab(15, 19, 2, 7, 0, false, 3), // ledge in
      slab(15 - T, 25 + T, -5 - T, 7 + T, -3), // under the goo
      ...cutWall(
        "x",
        15,
        1,
        [-5, 7],
        [-3, 6],
        [
          [-2.5, -0.5, 0, 2, "portal"],
          [2, 4, 0, 2.5, "hole"],
        ],
      ),
      ...cutWall("z", 7, -1, [15 - T, 25 + T], [-3, 6], [[16, 18, 0, 2, "portal"]]),
      ...cutWall("z", -5, 1, [15 - T, 25 + T], [-3, 6], [[21, 23, 0, 2.5, "hole"]]),
      ...hallZ(-8, -5, 22, 0),
      // 3: the caged turret and the cover
      ...room([19.5, 29.5], [0, 5], [-20, -8], {}, ["n", "s"]),
      ...cutWall("z", -8, -1, [19.5 - T, 29.5 + T], [0, 5], [[21, 23, 0, 2.5, "hole"]]),
      ...cutWall("z", -20, 1, [19.5 - T, 29.5 + T], [0, 5], [[20.5, 22.5, 0, 2.5, "hole"]]),
      wall("x", 23.5, 1, [-19, -8], [0, 1.25]), // cover
      ...hallZ(-23, -20, 21.5, 0),
      // 4: the alcove, the trench, the two turrets by the door
      ...room([19.5, 29.5], [-3, 6], [-35, -23], {}, ["n", "s", "w", "e", "floor"]),
      slab(19.5, 29.5, -28, -23, 0, false, 3), // alcove side
      slab(19.5, 29.5, -35, -30, 0, false, 3), // door side
      slab(19.5 - T, 29.5 + T, -35 - T, -23 + T, -3),
      wall("z", -26, 1, [19.5, 29.5], [0, 1]), // the alcove's low wall
      ...cutWall("z", -23, -1, [19.5 - T, 29.5 + T], [-3, 6], [[20.5, 22.5, 0, 2.5, "hole"]]),
      ...cutWall("x", 19.5, 1, [-35, -23], [-3, 6], [[-25.5, -23.5, 0, 2, "portal"]]),
      ...cutWall("x", 29.5, -1, [-35, -23], [-3, 6], [[-34, -32, 0, 2, "portal"]]),
      ...cutWall(
        "z",
        -35,
        1,
        [19.5 - T, 29.5 + T],
        [-3, 6],
        [
          [20.5, 22.5, 2.5, 4.5, "portal"],
          [23.5, 25.5, 0, 2.5, "hole"],
        ],
      ),
      ...out.boxes,
    ],
    grills: [out.grill],
    exit: out.exit,
    things: [
      { kind: "cube", p: [1, 0.5, -3] },
      { kind: "cube", p: [10.5, 0.5, 3.5] },
      { kind: "cube", p: [27.5, 0.5, -24.5] },
      { kind: "turret", p: [9.5, 0.42, 0], yaw: -Math.PI / 2 },
      { kind: "turret", p: [18, 0.42, -1.5], yaw: Math.PI / 2 },
      { kind: "turret", p: [25.5, 0.42, -19.5], yaw: 0, caged: true },
      { kind: "turret", p: [23, 0.42, -31.5], yaw: 0 },
      { kind: "turret", p: [26, 0.42, -31.5], yaw: 0 },
      { kind: "button", id: "b1", p: [10, 0, -3] },
      { kind: "door", box: { p: [12 + T / 2, 1, 3], s: [T, 2, 2] }, on: ["b1"] },
      { kind: "button", id: "b4", p: [27.5, 0, -33.5] },
      out.door!,
    ],
  };
})();

// --- 18 "Keeper" (Portal 17): one cube, carried the whole way. Stand on it to climb into a
// narrow hall, then hold it up as a shield while a pellet flies down the hall at you; step
// aside in the next room and let it through to its catcher back at the start, which powers
// three lifts; ride them up and drop into the button room
// behind the glass. The cube on its button wakes a second pellet; catch it to open the door to
// the incinerator, and burn the cube to open the exit. 6 stages.
const keeper: Level = (() => {
  const out = exitWay("x", 41, 1, 3.5, 0.75, ["inc"]);
  return {
    name: "Keeper",
    hint: "Keep the cube with you, all the way",
    tips: [{ hint: "duck", box: { p: [4.5, 1, 0], s: [3, 2, 4] } }],
    spawn: [1.5, 1, 2],
    yaw: -Math.PI / 2,
    boxes: [
      // 1: start room; the hall's floor is a step too high
      ...room([0, 6], [0, 4], [-3, 3], {}, ["e"]),
      ...cutWall("x", 6, -1, [-3, 3], [0, 4], [[-0.5, 0.5, 0.75, 2.75, "hole"]]),
      // the narrow hall the pellet runs down
      slab(6, 16, -0.5 - T, 0.5 + T, 0.75, false, 0.75),
      slab(6, 16, -0.5 - T, 0.5 + T, 2.75 + T),
      wall("z", -0.5, 1, [6, 16], [0.75, 2.75]),
      wall("z", 0.5, -1, [6, 16], [0.75, 2.75]),
      // 2: the lift room
      ...room([16, 26], [0.75, 10], [-5, 5], {}, ["w", "e"]),
      ...cutWall("x", 16, 1, [-5, 5], [0.75, 10], [[-0.5, 0.5, 0.75, 2.75, "hole"]]),
      ...cutWall(
        "x",
        26,
        -1,
        [-5, 5],
        [0.75, 10],
        [
          [-2.75, -1.25, 1.25, 4, "hole"],
          [2.5, 4.5, 6.75, 9.25, "hole"],
        ],
      ),
      glass(wall("x", 26, -1, [-2.75, -1.25], [1.25, 4])),
      slab(23, 26, 1.5, 5, 6.75, false, 0.5), // gallery
      // 3: the button room behind the glass
      ...room([26, 32], [0.75, 10], [-3, 5], {}, ["w", "e", "n"]),
      ...cutWall("z", -3, 1, [26, 32 + T], [0.75, 10], [[27, 29, 2.75, 4.75, "portal"]]),
      ...cutWall(
        "x",
        32,
        -1,
        [-3, 5],
        [0.75, 10],
        [
          [0, 2, 2.75, 4.75, "portal"],
          [2.5, 4.5, 0.75, 2.75, "hole"],
        ],
      ),
      ...hallX(32, 35, 3.5, 0.75),
      // 4: the incinerator
      ...room([35, 41], [0.75, 6], [-3, 5], {}, ["w", "e", "floor"]),
      ...cutSlab(35 - T, 41 + T, -3 - T, 5 + T, 0.75, [[37, 39, -2, 0, "hole"]]),
      slab(37, 39, -2, 0, -2.25),
      wall("z", -2, -1, [37, 39], [-2.25, 0.75]),
      wall("z", 0, 1, [37, 39], [-2.25, 0.75]),
      wall("x", 37, -1, [-2, 0], [-2.25, 0.75]),
      wall("x", 39, 1, [-2, 0], [-2.25, 0.75]),
      ...cutWall("x", 35, 1, [-3, 5], [0.75, 6], [[2.5, 4.5, 0.75, 3.25, "hole"]]),
      ...cutWall("x", 41, -1, [-3, 5], [0.75, 6], [[2.5, 4.5, 0.75, 3.25, "hole"]]),
      ...out.boxes,
    ],
    grills: [out.grill],
    exit: out.exit,
    things: [
      { kind: "cube", p: [3, 0.5, 2], keep: true },
      { kind: "trigger", id: "inhall", box: { p: [8, 1.5, 0], s: [1, 1.5, 1] } },
      { kind: "launcher", p: [26, 1.75, 0], dir: [-1, 0, 0], on: ["inhall"] },
      { kind: "catcher", id: "cA", p: [0, 1.75, 0], dir: [1, 0, 0] },
      ...lift("r1", 18, 3, 0.75, 2.75, ["cA"]),
      ...lift("r2", 20, 3, 2.75, 4.75, ["cA"]),
      ...lift("r3", 22, 3, 4.75, 6.75, ["cA"]),
      { kind: "button", id: "bB", p: [29, 0.75, -1] },
      { kind: "launcher", p: [28, 3.75, 5], dir: [0, 0, -1], on: ["bB"] },
      { kind: "catcher", id: "cB", p: [26.25, 3.75, 1], dir: [1, 0, 0] },
      { kind: "door", box: { p: [32 + T / 2, 1.75, 3.5], s: [T, 2, 2] }, on: ["cB"] },
      { kind: "incinerator", id: "inc", box: { p: [38, -1.25, -1], s: [2, 2, 2] } },
      out.door!,
    ],
  };
})();

// --- 19 "Summit" (Portal 18): the hardest. (A) Fling from the high ledge over a goo pit, then a
// timed switch lets you into the booth. (B) Four turrets stand under ceiling panels you can see
// through the booth's high window; send the booth's pellet down onto each of them in turn, then
// into the floor catcher, which opens the booth and starts a scaffold. (C) Ride it over goo to
// the cube room, bring the cube back across and put it on the button by the exit. 24+ steps.
const summit: Level = (() => {
  const out = exitWay("z", -6, -1, 36, 0, ["b"]);
  return {
    name: "Summit",
    hint: "Turn the pellet on the turrets",
    spawn: [1.5, 9, 0],
    yaw: -Math.PI / 2,
    gooY: -1,
    boxes: [
      // A: the fling over goo
      ...room([0, 20], [-2, 12], [-4, 4], {}, ["w", "e", "floor"]),
      slab(0, 3, -4, 4, 8, false, 8), // start ledge
      ...cutSlab(3, 6, -4 - T, 4 + T, 0, [[3.5, 5.5, -1, 1, "portal"]], 2),
      slab(6, 15, -4 - T, 4 + T, -2), // goo pit
      slab(15, 20, -4 - T, 4 + T, 0, false, 2), // landing
      glass(wall("x", 6, 1, [-4, 4], [0, 2])),
      ...cutWall("x", 0, 1, [-4, 4], [-2, 12], [[-1, 1, 8.5, 10.5, "portal"]]),
      ...cutWall("x", 20, -1, [-4, 4], [-2, 12], [[1, 3, 0, 2.5, "hole"]]),
      ...hallX(20, 23, 2, 0),
      // B: the booth (x 23..27) and the turret floor, split by a wall with a high window
      ...room([23, 37], [0, 6], [-6, 6], {}, ["w", "s", "n", "ceil"]),
      ...cutSlab(23 - T, 37 + T, -6 - T, 6 + T, 6 + T, [
        [29, 31, -3.6, -2.4, "portal"],
        [29, 31, 2.4, 3.6, "portal"],
        [33, 35, -3.6, -2.4, "portal"],
        [33, 35, 2.4, 3.6, "portal"],
        [33, 35, -0.6, 0.6, "portal"],
      ]),
      ...cutWall("x", 23, 1, [-6, 6], [0, 6], [[1, 3, 0, 2.5, "hole"]]),
      ...cutWall(
        "x",
        27,
        1,
        [-6, 6],
        [0, 6],
        [
          [-5, 4, 1.5, 5, "hole"],
          [4.5, 6, 0, 2.5, "hole"],
        ],
      ),
      ...cutWall(
        "z",
        6,
        -1,
        [23 - T, 37 + T],
        [0, 6],
        [
          [24, 26, 2.5, 4.5, "portal"],
          [32, 34, 0, 2.5, "hole"],
        ],
      ),
      ...cutWall("z", -6, 1, [23 - T, 37 + T], [0, 6], [[35, 37, 0, 2.5, "hole"]]),
      // C: the scaffold over goo and the cube room
      wall("x", 31, 1, [6, 17], [-2, 4]),
      wall("x", 35, -1, [6, 17], [-2, 4]),
      slab(31 - T, 35 + T, 6, 17, 4 + T),
      slab(31 - T, 35 + T, 6, 17, -2),
      ...room([30, 36], [0, 4], [17, 23], {}, ["n"]),
      ...cutWall("z", 17, 1, [30 - T, 36 + T], [0, 4], [[32, 34, 0, 2.5, "hole"]]),
      ...out.boxes,
    ],
    grills: [out.grill],
    exit: out.exit,
    things: [
      { kind: "pedestal", id: "sw", p: [18, 0, -2], time: 6 },
      { kind: "door", box: { p: [20 + T / 2, 1, 2], s: [T, 2, 2] }, on: ["sw"] },
      { kind: "launcher", p: [25, 3.5, -6], dir: [0, 0, 1] },
      { kind: "turret", p: [30, 0.42, -3], yaw: -Math.PI / 2 },
      { kind: "turret", p: [30, 0.42, 3], yaw: -Math.PI / 2 },
      { kind: "turret", p: [34, 0.42, -3], yaw: -Math.PI / 2 },
      { kind: "turret", p: [34, 0.42, 3], yaw: -Math.PI / 2 },
      { kind: "catcher", id: "cC", p: [34, 0, 0], dir: [0, 1, 0] },
      { kind: "door", box: { p: [26.875, 1.25, 5.25], s: [T, 2.5, 1.5] }, on: ["cC"] },
      {
        kind: "mover",
        s: S2,
        a: plate(33, 0, 7.25),
        b: plate(33, 0, 15.75),
        on: ["cC"],
        speed: 1.25,
      },
      { kind: "cube", p: [33, 0.5, 20.5] },
      { kind: "button", id: "b", p: [36, 0, -1.5] },
      out.door!,
    ],
  };
})();

// --- 20 "Last" (Portal 19): the final test. Steer the pellet into its catcher to start a long
// scaffold ride over the goo. Duck under the pipe, hop to the corner platform and back to press
// its switch, which opens the exit for a while. On the way back, place both portals from the
// moving scaffold, step off into one and jump the gap to the exit.
const last: Level = (() => {
  const out = exitWay("z", 8, 1, 13, 5, ["sw"]);
  return {
    name: "Last",
    hint: "Duck, hop, and portal on the move",
    tips: [{ hint: "duck", box: { p: [9.5, 1.5, 0], s: [2, 3, 3] } }],
    spawn: [1, 1, 0],
    yaw: -Math.PI / 2,
    gooY: -2,
    boxes: [
      ...room([0, 30], [-3, 10], [-8, 8], {}, ["n", "s"]),
      ...cutWall("z", -8, 1, [-T, 30 + T], [-3, 10], [[5, 7, 1.5, 3.5, "portal"]]),
      ...cutWall(
        "z",
        8,
        -1,
        [-T, 30 + T],
        [-3, 10],
        [
          [1, 3, 1.5, 3.5, "portal"],
          [12, 14, 5, 7.5, "hole"],
          [16.5, 18.5, 7, 9, "portal"],
        ],
      ),
      slab(0, 4, -2, 2, 0, false, 3), // start dock
      slab(23, 27, -5, -1.5, 0, false, 3), // corner platform
      slab(10, 15, 6, 8, 5, false, 8), // exit ledge
      slab(16, 19, 5, 8, 5, false, 8), // where the portal lets you out
      ...cutWall("z", 1.25, -1, [7, 11], [-3, 2.5], [[8, 10, 0, 2, "portal"]]), // fin
      ...out.boxes,
    ],
    grills: [out.grill],
    exit: out.exit,
    things: [
      { kind: "launcher", p: [2, 2.5, -8], dir: [0, 0, 1] },
      { kind: "catcher", id: "c", p: [6, 2.5, 8], dir: [0, 0, -1] },
      {
        kind: "mover",
        s: S2,
        a: plate(5, 0, 0),
        b: plate(25, 0, 0),
        on: ["c"],
        speed: 1.25,
        pause: 6,
      },
      // the pipe: a crush mover with a few millimetres of travel, so it checks every step
      {
        kind: "mover",
        s: [0.5, 0.5, 3],
        a: [12, 1, 0],
        b: [12, 1.005, 0],
        speed: 0.005,
        pause: 0,
        crush: true,
      },
      { kind: "pedestal", id: "sw", p: [25, 0, -4], time: 40 },
      out.door!,
    ],
  };
})();

export const levels: Level[] = [rush, gauntlet, keeper, summit, last];
