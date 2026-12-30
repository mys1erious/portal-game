import { expect, test, type Page } from "@playwright/test";
import {
  CELL,
  aimAt,
  levelNo,
  m,
  play,
  shootOk,
  start,
  state,
  stepsPerFrame,
  walk,
  type Input,
  type State,
} from "./bot";

declare const game: {
  use(): void;
  sim(n: number, input?: Input): void;
  placeEye(x: number, y: number, z: number): void;
};

// The escape (chambers/e.ts), played start to finish by the bot through the real game code.

const near = (p: number[], x: number, z: number, r = 0.3) =>
  Math.hypot(p[0]! - x * CELL, p[2]! - z * CELL) < r;
const use = (page: Page) => page.evaluate(() => game.use());
/** Walks to (x, z) in cells until there. */
const to = (page: Page, x: number, z: number, extra: Input = {}, r = 0.3) =>
  walk(page, x * CELL, z * CELL, (s) => near(s.pos, x, z, r), 6000, extra);
/** Walks toward (x, z) in cells until `done`. */
const toward = (page: Page, x: number, z: number, done: (s: State) => boolean) =>
  walk(page, x * CELL, z * CELL, done);
const placeEye = (page: Page, x: number, y: number, z: number) =>
  page.evaluate(([a, b, c]) => game.placeEye(a!, b!, c!), m(x, y, z));
const finished = async (page: Page, errors: string[]) => {
  const s = await state(page);
  expect(s.complete).toBe(true);
  expect(s.deaths).toBe(0);
  expect(errors).toEqual([]);
};
const pistonX = (s: State, i: number) => s.movers[i]![0]! / CELL;
const pistonY = (s: State, i: number) => s.movers[i]![1]! / CELL;

test("Breakout: off the ride, fling off the catwalk, time the pistons, ride the column", async ({
  page,
}) => {
  test.setTimeout(400_000);
  const errors = await start(page, await levelNo(page, "Breakout"));
  stepsPerFrame(6);
  await ride(page);
  await toward(page, -3, 13, (s) => s.pos[1]! > 8.3 * CELL && s.grounded); // off through the wall
  await to(page, 0, 4.5);
  await to(page, 0, 1);
  await to(page, 0.4, -6.5); // along the catwalk, to its edge
  await shootOk(page, 1, m(-4, 9.75, -8)); // high on the far wall
  await shootOk(page, 0, m(2.25, 2, -6.5)); // the island below
  await toward(page, 3, -6.5, (s) => !s.grounded); // step off, let go, fall in
  const flung = await play(page, (s) => s.grounded || s.deaths > 0, 1200);
  expect(flung.deaths).toBe(0);
  expect(flung.pos[1]).toBeGreaterThan(3.9 * CELL); // landed across the goo
  await to(page, 10, -9);
  // the two wall pistons: wait until one slams out and back in, then go
  await to(page, 10, -11.3);
  await play(page, (s) => pistonX(s, 0) > 9.5, 3000);
  await play(page, (s) => pistonX(s, 0) < 8.8, 3000);
  await to(page, 10, -15);
  await play(page, (s) => pistonX(s, 1) > 9.5, 3000);
  await play(page, (s) => pistonX(s, 1) < 8.8, 3000);
  await to(page, 10, -19.2);
  // the ceiling piston
  await play(page, (s) => pistonY(s, 2) < 5.5, 3000);
  await play(page, (s) => pistonY(s, 2) > 6.4, 3000);
  await to(page, 10, -23.3);
  // the column: wait for it at the bottom, step on, ride up, step off
  await play(page, (s) => pistonY(s, 3) > 6.9, 3000);
  await play(page, (s) => pistonY(s, 3) < 2.01, 3000);
  await to(page, 10, -25);
  await play(page, (s) => pistonY(s, 3) > 6.99, 3000);
  await to(page, 10, -30);
  await toward(page, 10, -38, (s) => s.complete);
  await finished(page, errors);
});

/** Breakout: opens the way out, steps on the platform and lets it carry you beside the wall. */
async function ride(page: Page) {
  await shootOk(page, 1, m(2.4, 9, 3.5)); // beside the door above the fire
  await to(page, -0.45, 21);
  await play(page, (s) => rideZ(s) < 15, 1200);
  await shootOk(page, 0, m(-1.5, 5, 13));
  await play(page, (s) => rideZ(s) < 13.6, 1200);
}
const rideZ = (s: State) => s.movers[4]![2]! / CELL;

