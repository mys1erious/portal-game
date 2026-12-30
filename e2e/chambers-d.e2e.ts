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
  fire(i: number): boolean;
  sim(n: number, input?: Input): void;
  view(yaw: number, pitch: number): void;
  placeEye(x: number, y: number, z: number): void;
};

// Levels 16-20 (Portal 15-19). Found by name: importing src/levels in Node needs a DOM.

/** Within r metres of cell (x, z), on the ground plane. */
const near = (a: number[], x: number, z: number, r = 0.3) =>
  Math.hypot(a[0]! - x * CELL, a[2]! - z * CELL) < r;
const at = (s: State, x: number, z: number, r = 0.3) => near(s.pos, x, z, r);
const y = (s: State) => s.pos[1]! / CELL; // capsule centre height, cells
const feet = (s: State) => y(s) - (s.crouching ? 0.28 : 0.56);

const to = (page: Page, x: number, z: number, done?: (s: State) => boolean, max?: number) =>
  walk(page, x * CELL, z * CELL, done ?? ((s) => at(s, x, z)), max);
const hop = (page: Page, x: number, z: number, done: (s: State) => boolean) =>
  walk(page, x * CELL, z * CELL, done, 2400, { jump: true });
const crouch = (page: Page, on: boolean) => page.evaluate((c) => game.sim(1, { crouch: c }), on);

/** Jumps toward (x, z), tucks the legs in the air (Source's crouch-jump), stands up on landing. */
async function crouchJump(page: Page, x: number, z: number) {
  await walk(page, x * CELL, z * CELL, (s) => !s.grounded, 60, { jump: true });
  await walk(page, x * CELL, z * CELL, (s) => s.grounded, 240, { jump: true, crouch: true });
  await walk(page, x * CELL, z * CELL, (s) => !s.crouching, 120, { crouch: false });
}
const use = (page: Page) => page.evaluate(() => game.use());

/** Picks up whatever is at `p` (metres); expects to be holding it after. */
async function pickUp(page: Page, p: number[]) {
  await aimAt(page, p);
  await use(page);
  expect((await state(page)).holding).toBe(true);
}

/** Presses the pedestal standing at cell (x, top, z). */
async function press(page: Page, x: number, top: number, z: number) {
  await aimAt(page, m(x, top + 0.6, z));
  await use(page);
}

async function finish(page: Page, errors: string[]) {
  const s = await state(page);
  expect(s.complete).toBe(true);
  expect(s.deaths).toBe(0);
  expect(errors).toEqual([]);
}

test("Rush: a double fling over the glass, re-portal past the grill, two pellets, rush, ride", async ({
  page,
}) => {
  test.setTimeout(600_000);
  stepsPerFrame(6);
  const errors = await start(page, await levelNo(page, "Rush"));
  // A: one fling lands short of the glass
  await fling(page);
  let s = await play(page, (s) => s.grounded, 900);
  expect(s.pos[0]! / CELL).toBeGreaterThan(6);
  expect(s.pos[0]! / CELL).toBeLessThan(11.5);
  // back up through the wall portal, and this time open the floor again on the way down
  await shootOk(page, 0, m(4.8, 0, 0));
  await to(page, 4.8, 0, (s) => s.pos[0]! < 3 * CELL && s.grounded);
  await fling(page);
  s = await play(page, (s) => s.pos[0]! > 3 * CELL, 240);
  const [px, py, pz] = s.pos as [number, number, number];
  const t = (s.vel[1]! + Math.sqrt(s.vel[1]! ** 2 + 2 * 11.43 * py)) / 11.43; // until you are down
  await aimAt(page, [px + s.vel[0]! * t, 0, pz + s.vel[2]! * t]);
  expect(await page.evaluate(() => game.fire(0))).toBe(true);
  // over the glass onto the ledge; the grill in the flight clears both portals
  s = await play(page, (s) => s.pos[0]! > 13 * CELL && s.grounded, 900);
  expect(feet(s)).toBeGreaterThan(2.9);
  expect(s.portals).toEqual([null, null]);
  // as if you had landed short: the two panels on this side lead up too
  await to(page, 14, 1, (s) => s.grounded && feet(s) < 0.1);
  await to(page, 13.4, 1);
  await shootOk(page, 0, m(14, 1, -4));
  await shootOk(page, 1, m(18, 6.4, -2.5));
  await to(page, 14, -5, (s) => y(s) > 2.5);
  await to(page, 17, 2);
  await to(page, 23, 2);
  // B: pellet one feeds the lift, pellet two the ceiling catcher
  await to(page, 27, 0);
  await shootOk(page, 0, m(24, 5.5, 8));
  await shootOk(page, 1, m(33, 5.5, -2));
  await play(page, (s) => s.signals.c1 === true, 2400);
  await shootOk(page, 0, m(21, 8.5, 0));
  await shootOk(page, 1, m(26, 3, 3));
  await play(page, (s) => s.signals.c2 === true, 2400);
  await to(page, 28, 1);
  await to(page, 28, 5);
  await play(page, (s) => s.movers[0]![1]! > 6.8 * CELL, 900);
  await to(page, 30.5, 6, (s) => at(s, 30.5, 6) && feet(s) > 6.5);
  await press(page, 31.5, 7, 6);
  // the switch ticks: down off the balcony and out through the door
  await to(page, 27, 7.5, (s) => s.pos[0]! < 28.6 * CELL);
  await to(page, 27, 9.5, (s) => s.pos[2]! > 9 * CELL);
  // C: wait for the scaffold, ride it through both doorways, then the lift
  await play(page, (s) => s.movers[1]![2]! < 12.1 * CELL, 4800);
  await to(page, 27, 12);
  await play(page, (s) => s.movers[1]![2]! > 24.9 * CELL, 3000);
  await to(page, 27, 26.5);
  await to(page, 27, 28);
  await play(page, (s) => s.movers[2]![1]! > 6.8 * CELL, 900);
  s = await to(page, 27, 33, (s) => s.complete);
  await finish(page, errors);
});

