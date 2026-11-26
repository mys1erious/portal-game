import { exitWay, room, cutWall, type Level } from "./level";
import { levels as a } from "./chambers/a";
import { levels as b } from "./chambers/b";
import { levels as c } from "./chambers/c";
import { levels as d } from "./chambers/d";
import { levels as e } from "./chambers/e";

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

// chambers/a: levels 1-5 (Portal 00-04), b: 6-10 (05-09), c: 11-15 (10-14), d: 16-20 (15-19),
// e: the escape. The sandbox (engine test room) comes last.
export const LEVELS: Level[] = [...a, ...b, ...c, ...d, ...e, sandbox];
