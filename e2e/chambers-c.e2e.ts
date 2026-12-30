import { expect, test, type Page } from "@playwright/test";
import {
  CELL,
  aimAt,
  levelNo,
  m,
  play,
  shoot,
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
  view(yaw: number, pitch: number): void;
};

const near = (a: number[], x: number, z: number, r = 0.3) =>
  Math.hypot(a[0]! - x * CELL, a[2]! - z * CELL) < r;
/** Walks to (x, z) in cells. */
const go = (page: Page, x: number, z: number, r = 0.3, extra: Input = {}) =>
  walk(page, x * CELL, z * CELL, (s) => near(s.pos, x, z, r), 2400, extra);

/**
 * Flies on with no input until `done`, braking (walking against the slide, as a player holds
 * back) once on the ground after a fling.
 */
async function fly(page: Page, done: (s: State) => boolean, maxSteps = 1200): Promise<State> {
  for (let n = 0; n < maxSteps; n += 4) {
    const s = await state(page);
    if (done(s)) return s;
    const speed = Math.hypot(s.vel[0]!, s.vel[2]!);
    const brake = s.grounded && speed > 0.3;
    const yaw = Math.atan2(s.vel[0]!, s.vel[2]!); // facing against the velocity
    await page.evaluate(
      ([b, a]) =>
        new Promise<void>((r) => {
          if (b) game.view(a as number, 0);
          game.sim(4, { forward: b ? 1 : 0 });
          requestAnimationFrame(() => r());
        }),
      [brake, yaw] as const,
    );
  }
  throw new Error(`fly did not finish: ${JSON.stringify(await state(page))}`);
}

const cells = (v: number[] | null) => String(v?.map((c) => +(c / CELL).toFixed(2)));
/** Fires portal `i` at `spot` (metres), reporting where the bot stood and what it hit if it fails. */
async function shootOk(page: Page, i: number, spot: number[]) {
  await aimAt(page, spot);
  const s = await state(page);
  const ok = await shoot(page, i, spot);
  expect(ok, `shot ${i} at ${cells(spot)} from ${cells(s.eye)} hit ${cells(s.aim)}`).toBe(true);
}

/** Steps off an edge toward (x, z): walks until falling, then lets go. */
async function stepOff(page: Page, x: number, z: number, done: (s: State) => boolean) {
  const y0 = (await state(page)).pos[1]!;
  // off the edge for real: airborne and dropping, not just sliding over the ledge's corner
  await walk(page, x * CELL, z * CELL, (s) => !s.grounded && s.pos[1]! < y0 - 0.15);
  return fly(page, done);
}

test("Leap (Portal 10): three fling sections to the exit", async ({ page }) => {
  test.setTimeout(300_000);
  stepsPerFrame(6);
  const errors = await start(page, await levelNo(page, "Leap"));
  // A: up the stair to the balcony, blue on the floor below, drop in, out onto the upper floor
  await go(page, 2.5, -2);
  await go(page, 8.5, -1.5);
  await shootOk(page, 0, m(8.5, 0, 1.2));
  let s = await stepOff(page, 8.5, 1, (st) => st.signals.a === true && st.grounded);
  // B: from the upper floor's edge into the pit floor, flung across the gap onto F2
  await go(page, 19.7, 0, 0.1);
  await shootOk(page, 0, m(22.9, -4, 0));
  s = await stepOff(page, 21, 0, (st) => st.signals.b === true && st.grounded);
  // C: three flings, each from a higher ledge
  await go(page, 31.2, -1.5);
  for (const [x, id, aim] of [
    [31.5, "c1", 1.1],
    [36.5, "c2", 1.6],
    [40.4, "end", 1.9], // the highest ledge: a longer fall carries you further out
  ] as const) {
    await go(page, x, -1.5, 0.3);
    await go(page, x, -0.2, 0.1); // close enough to the edge to see down past it
    await shootOk(page, 0, m(x, -4, aim)); // past the ledge edge, near enough to fall into
    s = await stepOff(page, x, 1.2, (st) =>
      id === "end" ? st.grounded && st.pos[0]! > 42 * CELL : st.signals[id] === true && st.grounded,
    );
  }
  await go(page, 50, 0);
  s = await play(page, (st) => st.complete, 600);
  expect(s.deaths).toBe(0);
  expect(errors).toEqual([]);
});