/** Rush: off the start ledge into the floor portal, out of the wall behind it. */
async function fling(page: Page) {
  await to(page, 1.5, 0);
  await shootOk(page, 1, m(0, 4, 0));
  await to(page, 3.5, 0, (s) => s.pos[0]! > 2.75 * CELL); // the edge, to see the floor below
  await shootOk(page, 0, m(4.8, 0, 0));
  await to(page, 5, 0, (s) => s.pos[0]! > 3.05 * CELL && !s.grounded); // off the edge
  await play(page, (s) => s.pos[0]! < 2 * CELL, 400);
}

/** Faces cell (x, z) from where you stand and lets go of what you carry; waits for `wait`. */
async function dropAt(page: Page, x: number, z: number, wait: (s: State) => boolean) {
  // a held thing floats 1.5 m from the eye: look down at it so it hangs right over (x, z)
  await page.evaluate(() => game.sim(40)); // stand still first
  const e = (await state(page)).eye;
  const d = Math.hypot(x * CELL - e[0]!, z * CELL - e[2]!);
  await aimAt(page, [x * CELL, e[1]! - Math.sqrt(Math.max(0, 2.25 - d * d)), z * CELL]);
  await page.evaluate(() => game.sim(60));
  await use(page);
  return play(page, wait, 900);
}