test("Breakout: the ride ends in the fire, and starts again; the door is a checkpoint", async ({
  page,
}) => {
  await start(page, await levelNo(page, "Breakout"));
  stepsPerFrame(6);
  await to(page, -0.45, 21);
  let s = await play(page, (s) => s.deaths > 0, 2400);
  expect(near(s.pos, 1, 24.5, 1)).toBe(true);
  await play(page, (s) => rideZ(s) > 20.9, 60);
  // past the door you start at the door
  await placeEye(page, 0, 9.5, 4.5);
  await to(page, 0, 1);
  await toward(page, -3, -4, (s) => s.deaths > 1);
  s = await state(page);
  expect(near(s.pos, 0, 2, 1)).toBe(true);
});

test("Breakout: a piston crushes you", async ({ page }) => {
  await start(page, await levelNo(page, "Breakout"));
  stepsPerFrame(6);
  await placeEye(page, 10, 5, -19.2);
  await play(page, (s) => pistonY(s, 2) > 7.7, 3000);
  await to(page, 10, -21);
  await play(page, (s) => s.deaths > 0, 600);
});

test("Overrun: cube on the turret, crouch past the caged one, rocket into the glass", async ({
  page,
}) => {
  test.setTimeout(400_000);
  const errors = await start(page, await levelNo(page, "Overrun"));
  stepsPerFrame(6);
  // room 1: behind the crates, drop the cube on the turret through the ceiling
  await to(page, -1.5, 0);
  await shootOk(page, 0, m(2, 5, -10)); // the ceiling over the turret
  await shootOk(page, 1, m(-4, 0, -1.5)); // the floor behind the crates
  await aimAt(page, (await state(page)).cubes[0]!);
  await use(page);
  expect((await state(page)).holding).toBe(true);
  await to(page, -2.7, -1.5); // stops about 0.13 past: the cube then hangs ~0.75 m up, high enough to land on top
  await page.evaluate(() => game.sim(60)); // come to a stop
  // hold it just over the floor portal's centre (it hangs 1.5 m from the eye), let it settle, drop
  const eye = (await state(page)).eye;
  const [px, , pz] = m(-4, 0, -1.5) as [number, number, number];
  const across = Math.hypot(px - eye[0]!, pz - eye[2]!);
  await aimAt(page, [px, eye[1]! - Math.sqrt(1.5 ** 2 - across ** 2), pz]);
  await page.evaluate(() => game.sim(30));
  await use(page);
  await play(page, (s) => s.turrets[0] === false, 600);
  // room 2: crouch along the low wall, out of the caged turret's sight
  await to(page, 1, -4.5);
  await to(page, -2.4, -9.5);
  await to(page, -2.4, -29.3, { crouch: true });
  // room 3: hide behind the pillar, peek out for the high portal, then the low one
  await to(page, -2.4, -30.8);
  await to(page, -0.5, -30.8);
  await shootOk(page, 1, m(6, 5.25, -37.5));
  await to(page, -2.4, -30.8);
  await shootOk(page, 0, m(3, 1, -30));
  // stand in front of it until the turret fires, then step aside
  for (let i = 0; i < 3 && !(await state(page)).signals.glass; i++) {
    await to(page, 3, -30.7);
    await play(page, (s) => s.rockets === 0, 1200);
    await play(page, (s) => s.rockets > 0, 1200);
    await toward(page, 0, -31.5, (s) => s.pos[0]! < 1.8 * CELL);
    await play(page, (s) => s.rockets === 0, 1200);
  }
  expect((await state(page)).signals.glass).toBe(true);
  await play(page, (s) => s.doorOpen, 600);
  await to(page, -3, -42.5);
  await toward(page, -3, -50, (s) => s.complete);
  await finished(page, errors);
});

test("Overrun: a rocket hurts you", async ({ page }) => {
  await start(page, await levelNo(page, "Overrun"));
  stepsPerFrame(6);
  await placeEye(page, 0, 1, -37);
  await play(page, (s) => s.health < 60 || s.deaths > 0, 1200);
});