/** Looks at `spot` (cells) and presses E. */
async function useAt(page: Page, spot: number[]) {
  await aimAt(page, m(...spot));
  await page.evaluate(() => (game.use(), game.sim(1))); // the signal updates on the next step
}

/** Tick's opening: portal out of the start room, press the pedestal, run through its door. */
async function tickStart(page: Page) {
  await shootOk(page, 0, m(2, 0.5, -2));
  await walk(page, 2 * CELL, -2.5 * CELL, (s) => s.pos[0]! > 4.3 * CELL);
  await go(page, 6.5, -1.1, 0.25);
  await useAt(page, [6.5, 0.7, -2]);
  expect((await state(page)).signals.p1).toBe(true);
  await go(page, 11, 2, 0.4);
}

test("Tick (Portal 11): ticking door, pellet scaffold, both colours, the high door", async ({
  page,
}) => {
  test.setTimeout(300_000);
  stepsPerFrame(6);
  const errors = await start(page, await levelNo(page, "Tick"));
  await tickStart(page);
  let s = await go(page, 14, 2, 0.3);
  expect(s.signals.t1).toBe(true);
  // blue where the pellet hits; the chamber's orange faces the catcher
  await shootOk(page, 0, m(18, 2.5, 4));
  await play(page, (st) => st.caught, 2400);
  // ride the scaffold over the goo to the device
  await go(page, 14.5, 0, 0.3);
  await play(page, (st) => st.movers[0]![0]! < 16.05 * CELL, 2400);
  await go(page, 16, 0, 0.3);
  await play(page, (st) => st.movers[0]![0]! > 24.9 * CELL, 2400);
  s = await go(page, 30, -1.3, 0.3);
  expect(s.gun).toBe(2);
  // the high door: press, orange through it onto the far wall, blue by you, walk in
  await go(page, 26.7, 0.3, 0.25);
  await useAt(page, [27.5, 0.7, 1]);
  await play(page, (st) => st.doors[1] === true, 300);
  await shootOk(page, 1, m(38, 3.6, 0));
  await shootOk(page, 0, m(27.5, 0.5, 4));
  await walk(page, 27.5 * CELL, 4.5 * CELL, (st) => st.pos[0]! > 32.5 * CELL);
  await go(page, 35, -1);
  await go(page, 35, -6);
  s = await play(page, (st) => st.complete, 600);
  expect(s.deaths).toBe(0);
  expect(errors).toEqual([]);
});

test("Tick: the goo kills", async ({ page }) => {
  stepsPerFrame(6);
  await start(page, await levelNo(page, "Tick"));
  await tickStart(page);
  await walk(page, 18 * CELL, 0, (s) => s.deaths > 0);
});