test("Gauntlet: cube from the ceiling, turret from behind, cover, two from behind", async ({
  page,
}) => {
  test.setTimeout(600_000);
  stepsPerFrame(6);
  const errors = await start(page, await levelNo(page, "Gauntlet"));
  // 1: through the window, floor portal on our side, ceiling portal over the turret
  await shootOk(page, 0, m(2.5, 0, 2));
  await shootOk(page, 1, m(9.5, 6, 0));
  await to(page, 1, -1.9);
  await pickUp(page, (await state(page)).cubes[0]!);
  await to(page, 2.5, 0.9);
  await dropAt(page, 2.5, 2, (s) => !s.turrets[0]);
  await shootOk(page, 1, m(7, 6, 3)); // a second ceiling panel, clear of the turret
  await to(page, 2.5, 2, (s) => s.pos[0]! > 5.5 * CELL);
  await play(page, (s) => s.grounded, 600);
  await to(page, 9.3, 3.3);
  await pickUp(page, (await state(page)).cubes[1]!);
  await to(page, 11.3, 1.5);
  await to(page, 11, -1.5);
  await to(page, 10, -3, (s) => near(s.cubes[1]!, 10, -3));
  await dropAt(page, 10, -3, (s) => s.doors[0] === true);
  await to(page, 11.3, 3);
  await to(page, 16, 3);
  // 2: portal onto the wall behind the turret, pick it up, drop it in the goo
  await to(page, 17.5, 4.5);
  await shootOk(page, 0, m(15, 1, -1.5));
  await shootOk(page, 1, m(17, 1, 7));
  await to(page, 17, 8, (s) => s.pos[2]! < 0);
  await to(page, 16.4, -1.5);
  await pickUp(page, m(18, 0.45, -1.5));
  await to(page, 16.4, -0.4, (s) => s.pos[2]! > -0.5 * CELL);
  await dropAt(page, 16.4, 1, (s) => !s.turrets[1]);
  await to(page, 22, -3);
  await to(page, 22, -6);
  // 3: along behind the cover, past the caged turret
  await to(page, 22, -9);
  await to(page, 22, -19);
  await to(page, 21.5, -21);
  // 4: from the alcove, portal in behind the pair by the door
  await to(page, 21.5, -24);
  await to(page, 22, -25);
  await shootOk(page, 1, m(19.5, 1, -24.5));
  await shootOk(page, 0, m(21.5, 3.5, -35));
  await to(page, 18.5, -24.5, (s) => s.pos[2]! < -30 * CELL);
  await play(page, (s) => s.grounded, 600);
  for (const [x, k] of [
    [23, 3],
    [26, 4],
  ] as const) {
    await to(page, x, -33);
    await pickUp(page, m(x, 0.45, -31.5));
    await to(page, x, -30.3, (s) => s.pos[2]! > -30.4 * CELL);
    await dropAt(page, x, -29, (s) => !s.turrets[k]);
  }
  // back for the alcove's cube, and through again with it
  await to(page, 26, -32);
  await shootOk(page, 0, m(29.5, 1, -33));
  await to(page, 30.5, -33, (s) => s.pos[2]! > -27 * CELL);
  await to(page, 26.3, -24.5);
  await pickUp(page, (await state(page)).cubes[2]!);
  await to(page, 18.5, -24.5, (s) => s.pos[2]! < -30 * CELL);
  await to(page, 27.5, -33.5, (s) => near(s.cubes[2]!, 27.5, -33.5));
  await dropAt(page, 27.5, -33.5, (s) => s.doorOpen);
  await to(page, 24.5, -34);
  await to(page, 24.5, -39, (s) => s.complete);
  await finish(page, errors);
});

test("Keeper: climb on the cube, shield with it, lifts, button room, incinerator", async ({
  page,
}) => {
  test.setTimeout(600_000);
  stepsPerFrame(6);
  const errors = await start(page, await levelNo(page, "Keeper"));
  const cube = async () => (await state(page)).cubes[0]!;
  await pickUp(page, await cube());
  // 1: put it under the hall's mouth, climb up on it, pick it up again from above
  await to(page, 4.6, 0);
  await dropAt(page, 5.9, 0, () => true);
  await page.evaluate(() => game.sim(60));
  await to(page, 3.6, 0);
  await to(page, 7, 0, (s) => s.pos[0]! > 4.8 * CELL); // a run-up
  await crouchJump(page, 7, 0); // onto the cube
  expect(feet(await state(page))).toBeGreaterThan(0.35);
  await crouchJump(page, 7, 0); // into the hall
  expect(feet(await state(page))).toBeGreaterThan(0.7);
  // creep back to the edge of the step to see the cube below past it
  await walk(page, 5 * CELL, 0, (s) => s.pos[0]! < 6.12 * CELL, 600, { crouch: true });
  await page.evaluate(() => game.sim(30));
  const c = await cube();
  await pickUp(page, [c[0]! + 0.1 * CELL, c[1]! + 0.15 * CELL, c[2]!]);
  await crouch(page, false);
  // the pellet comes down the hall: hold the cube still in front and let it bounce off
  const px = (s: State) => s.pellets[0]?.[0] ?? 99;
  await to(page, 10, 0);
  await page.evaluate(() => game.view(-Math.PI / 2, 0));
  let last = 99;
  await play(
    page,
    (s) => {
      const back = px(s) > last; // bounced off the cube, heading away
      last = px(s);
      return back;
    },
    2400,
  );
  expect((await state(page)).deaths).toBe(0);
  await to(page, 16.5, 0, (s) => s.pos[0]! > 16.3 * CELL);
  await play(page, (s) => (s.pellets[0]?.[0] ?? 0) > 22 * CELL, 2400);
  await to(page, 18, -2.5);
  expect((await state(page)).deaths).toBe(0);
  // 2: out of its way, the pellet flies on to its catcher at the start; up the three lifts
  await play(page, (s) => s.signals.cA === true, 3000);
  for (const [k, x] of [
    [0, 18],
    [1, 20],
    [2, 22],
  ] as const) {
    await to(page, x, 3);
    await page.evaluate(() => game.view(Math.PI, 0)); // cube out over the floor, clear of the next lift
    await play(page, (s) => s.movers[k]![1]! > (2.6 + 2 * k) * CELL, 900);
    expect((await state(page)).holding).toBe(true);
  }
  await to(page, 24.5, 3.5);
  await to(page, 27.5, 3.5, (s) => s.pos[0]! > 26.5 * CELL && feet(s) < 1);
  // 3: the button room: cube on the button wakes the second pellet
  await to(page, 29, -1, (s) => near(s.cubes[0]!, 29, -1));
  await dropAt(page, 29, -1, (s) => s.signals.bB === true);
  await to(page, 30, 2.5);
  await shootOk(page, 0, m(28, 3.75, -3));
  await shootOk(page, 1, m(32, 3.75, 1));
  await play(page, (s) => s.signals.cB === true, 2400);
  await to(page, 29, 0.3);
  await pickUp(page, await cube());
  // 4: through the door to the incinerator: burn the cube
  await to(page, 33, 3.5);
  await to(page, 36, 3.5);
  await to(page, 36.6, -1);
  await dropAt(page, 38, -1, (s) => s.signals.inc === true);
  await to(page, 36.5, 2);
  await to(page, 41.5, 3.5);
  await to(page, 45.5, 3.5, (s) => s.complete);
  await finish(page, errors);
});

