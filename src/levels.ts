import { exitWay, room, cutWall, type Level } from "./level";

// The 20 test chambers plus the escape, in grid cells (see level.ts). Each follows what the
// matching Portal chamber teaches and how big a step it is, with a layout of our own.

const sandbox: Level = (() => {
  const out = exitWay("x", 8, 1, 0, 0, ["b"]);
  return {
    name: "Sandbox",
    hint: "Engine test room",
    spawn: [0, 1, 4],
    yaw: 0,
    boxes: [
      ...room([-8, 8], [0, 6], [-6, 6], { walls: true, floor: true }, ["e"]),
      ...cutWall("x", 8, -1, [-6, 6], [0, 6], [[-1, 1, 0, 2.5, "hole"]]),
      ...out.boxes,
    ],
    grills: [out.grill],
    exit: out.exit,
    things: [
      { kind: "cube", p: [-3, 0.5, 0] },
      { kind: "button", id: "b", p: [3, 0, 0] },
      out.door!,
    ],
  };
})();

export const LEVELS: Level[] = [sandbox];