test("Cascade (Portal 12): two flings down, cube on button, floor portal up to the exit", async ({
  page,
}) => {
  test.setTimeout(300_000);
  stepsPerFrame(6);
  const errors = await start(page, await levelNo(page, "Cascade"));
  // fling 1: orange high on the far wall, blue on the island below the ledge, step off
  await go(page, 2.5, 0);
  await go(page, 3.6, 0, 0.12);
  await shootOk(page, 1, m(17.5, 5.9, 0));
  await shootOk(page, 0, m(6.25, 0, 0));
  let s = await stepOff(page, 6, 0, (st) => st.grounded && st.pos[1]! > 4 * CELL);
  expect(s.pos[0]! / CELL).toBeGreaterThan(6.75);
  expect(s.pos[0]! / CELL).toBeLessThan(10.5);
  // fling 2: orange on the start ledge's face, blue on the island again, step off the other way
  await go(page, 7.5, 0, 0.3);
  await go(page, 7, 0, 0.12);
  await shootOk(page, 1, m(4, 7, 0));
  await shootOk(page, 0, m(5.4, 0, 0));
  s = await stepOff(page, 5, 0, (st) => st.grounded && st.pos[0]! > 13.5 * CELL);
  expect(s.pos[1]! / CELL).toBeLessThan(1);
  // the cube onto the button opens the exit
  await go(page, 15.8, -2.5, 0.3);
  await aimAt(page, (await state(page)).cubes[0]!);
  await page.evaluate(() => game.use());
  expect((await state(page)).holding).toBe(true);
  await walk(page, 14.5 * CELL, 2.5 * CELL, (st) => near(st.cubes[0]!, 14.5, 2.5, 0.3));
  await page.evaluate(() => (game.sim(30), game.use()));
  s = await play(page, (st) => st.doorOpen, 600);
  // a floor portal by the button, its pair on the wall above the exit ledge
  await go(page, 14, 0, 0.3);
  await shootOk(page, 0, m(14.5, 0, -2.2));
  await shootOk(page, 1, m(16.5, 5, 4));
  await walk(page, 14.5 * CELL, -2.2 * CELL, (st) => st.pos[1]! > 3 * CELL && st.grounded);
  await go(page, 17, 2.5);
  await go(page, 21.5, 2.5);
  s = await play(page, (st) => st.complete, 600);
  expect(s.deaths).toBe(0);
  expect(errors).toEqual([]);
});

test("Cascade: the goo kills", async ({ page }) => {
  stepsPerFrame(6);
  await start(page, await levelNo(page, "Cascade"));
  await walk(page, 6 * CELL, 3 * CELL, (s) => s.deaths > 0);
});

/** Picks up cube `i`, carries it until it is near (x, z) in cells, and drops it there. */
async function carryTo(page: Page, i: number, x: number, z: number) {
  await aimAt(page, (await state(page)).cubes[i]!);
  await page.evaluate(() => game.use());
  expect((await state(page)).holding).toBe(true);
  await walk(page, x * CELL, z * CELL, (st) => near(st.cubes[i]!, x, z, 0.3));
  await page.evaluate(() => (game.sim(30), game.use()));
}

test("Courier (Portal 13): upper button, pellet circuit, onto the scaffold from above, two buttons", async ({
  page,
}) => {
  test.setTimeout(300_000);
  stepsPerFrame(6);
  const errors = await start(page, await levelNo(page, "Courier"));
  // the upper room: cube on button opens the way down
  await go(page, 2.2, -1.5, 0.3);
  await carryTo(page, 0, 5.5, 1.5);
  await play(page, (st) => st.doors[0] === true, 300);
  await go(page, 7, 0);
  await go(page, 9.5, 0);
  await stepOff(page, 11, 0, (st) => st.grounded && st.pos[1]! < 1 * CELL);
  // the pellet circuit starts the scaffold
  await go(page, 12, 0, 0.3);
  await shootOk(page, 0, m(30, 2, -4));
  await shootOk(page, 1, m(18.5, 3, 6));
  await play(page, (st) => st.caught, 2400);
  // floor portal beside you, its pair in the low ceiling over the scaffold's far end
  await go(page, 14, -1.3, 0.2);
  await shootOk(page, 0, m(14, 0, -4));
  await shootOk(page, 1, m(26.9, 6, -5));
  await play(page, (st) => st.movers[0]![0]! > 27.95 * CELL, 2400);
  let s = await walk(page, 14 * CELL, -4.5 * CELL, (st) => st.pos[0]! > 20 * CELL);
  s = await fly(page, (st) => st.grounded);
  expect(s.pos[1]! / CELL).toBeGreaterThan(2);
  // take the cube; blue on the white wall back by the buttons, orange on the wall beside you
  // (portals first: a held cube would catch the shots)
  await shootOk(page, 0, m(8, 0.5, 3.5));
  await shootOk(page, 1, [s.pos[0]!, m(3)[0]!, m(-6)[0]!]);
  await aimAt(page, (await state(page)).cubes[1]!);
  await page.evaluate(() => game.use());
  expect((await state(page)).holding).toBe(true);
  await walk(page, s.pos[0]!, -7 * CELL, (st) => st.pos[0]! < 10 * CELL);
  await fly(page, (st) => st.grounded);
  // the cube on one button, you on the other; shoot through the open door, then step off
  await walk(page, 10 * CELL, 4 * CELL, (st) => near(st.cubes[1]!, 10, 4, 0.3));
  await page.evaluate(() => (game.sim(30), game.use()));
  await go(page, 13.5, 4, 0.2);
  await play(page, (st) => st.doors[1] === true, 300);
  await shootOk(page, 1, m(11.2, 0.5, 10));
  await shootOk(page, 0, m(8, 0.5, 3.5));
  await walk(page, 7.5 * CELL, 3.5 * CELL, (st) => st.pos[2]! > 6.3 * CELL);
  await go(page, 12, 8);
  await go(page, 20, 8);
  s = await play(page, (st) => st.complete, 600);
  expect(s.deaths).toBe(0);
  expect(errors).toEqual([]);
});

