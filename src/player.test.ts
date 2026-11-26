import { beforeAll, expect, test } from "vitest";
import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";
import { GRAVITY, Player, U } from "./player";

// Source movement numbers, measured by running our player on a flat floor.
const STEP = 1 / 120;
let world: RAPIER.World;
beforeAll(async () => {
  await RAPIER.init();
});

function setup(): Player {
  world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
  world.createCollider(RAPIER.ColliderDesc.cuboid(50, 0.5, 50).setTranslation(0, -0.5, 0));
  world.step(); // builds the query structures the character controller reads
  const p = new Player(world, new THREE.Vector3(0, 0.7, 0));
  world.step();
  run(p, 60, { forward: 0, right: 0, jump: false });
  return p;
}
// like the game: a physics step after each move, so the controller sees where we are now
function run(p: Player, n: number, input: { forward: number; right: number; jump: boolean }) {
  for (let i = 0; i < n; i++) {
    p.step(STEP, input, () => true);
    world.step();
  }
}

test("walks at Half-Life 2's 190 units/s, reached in well under a second", () => {
  const p = setup();
  run(p, 60, { forward: 1, right: 0, jump: false });
  expect(Math.hypot(p.vel.x, p.vel.z) / U).toBeCloseTo(190, 0);
});

test("friction stops you within half a second", () => {
  const p = setup();
  run(p, 120, { forward: 1, right: 0, jump: false });
  run(p, 60, { forward: 0, right: 0, jump: false });
  expect(Math.hypot(p.vel.x, p.vel.z)).toBeLessThan(0.01);
});

test("a jump rises 21 units and needs a fresh press", () => {
  const p = setup();
  const y0 = p.position.y;
  let top = y0;
  for (let i = 0; i < 120; i++) {
    run(p, 1, { forward: 0, right: 0, jump: true }); // held the whole time
    top = Math.max(top, p.position.y);
  }
  expect((top - y0) / U).toBeGreaterThan(19);
  expect((top - y0) / U).toBeLessThan(23);
  expect(p.grounded).toBe(true); // held space: no second jump
});

test("in the air, holding forward from a standstill adds only 30 units/s", () => {
  const p = setup();
  run(p, 1, { forward: 0, right: 0, jump: true });
  run(p, 30, { forward: 1, right: 0, jump: false });
  expect(Math.hypot(p.vel.x, p.vel.z) / U).toBeCloseTo(30, 0);
});
