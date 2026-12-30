import { cutWall, exitWay, room, slab, wall, type Box, type Level } from "../level";

// Levels 1-5, paralleling Portal's chambers 00-04. All in grid cells (see level.ts).

const glass = (b: Box): Box => ({ ...b, glass: true });

// --- 1 "Wake" (Portal 00): no gun. A small rest room; the chamber opens a portal pair into the
// test room. A cube waits under its dropper: cube on button, door, exit. Teaches: portals are
// doorways, and cubes press buttons. 4 steps.
const wake: Level = (() => {
  const out = exitWay("x", 10, 1, 0, 0, ["b"]);
  return {
    name: "Wake",
    hint: "Walk through, then put the cube on the button",
    // testchmb_a_00's timers: 6 s, then a hint every 10 s; pick-up near the cube, drop near the button
    tips: [
      { hint: "move", after: 16 },
      { hint: "jump", after: 26 },
      { hint: "use", box: { p: [4, 1, -3], s: [4, 2, 4] } },
      { hint: "drop", box: { p: [6, 1, 2], s: [3, 2, 3] } },
    ],
    spawn: [-11, 1, 0],
    yaw: -Math.PI / 2,
    gun: 0,
    boxes: [
      ...room([-12, -7], [0, 3], [-2, 2]), // rest room
      ...room([0, 10], [0, 5], [-5, 5], {}, ["e"]), // test room
      ...cutWall("x", 10, -1, [-5, 5], [0, 5], [[-1, 1, 0, 2.5, "hole"]]),
      ...out.boxes,
    ],
    grills: [out.grill],
    exit: out.exit,
    things: [
      { kind: "portal", color: 0, spots: [{ p: [-7, 0.95, 0], n: [-1, 0, 0] }] },
      { kind: "portal", color: 1, spots: [{ p: [0, 0.95, 0], n: [1, 0, 0] }] },
      { kind: "cube", p: [4, 0.5, -3] },
      { kind: "button", id: "b", p: [6, 0, 2] },
      out.door!,
      // somebody lives here: you
      { kind: "decor", what: "bed", p: [-10.35, 0, 1.56], yaw: Math.PI },
      { kind: "decor", what: "table", p: [-9, 0, 1.75], yaw: Math.PI },
      { kind: "decor", what: "plant", p: [-7.35, 0, 1.6] },
      { kind: "decor", what: "locker", p: [-11.35, 0, -1.78] },
      { kind: "decor", what: "mirror", p: [-9.4, 0.98, -2] },
      { kind: "decor", what: "clock", p: [-9.7, 2.1, 2], yaw: Math.PI },
      { kind: "decor", what: "camera", p: [-7, 2.55, -1.6], yaw: -Math.PI / 2 },
    ],
  };
})();

// --- 2 "Timer" (Portal 01): no gun. A pit with three raised glass-walled areas around it (cube,
// button, exit) and a start ledge. One portal in the pit is fixed; its partner hops between the
// areas on a timer. Drop in, wait for the cube view, fetch it, wait for the button view, place
// it, wait for the exit view. Each area has a gap back down into the pit. 5 steps.
const timer: Level = (() => {
  const out = exitWay("x", 7, 1, 0, 2, ["b"]);
  const block = (x0: number, x1: number, z0: number, z1: number, top: number) =>
    slab(x0, x1, z0, z1, top, false, top);
  // a glass side facing the pit with a 2-wide gap at its middle
  const side = (axis: "x" | "z", at: number, s: 1 | -1): Box[] => [
    glass(wall(axis, at, s, [-3, -1], [2, 5])),
    glass(wall(axis, at, s, [1, 3], [2, 5])),
  ];
  return {
    name: "Timer",
    hint: "Wait for the portal to show you where to go",
    spawn: [0, 3, 5],
    yaw: 0,
    gun: 0,
    boxes: [
      ...room([-7, 7], [0, 5], [-7, 6], {}, ["e"]),
      ...cutWall("x", 7, -1, [-7, 6], [0, 5], [[-1, 1, 2, 4.5, "hole"]]),
      block(-7, -3, -3, 3, 2), // cube area
      block(-3, 3, -7, -3, 2), // button area
      block(3, 7, -3, 3, 2), // exit area
      block(-3, 3, 3, 6, 2), // start ledge
      // the corners are solid
      block(-7, -3, -7, -3, 5),
      block(3, 7, -7, -3, 5),
      block(-7, -3, 3, 6, 5),
      block(3, 7, 3, 6, 5),
      ...side("x", -3, 1),
      ...side("z", -3, 1),
      ...side("x", 3, -1),
      ...out.boxes,
    ],
    grills: [out.grill],
    exit: out.exit,
    things: [
      { kind: "portal", color: 0, spots: [{ p: [0, 1, 3], n: [0, 0, -1] }] },
      {
        kind: "portal",
        color: 1,
        every: 6,
        spots: [
          { p: [-7, 2.95, 0], n: [1, 0, 0] }, // cube area
          { p: [0, 2.95, -7], n: [0, 0, 1] }, // button area
          { p: [5, 2.95, -3], n: [0, 0, 1] }, // exit area
        ],
      },
      { kind: "cube", p: [-5, 2.5, 2] },
      { kind: "button", id: "b", p: [1.5, 2, -5] },
      out.door!,
    ],
  };
})();