test("Courier: the goo kills", async ({ page }) => {
  stepsPerFrame(6);
  await start(page, await levelNo(page, "Courier"));
  await go(page, 2.2, -1.5, 0.3);
  await carryTo(page, 0, 5.5, 1.5);
  await go(page, 7, 0);
  await go(page, 9.5, 0);
  await stepOff(page, 11, 0, (st) => st.grounded);
  await walk(page, 20 * CELL, 0, (st) => st.deaths > 0);
});

test("Ascent (Portal 14): passing platforms, cube upstairs, button, pellet lift", async ({
  page,
}) => {
  test.setTimeout(300_000);
  stepsPerFrame(6);
  const errors = await start(page, await levelNo(page, "Ascent"));
  const top = (st: State, i: number) => st.movers[i]![1]! / CELL + 0.125;
  // across the goo on the platforms: step over as each passes the next
  await go(page, 2.6, 0, 0.2);
  await play(page, (st) => top(st, 0) < 0.05, 2400);
  await go(page, 4.5, 0);
  await play(page, (st) => top(st, 0) > 1.95, 2400);
  await go(page, 7, 0);
  await play(page, (st) => top(st, 1) > 1.95, 2400);
  await go(page, 9.5, 0);
  await play(page, (st) => top(st, 2) > 2.95, 2400);
  let s = await go(page, 12.5, 0);
  expect(s.pos[1]! / CELL).toBeGreaterThan(3);
  // the cube up on its shelf: in by the wall, out above it; then down to the button room
  await go(page, 13.5, -1.5, 0.3);
  await shootOk(page, 1, m(17, 6, 3));
  await shootOk(page, 0, m(14, 4, -3));
  await walk(page, 14 * CELL, -4 * CELL, (st) => st.pos[1]! > 5.3 * CELL && st.grounded);
  await carryTo(page, 0, 22, -1.5);
  await play(page, (st) => st.doors[0] === true, 300);
  // the pellet: blue where it hits, orange high above the door, facing the catcher
  await go(page, 25, 0);
  await go(page, 28, 0);
  await shootOk(page, 0, m(29, 2, 3));
  await shootOk(page, 1, m(26, 3.3, 2.1));
  await play(page, (st) => st.caught, 2400);
  // onto the lift, up, out
  await go(page, 34.75, 0, 0.3);
  await play(page, (st) => top(st, 3) > 4.95, 1200);
  await go(page, 40, 0);
  s = await play(page, (st) => st.complete, 600);
  expect(s.deaths).toBe(0);
  expect(errors).toEqual([]);
});

test("Ascent: the goo kills", async ({ page }) => {
  stepsPerFrame(6);
  await start(page, await levelNo(page, "Ascent"));
  await walk(page, 4.5 * CELL, 2.5 * CELL, (s) => s.deaths > 0);
});
