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
} from "../level";

// Levels 11-15, paralleling Portal's test chambers 10-14 (each header names the chamber and
// its lesson). Layouts are our own. Fling distances follow from Source's numbers: falling h
// cells into a floor portal gives v = sqrt(2 * 9.375 * h) cells/s out of the wall portal, and
// a body that leaves a wall portal at height a above a landing floor travels
// D = 2 * sqrt(h * a) cells before it lands (h, a measured from the player's centre).

const solid = (
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  portal = false,
): Box => box((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, portal);

/**
 * Portal 10: flinging. Blue only; the chamber sets orange, and moves it on as you get further.
 * (A) Up a stair to a balcony, drop into a floor portal, come out high on the upper floor.
 * (B) The same from higher up: the bigger drop throws you across a gap.
 * (C) A tall pit: each landing slides the next ledge out of the wall, and each fling starts
 * higher, so goes further, ending at the exit ledge.
 */
const leap: Level = (() => {
  const out = exitWay("x", 46, 1, 0, 2);
  const stairs = Array.from({ length: 8 }, (_, i) =>
    solid(3 + i * 0.5, 3.5 + i * 0.5, 0, 0.25 * (i + 1), -3, -1),
  );
  // C's ledges: tops at 0 and 1 (pit floor -4), sliding out of the north wall
  const ledge = (x0: number, x1: number, top: number, on: string): Thing => ({
    kind: "mover",
    s: [x1 - x0, 0.25, 3],
    a: [(x0 + x1) / 2, top - 0.125, -4.6],
    b: [(x0 + x1) / 2, top - 0.125, -1.5],
    on: [on],
    mode: "hold",
    speed: 2,
    portal: true,
  });
  const onTop = (id: string, x0: number, x1: number, top: number, z0 = -3, z1 = 3): Thing => ({
    kind: "trigger",
    id,
    box: solid(x0, x1, top, top + 1, z0, z1),
  });
  return {
    name: "Leap",
    hint: "Fall into the floor, fly out of the wall: the higher the drop, the further you go",
    spawn: [1.5, 1, 0],
    yaw: -Math.PI / 2,
    gun: 1,
    boxes: [
      // shell: one long hall, A and B under a 7 ceiling, C a tall pit under 11
      wall("z", -3, 1, [0, 46], [-4, 11]),
      wall("z", 3, -1, [0, 46], [-4, 11]),
      wall("x", 0, 1, [-3, 3], [0, 7]),
      slab(0, 30, -3, 3, 7.25),
      slab(30, 46, -3, 3, 11.25),
      // A: floor, the stair, the balcony, the floor portal panel below it
      slab(0, 6, -3, 3, 0),
      slab(6, 10, -3, -1, 0),
      slab(6, 10, -1, 3, 0, true),
      ...stairs,
      solid(7, 10, 0, 2, -3, -1),
      ...cutWall("x", 10, -1, [-3, 3], [0, 7], [[-1, 1, 3, 5.5, "hole"]]),
      // F1, the upper floor (top 3), its east face the drop of B
      solid(10.25, 20, -4, 3, -3, 3),
      // B: the pit floor takes portals; F2 beyond the gap
      slab(20, 25, -3, 3, -4, true),
      solid(25, 30, -4, -1, -3, 3),
      // C: west wall with the doorway from F2, the start balcony, the pit floor, the exit ledge
      ...cutWall("x", 30, 1, [-3, 3], [-4, 11], [[-2.5, -0.5, -1, 1.5, "hole"]]),
      solid(30, 32.5, -4, -1, -3, 0),
      slab(30, 42, -3, 0, -4),
      slab(30, 42, 0, 3, -4, true),
      solid(42, 46, -4, 2, -3, 3),
      ...cutWall("x", 46, -1, [-3, 3], [2, 11], [[-1, 1, 2, 4.5, "hole"]]),
      ...out.boxes,
    ],
    grills: [out.grill],
    exit: out.exit,
    things: [
      {
        kind: "portal",
        color: 1,
        seq: ["a", "b", "c1", "c2"],
        spots: [
          { p: [12, 4, -3], n: [0, 0, 1] }, // A: above the upper floor
          { p: [20, 1, 0], n: [1, 0, 0] }, // B: low on F1's face, over the pit
          { p: [30, 3, -1.5], n: [1, 0, 0] }, // C: three heights on the pit's west wall
          { p: [30, 6.5, -1.5], n: [1, 0, 0] },
          { p: [30, 9.5, -1.5], n: [1, 0, 0] },
        ],
      },
      onTop("a", 10.5, 20, 3),
      onTop("b", 25.5, 30, -1),
      onTop("c1", 34, 38.8, 0, -3, 0),
      onTop("c2", 39, 41.8, 1, -3, 0),
      ledge(34, 38.8, 0, "b"),
      ledge(39, 41.8, 1, "c1"),
    ],
  };
})();

/**
 * Portal 11: the last chamber that sets orange for you, and the one that hands you the
 * two-colour device. Portal out of a closed start room toward the orange you see through the
 * glass; a ticking pedestal opens a door for a few seconds; a pellet sent through your blue into
 * the catcher starts a scaffold over the goo; at its far end the device. Then a second pedestal
 * opens a door set high in the wall, too briefly and too high to walk through: one portal
 * behind it, one by you. 7 steps.
 */
const tick: Level = (() => {
  const out = exitWay("z", -2, -1, 35, 2);
  return {
    name: "Tick",
    hint: "Press it and run. With both colours, a door need only open long enough to shoot through",
    tips: [{ hint: "switch", box: { p: [6.5, 1, -2], s: [3, 2, 3] } }],
    spawn: [1.5, 1, 0],
    yaw: -Math.PI / 2,
    gun: 1,
    gooY: -1.5,
    boxes: [
      // start room: a white wall to portal out of, a window onto the orange
      ...room([0, 4], [0, 3], [-2, 2], {}, ["n", "e"]),
      wall("z", -2, 1, [0, 4], [0, 3], true),
      ...cutWall("x", 4, -1, [-4, 4], [0, 4], [[-1.5, 1.5, 0.8, 2.6, "hole"]]),
      { p: [4.125, 1.7, 0], s: [0.1, 1.8, 3], glass: true },
      // first room: the pedestal, and the door to the goo room
      ...room([4.25, 12], [0, 4], [-4, 4], {}, ["w", "e"]),
      ...cutWall("x", 12, -1, [-4, 4], [0, 6], [[1, 3, 0, 2, "hole"]]),
      // goo room: landing, pit, far platform; white panels where the pellet hits and by the
      // far platform; the high door
      ...room([12.25, 32], [-3, 6], [-4, 4], {}, ["w", "e", "s", "floor"]),
      ...cutWall(
        "z",
        4,
        -1,
        [12.25, 32],
        [-3, 6],
        [
          [17, 19, 1.5, 3.5, "portal"],
          [26.5, 28.5, 0, 2.5, "portal"],
        ],
      ),
      solid(12.25, 15, -3, 0, -4, 4),
      slab(15, 26, -4, 4, -3),
      solid(26, 32, -3, 0, -4, 4),
      ...cutWall("x", 32, -1, [-4, 4], [-3, 6], [[-1, 1, 2, 4.5, "hole"]]),
      // behind the high door: floor at 2, the far wall white
      ...room([32.25, 38], [2, 6], [-2, 2], {}, ["w", "e", "n"]),
      wall("x", 38, -1, [-2, 2], [2, 6], true),
      ...cutWall("z", -2, 1, [32.25, 38], [2, 6], [[34, 36, 2, 4.5, "hole"]]),
      ...out.boxes,
    ],
    grills: [out.grill],
    exit: out.exit,
    things: [
      {
        kind: "portal",
        color: 1,
        seq: ["t1"],
        spots: [
          { p: [4.25, 1, -3], n: [1, 0, 0] }, // seen through the start room's window
          { p: [29, 3, -4], n: [0, 0, 1] }, // across the far platform from the catcher
        ],
      },
      { kind: "pedestal", id: "p1", p: [6.5, 0, -2], time: 5 },
      { kind: "door", box: { p: [12.125, 1, 2], s: [0.25, 2, 2] }, on: ["p1"] },
      { kind: "trigger", id: "t1", box: solid(12.5, 15, 0, 2, -4, 4) },
      { kind: "launcher", p: [18, 2.5, -4], dir: [0, 0, 1] },
      { kind: "catcher", id: "k", p: [29, 3, 4], dir: [0, 0, -1] },
      {
        kind: "mover",
        s: [2, 0.25, 2],
        a: [16, -0.125, 0],
        b: [25, -0.125, 0],
        on: ["k"],
        speed: 1.2,
      },
      { kind: "gun", p: [30, 0, -2], gives: 2 },
      { kind: "pedestal", id: "p2", p: [27.5, 0, 1], time: 3 },
      { kind: "door", box: { p: [32.125, 3.25, 0], s: [0.25, 2.5, 2] }, on: ["p2"] },
    ],
  };
})();

/**
 * Portal 12: fling plus cube. From a high ledge over goo you fling down in two stages, back and
 * forth across the room: into the island's floor and out of the high panel on the far wall onto
 * the middle ledge, then into the island again and out of the face of the ledge you started on,
 * over the middle ledge to the floor with the cube and button. The button opens the exit, up on
 * a ledge you reach with one last floor-portal jump. 5 steps.
 */
const cascade: Level = (() => {
  const out = exitWay("x", 17.5, 1, 2.5, 3, ["btn"]);
  return {
    name: "Cascade",
    hint: "Fling down in stages: each flight lands you lower, across the room",
    spawn: [1.5, 9, 0],
    yaw: -Math.PI / 2,
    gooY: -1,
    boxes: [
      ...room([0, 17.5], [-2, 10], [-4, 4], {}, ["e", "s"]),
      // the start ledge (top 8), its face white near the top
      solid(0, 3.75, -2, 8, -4, 4),
      ...cutWall("x", 4, 1, [-4, 4], [-2, 8], [[-1.5, 1.5, 5.5, 8, "portal"]]),
      // the island below it, white on top; the middle ledge (top 4); the floor (top 0)
      solid(4.25, 6.5, -2, 0, -1.5, 1.5, true),
      solid(6.75, 10.5, -2, 4, -4, 4),
      slab(13.5, 15.5, -4, 0, 0, true, 2),
      slab(15.5, 17.5, -4, 1, 0, false, 2),
      slab(13.5, 15.5, 0, 4, 0, false, 2),
      // the exit ledge (top 3) in the corner, the wall above it white
      solid(15.5, 17.5, -2, 3, 1, 4),
      ...cutWall(
        "x",
        17.5,
        -1,
        [-4, 4],
        [-2, 10],
        [
          [-1.5, 1.5, 4.6, 8.5, "portal"],
          [1.5, 3.5, 3, 5.5, "hole"],
        ],
      ),
      ...cutWall("z", 4, -1, [0, 17.5], [-2, 10], [[15.5, 17.5, 3, 6, "portal"]]),
      ...out.boxes,
    ],
    grills: [out.grill],
    exit: out.exit,
    things: [
      { kind: "cube", p: [16.5, 0.5, -2.5] },
      { kind: "button", id: "btn", p: [14.5, 0, 2.5] },
      out.door!,
    ],
  };
})();

/**
 * Portal 13, "the first real challenge". A small upper room: cube on button opens the way down.
 * The big lower room: a pellet circuit (blue where the pellet hits, orange facing the catcher)
 * starts a scaffold carrying a cube over the goo, out of reach. Drop onto it through a portal in
 * the low ceiling as it comes under, take the cube and leave through the wall beside it. Two
 * buttons hold the exit door: the cube on one, you on the other, and you shoot your way through
 * the open door before stepping off. 5 stages.
 */
const courier: Level = (() => {
  const out = exitWay("x", 16, 1, 8, 0);
  return {
    name: "Courier",
    hint: "The cube rides out of reach. Come down on it from above, and leave the way you came",
    spawn: [1.5, 7, 0],
    yaw: -Math.PI / 2,
    gooY: -1,
    boxes: [
      // upper room, its door onto a balcony over the lower room
      ...room([0, 7.75], [6, 9], [-3, 3], {}, ["e"]),
      ...cutWall(
        "x",
        8,
        1,
        [-6, 6],
        [0, 10],
        [
          [2, 5, 0, 2.5, "portal"],
          [-1, 1, 6, 8, "hole"],
        ],
      ),
      solid(8, 10, 5.75, 6, -1, 1),
      // lower room: floor (a white patch), the goo pit with the scaffold, a low white ceiling
      // over the scaffold's far end, white panels for the pellet and beside the scaffold
      solid(8, 12, -2, 0, -6, 6),
      slab(12, 16, -6, -2, 0, true, 2),
      solid(12, 16, -2, 0, -2, 6),
      slab(16, 30, -6, 6, -2),
      slab(8, 30, -6, 6, 10.25),
      solid(26, 30, 6, 6.5, -6, -3, true),
      ...cutWall("z", -6, 1, [8, 30], [-2, 10], [[20, 30, 2, 4.5, "portal"]]),
      ...cutWall(
        "z",
        6,
        -1,
        [8, 30],
        [-2, 10],
        [
          [11, 13, 0, 2, "hole"],
          [17.5, 19.5, 2, 4, "portal"],
        ],
      ),
      ...cutWall("x", 30, -1, [-6, 6], [-2, 10], [[-5, -3, 1, 3, "portal"]]),
      // behind the two-button door: a white far wall, then the way out
      ...room([8, 16], [0, 3], [6.25, 10], {}, ["n", "e", "s"]),
      ...cutWall("z", 10, -1, [8, 16], [0, 3], [[10.5, 13.5, 0, 2.5, "portal"]]),
      ...cutWall("x", 16, -1, [6.25, 10], [0, 3], [[7, 9, 0, 2.5, "hole"]]),
      ...out.boxes,
    ],
    grills: [out.grill],
    exit: out.exit,
    things: [
      { kind: "cube", p: [3, 6.5, -1.5] },
      { kind: "cube", p: [20.4, 2.45, -5] }, // on the scaffold
      { kind: "button", id: "bU", p: [5.5, 6, 1.5] },
      { kind: "door", box: { p: [7.875, 7, 0], s: [0.25, 2, 2] }, on: ["bU"] },
      { kind: "launcher", p: [8, 2, -4], dir: [1, 0, 0] },
      { kind: "catcher", id: "k", p: [18.5, 3, -6], dir: [0, 0, 1] },
      {
        kind: "mover",
        s: [2, 0.25, 2],
        a: [21, 1.875, -5],
        b: [28, 1.875, -5],
        on: ["k"],
        speed: 1,
        pause: 4,
      },
      { kind: "button", id: "b1", p: [10, 0, 4] },
      { kind: "button", id: "b2", p: [13.5, 0, 4] },
      { kind: "door", box: { p: [12, 1, 6.125], s: [2, 2, 0.25] }, on: ["b1", "b2"] },
    ],
  };
})();

/**
 * Portal 14: platforms rising and sinking over goo (ride one, step to the next as it passes),
 * the cube upstairs on a shelf only a portal reaches, the button room below it, then a pellet circuit that lets the victory lift
 * rise. 4 stages. As in Portal, a fling onto the lift from the high panel is left possible.
 */
const ascent: Level = (() => {
  const out = exitWay("x", 36, 1, 0, 5);
  const lift = (x: number, low: number, high: number): Thing => ({
    kind: "mover",
    s: [2, 0.25, 2],
    a: [x, low - 0.125, 0],
    b: [x, high - 0.125, 0],
    speed: 1,
  });
  return {
    name: "Ascent",
    hint: "Ride the platforms as they pass each other, then let the pellet raise the lift",
    spawn: [1.5, 1, 0],
    yaw: -Math.PI / 2,
    gooY: -1.5,
    boxes: [
      ...cutWall("z", -3, 1, [0, 36], [-3, 9], [[13, 15, 3, 5, "portal"]]),
      ...cutWall(
        "z",
        3,
        -1,
        [0, 36],
        [-3, 9],
        [
          [16, 18, 5, 7, "portal"],
          [28, 30, 1, 3, "portal"],
        ],
      ),
      wall("x", 0, 1, [-3, 3], [-3, 9]),
      slab(0, 36, -3, 3, 9.25),
      // goo hall: start ledge, pit, the upper floor with the cube
      solid(0, 3, -3, 0, -3, 3),
      slab(3, 11, -3, 3, -3),
      solid(11, 18, -3, 3, -3, 3),
      solid(16, 18, 3, 5, 1, 3), // the shelf
      // button room, its door into the pellet room; a white panel above the door
      slab(18, 25.75, -3, 3, 0),
      ...cutWall(
        "x",
        26,
        1,
        [-3, 3],
        [0, 9],
        [
          [-1, 1, 0, 2, "hole"],
          [1.25, 3, 2.2, 4.5, "portal"],
        ],
      ),
      slab(26, 36, -3, 3, 0),
      ...cutWall("x", 36, -1, [-3, 3], [0, 9], [[-1, 1, 5, 7.5, "hole"]]),
      ...out.boxes,
    ],
    grills: [out.grill],
    exit: out.exit,
    things: [
      // in phase: the first rises 0-2 as the second sinks 2-0 and the third rises 1-3
      lift(4.5, 0, 2),
      lift(7, 2, 0),
      lift(9.5, 1, 3),
      { kind: "cube", p: [16.6, 5.5, 1.6] },
      { kind: "button", id: "btn", p: [22, 0, -1.5] },
      { kind: "door", box: { p: [25.875, 1, 0], s: [0.25, 2, 2] }, on: ["btn"] },
      { kind: "launcher", p: [29, 2, -3], dir: [0, 0, 1] },
      { kind: "catcher", id: "k", p: [36, 3.3, 2.1], dir: [-1, 0, 0] },
      { kind: "trigger", id: "lift", box: solid(33.75, 35.75, 0, 1.2, -1, 1) },
      {
        kind: "mover",
        s: [2, 0.25, 2],
        a: [34.75, -0.125, 0],
        b: [34.75, 4.875, 0],
        on: ["k", "lift"],
        mode: "hold",
        speed: 1.5,
      },
    ],
  };
})();

export const levels: Level[] = [leap, tick, cascade, courier, ascent];