test("Keeper: without the cube, the hall's pellet kills you", async ({ page }) => {
  stepsPerFrame(6);
  const errors = await start(page, await levelNo(page, "Keeper"));
  await page.evaluate(([x, y, z]) => game.placeEye(x!, y!, z!), m(8, 1.75, 0));
  await play(page, (s) => s.deaths > 0, 1500);
  expect(errors).toEqual([]);
});

test("Summit: fling over goo, four turrets felled by the pellet, scaffold, cube back", async ({
  page,
}) => {
  test.setTimeout(900_000); // the longest chamber, on a software GPU
  stepsPerFrame(6);
  const errors = await start(page, await levelNo(page, "Summit"));
  // A: fling over the goo, then the timed switch into the booth
  await shootOk(page, 1, m(0, 9.5, 0));
  await to(page, 3.5, 0, (s) => s.pos[0]! > 2.75 * CELL);
  await shootOk(page, 0, m(5.3, 0, 0));
  await to(page, 5, 0, (s) => s.pos[0]! > 3.05 * CELL && !s.grounded); // off the edge
  await play(page, (s) => s.pos[0]! > 15 * CELL && s.grounded, 900);
  await to(page, 17, -1.2);
  await press(page, 18, 0, -2);
  await to(page, 19, 2);
  await to(page, 24, 2);
  // B: the pellet, through the window, down onto each turret, then into the catcher
  await to(page, 24, 0);
  await shootOk(page, 0, m(25, 3.5, 6));
  for (const [x, z, k] of [
    [30, -3, 0],
    [30, 3, 1],
    [34, -3, 2],
    [34, 3, 3],
  ] as const) {
    await shootOk(page, 1, m(x, 6, z));
    await play(page, (s) => !s.turrets[k], 3000);
  }
  await shootOk(page, 1, m(34, 6, 0));
  await play(page, (s) => s.signals.cC === true, 3000);
  expect((await state(page)).health).toBe(100);
  // C: through the booth door, over the goo on the scaffold, the cube, and back
  await to(page, 26, 5.25);
  await to(page, 29, 5.25);
  await to(page, 33, 5);
  await play(page, (s) => s.movers[0]![2]! < 7.3 * CELL, 3000);
  await to(page, 33, 7.25);
  await play(page, (s) => s.movers[0]![2]! > 15.7 * CELL, 1800);
  await to(page, 33, 18.5);
  await to(page, 33, 19.2);
  await pickUp(page, (await state(page)).cubes[0]!);
  await to(page, 33, 17.3);
  await play(page, (s) => s.movers[0]![2]! > 15.7 * CELL, 3000);
  await to(page, 33, 15.75);
  await play(page, (s) => s.movers[0]![2]! < 7.3 * CELL, 1800);
  await to(page, 33, 5);
  await to(page, 36, 4);
  await to(page, 36, -1.5, (s) => near(s.cubes[0]!, 36, -1.5));
  await dropAt(page, 36, -1.5, (s) => s.doors[2] === true);
  await to(page, 36, -7);
  await to(page, 36, -10.5, (s) => s.complete);
  await finish(page, errors);
});