// --- 3 "Device" (Portal 02): through a window you see a pit; the chamber's portal takes you down
// into it, where the device (blue only) waits on its pedestal. Taking it moves the orange portal
// to the way out; fire your first portal on the pit's light panel and leave. 4 steps.
const device: Level = (() => {
  const out = exitWay("x", 14, 1, 0, 0);
  return {
    name: "Device",
    hint: "Take the device, then make your own way out",
    spawn: [-4, 1, 0],
    yaw: -Math.PI / 2,
    gun: 0,
    boxes: [
      ...room([-6, -0.25], [0, 4], [-3, 3], {}, ["e"]), // start room
      ...room([0, 8], [-4, 4], [-4, 4], {}, ["w", "s"]), // the pit
      // shared wall with a window into the pit
      ...cutWall("x", 0, 1, [-4, 4], [-4, 4], [[-2, 2, 1.5, 3.5, "hole"]]),
      glass(wall("x", 0, 1, [-2, 2], [1.5, 3.5])),
      ...cutWall("z", 4, -1, [-0.25, 8.25], [-4, 4], [[2, 6, -4, -2, "portal"]]),
      ...room([8.5, 14], [0, 3], [-3, 3], {}, ["e"]), // the way out
      ...cutWall("x", 14, -1, [-3, 3], [0, 3], [[-1, 1, 0, 2.5, "hole"]]),
      ...out.boxes,
    ],
    grills: [out.grill],
    exit: out.exit,
    things: [
      { kind: "portal", color: 0, spots: [{ p: [-3, 0.95, -3], n: [0, 0, 1] }] },
      {
        kind: "portal",
        color: 1,
        seq: ["got"],
        spots: [
          { p: [8, -3.05, 0], n: [-1, 0, 0] }, // in the pit
          { p: [8.5, 0.95, 0], n: [1, 0, 0] }, // the way out
        ],
      },
      { kind: "gun", p: [4, -4, 0], gives: 1 },
      { kind: "trigger", id: "got", box: { p: [4, -3, 0], s: [2, 2, 2] } },
    ],
  };
})();

// --- 4 "Gaps" (Portal 03): blue only, orange set by the chamber. Two pits you can't jump split
// the room into three floors; the chamberlock is in view from the start. Put blue across the
// first gap and walk through orange; orange follows you; put blue by the chamberlock and go.
// The pit walls take portals, so a fall is never a dead end. 3 steps.
const gaps: Level = (() => {
  const out = exitWay("x", 18, 1, 0, 0);
  const floor = (x0: number, x1: number) => slab(x0, x1, -4, 4, 0, true, 3);
  return {
    name: "Gaps",
    hint: "Your portal goes where you aim; the other is set for you",
    spawn: [2, 1, 0],
    yaw: -Math.PI / 2,
    gun: 1,
    boxes: [
      ...room([0, 18], [-3, 5], [-4, 4], {}, ["e", "n", "floor"]),
      floor(0, 4),
      floor(7, 11),
      floor(14, 18),
      slab(4, 7, -4, 4, -3, true),
      slab(11, 14, -4, 4, -3, true),
      // north wall: light over the second and third floors
      wall("z", -4, 1, [-0.25, 7], [-3, 5]),
      wall("z", -4, 1, [7, 11], [0, 5], true),
      wall("z", -4, 1, [11, 14], [-3, 5]),
      wall("z", -4, 1, [14, 18.25], [0, 5], true),
      ...cutWall("x", 18, -1, [-4, 4], [0, 5], [[-1, 1, 0, 2.5, "hole"]]),
      ...out.boxes,
    ],
    grills: [out.grill],
    exit: out.exit,
    things: [
      {
        kind: "portal",
        color: 1,
        seq: ["mid"],
        spots: [
          { p: [2, 0.95, -4], n: [0, 0, 1] },
          { p: [9, 0.95, 4], n: [0, 0, -1] },
        ],
      },
      { kind: "trigger", id: "mid", box: { p: [9, 1, 0], s: [4, 2, 8] } },
    ],
  };
})();

// --- 5 "Drop" (Portal 04): blue only. A cube lies at the bottom of a pit behind a glass rail;
// put blue on the pit floor under it and it falls out of the chamber's orange portal. Cube on
// button, exit. 4 steps.
const drop: Level = (() => {
  const out = exitWay("x", 6, 1, 3, 0, ["b"]);
  return {
    name: "Drop",
    hint: "A portal under something makes it fall",
    spawn: [0, 1, 4],
    yaw: 0,
    gun: 1,
    boxes: [
      ...room([-6, 6], [0, 5], [-6, 6], {}, ["e", "floor"]),
      ...cutWall("x", 6, -1, [-6, 6], [0, 5], [[2, 4, 0, 2.5, "hole"]]),
      // floor around the pit (x -2..2, z -6..-2)
      slab(-6.25, -2, -6.25, 6.25, 0, false, 3),
      slab(2, 6.25, -6.25, 6.25, 0, false, 3),
      slab(-2, 2, -2, 6.25, 0, false, 3),
      slab(-2, 2, -6, -2, -3, true), // pit floor
      wall("z", -6, 1, [-2, 2], [-3, 0]),
      glass(wall("x", -2, 1, [-6, -2], [0, 1.5])),
      glass(wall("x", 2, -1, [-6, -2], [0, 1.5])),
      ...out.boxes,
    ],
    grills: [out.grill],
    exit: out.exit,
    things: [
      { kind: "portal", color: 1, spots: [{ p: [-6, 0.95, 0], n: [1, 0, 0] }] },
      { kind: "cube", p: [0, -2.5, -4] },
      { kind: "button", id: "b", p: [3, 0, -1] },
      out.door!,
    ],
  };
})();

export const levels: Level[] = [wake, timer, device, gaps, drop];