test("Summit: walk out among the turrets and they shoot you", async ({ page }) => {
  stepsPerFrame(6);
  const errors = await start(page, await levelNo(page, "Summit"));
  await page.evaluate(([x, y, z]) => game.placeEye(x!, y!, z!), m(28, 1, 0));
  await play(page, (s) => s.deaths > 0, 600);
  expect(errors).toEqual([]);
});

/** Waits until the first mover (the scaffold) is past `x` cells, going `dir`. */
const scaffold = (page: Page, x: number, dir: 1 | -1, max = 4000) =>
  play(page, (s) => dir * (s.movers[0]![0]! - x * CELL) > 0, max);

test("Last: pellet, ride, duck, hop to the switch, portals on the move, jump to the exit", async ({
  page,
}) => {
  test.setTimeout(600_000);
  stepsPerFrame(6);
  const errors = await start(page, await levelNo(page, "Last"));
  await shootOk(page, 0, m(2, 2.5, 8));
  await shootOk(page, 1, m(6, 2.5, -8));
  await play(page, (s) => s.signals.c === true, 2400);
  // it set off at once: wait for it to come back, then ride out, ducking under the pipe
  await scaffold(page, 24.99, 1);
  await scaffold(page, 5.05, -1);
  await to(page, 5, 0);
  expect((await state(page)).deaths).toBe(0);
  await scaffold(page, 10, 1);
  await crouch(page, true);
  await scaffold(page, 13.5, 1);
  await crouch(page, false);
  await scaffold(page, 24.99, 1);
  // hop to the corner platform, press the switch, hop back while it waits
  await hop(page, 25, -3, (s) => s.pos[2]! < -2 * CELL && s.grounded);
  await press(page, 25, 0, -4);
  await hop(page, 25, 0.2, (s) => s.pos[2]! > -0.5 * CELL && s.grounded);
  // ride back: orange on the ledge's back wall, duck, blue on the fin, step into it
  await scaffold(page, 22.5, -1);
  await shootOk(page, 1, m(17.5, 8, 8));
  await scaffold(page, 13.5, -1);
  await crouch(page, true);
  await scaffold(page, 11.2, -1);
  await crouch(page, false);
  await shootOk(page, 0, m(9, 1, 1.25));
  await scaffold(page, 10.4, -1);
  await to(page, 9, 1.6, (s) => y(s) > 4);
  await play(page, (s) => s.grounded, 600);
  await to(page, 18, 6.5);
  await to(page, 14, 6.5, (s) => s.pos[0]! < 16.2 * CELL); // a run-up, jump at the edge
  await hop(page, 14, 6.5, (s) => s.pos[0]! < 15 * CELL && s.grounded);
  await to(page, 13, 7.3);
  await to(page, 13, 12, (s) => s.complete);
  await finish(page, errors);
});

test("Last: stand tall under the pipe and it kills you", async ({ page }) => {
  test.setTimeout(300_000);
  stepsPerFrame(6);
  const errors = await start(page, await levelNo(page, "Last"));
  await shootOk(page, 0, m(2, 2.5, 8));
  await shootOk(page, 1, m(6, 2.5, -8));
  await play(page, (s) => s.signals.c === true, 2400);
  await scaffold(page, 24.99, 1);
  await scaffold(page, 5.05, -1);
  await to(page, 5, 0);
  await play(page, (s) => s.deaths > 0, 2400);
  expect(errors).toEqual([]);
});

test("Rush: off the dock, the goo kills", async ({ page }) => {
  stepsPerFrame(6);
  const errors = await start(page, await levelNo(page, "Rush"));
  await page.evaluate(([x, y, z]) => game.placeEye(x!, y!, z!), m(27, 4, 10));
  await to(page, 27, 14, (s) => s.deaths > 0);
  expect(errors).toEqual([]);
});

test("Gauntlet: the caged turret shoots you out from behind the cover", async ({ page }) => {
  stepsPerFrame(6);
  const errors = await start(page, await levelNo(page, "Gauntlet"));
  await page.evaluate(([x, y, z]) => game.placeEye(x!, y!, z!), m(26.5, 1, -12));
  await play(page, (s) => s.deaths > 0, 600);
  expect(errors).toEqual([]);
});
