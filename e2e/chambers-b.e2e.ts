import { expect, test, type Page } from "@playwright/test";
import {
  CELL,
  aimAt,
  m,
  play,
  shootOk,
  start,
  state,
  stepsPerFrame,
  walk,
  type State,
} from "./bot";

declare const game: { use(): void; sim(n: number): void };

// Levels 6-10 (chambers/b.ts), played start to finish by the bot through the real game code.

/** The level's global number, looked up in the page (levels.ts needs a DOM, so not in Node). */
async function levelOf(page: Page, name: string): Promise<number> {
  await page.goto("/?bot");
  return page.evaluate(
    async ([url, n]) =>
      ((await import(url!)) as typeof import("../src/levels")).LEVELS.findIndex(
        (l) => l.name === n,
      ) + 1,
    ["/src/levels.ts", name],
  );
}
const near = (p: number[], x: number, z: number, r = 0.3) =>
  Math.hypot(p[0]! - x * CELL, p[2]! - z * CELL) < r;
const use = (page: Page) => page.evaluate(() => game.use());
const wait = (page: Page, n: number) => page.evaluate((k) => game.sim(k), n);
/** Walks to (x, z) in cells until there. */
const to = (page: Page, x: number, z: number, r = 0.3, max?: number) =>
  walk(page, x * CELL, z * CELL, (s) => near(s.pos, x, z, r), max);
/** Walks toward (x, z) in cells until `done`. */
const toward = (page: Page, x: number, z: number, done: (s: State) => boolean, max?: number) =>
  walk(page, x * CELL, z * CELL, done, max);
/** Picks up cube `i`, from where you stand. */
async function pickUp(page: Page, i = 0) {
  await aimAt(page, (await state(page)).cubes[i]!);
  await use(page);
  expect((await state(page)).holding).toBe(true);
}
/** Carries the held cube `i` onto the button at (x, z), coming from 2.5 cells north of it. */
async function place(page: Page, x: number, z: number, i = 0) {
  await to(page, x, z - 2.5);
  await toward(page, x, z, (s) => near(s.cubes[i]!, x, z, 0.25));
  await wait(page, 30);
  await use(page);
  await play(page, (s) => s.buttons.some((b) => b) && !s.holding, 240);
}
const finished = async (page: Page, errors: string[]) => {
  const s = await state(page);
  expect(s.complete).toBe(true);
  expect(s.deaths).toBe(0);
  expect(errors).toEqual([]);
};

test("Pair: the pit cube and the platform cube on their buttons", async ({ page }) => {
  const errors = await start(page, await levelOf(page, "Pair"));
  stepsPerFrame(6);
  // the pit: portal onto its back wall, walk in through orange on the west wall
  await to(page, -3, -2.2);
  await shootOk(page, 0, m(-3, -2.2, -6));
  await to(page, -4.5, 1.25);
  await toward(page, -7, 1.25, (s) => s.pos[1]! < -1 * CELL);
  await to(page, -2.3, -4.8);
  await pickUp(page);
  await to(page, -3, -5);
  await toward(page, -3, -7, (s) => s.pos[1]! > -0.5 * CELL); // back out through orange
  await place(page, 1.5, 4);
  expect((await state(page)).signals.b1).toBe(true);
  // the platform: portal on the wall behind it, then walk into orange again
  await to(page, 3, 1.5);
  await to(page, 3.5, 5);
  await shootOk(page, 0, m(4, 4.8, -6));
  await to(page, 3, 1.5);
  await to(page, -4.5, 1.25);
  await toward(page, -7, 1.25, (s) => s.pos[1]! > 3 * CELL);
  await play(page, (s) => s.grounded, 600);
  await to(page, 4, -4.4);
  await pickUp(page, 1);
  await toward(page, 4, 1, (s) => s.pos[1]! < 1.5 * CELL && s.grounded); // off the edge
  await place(page, 4, 4.5, 1);
  await play(page, (s) => s.doorOpen, 600);
  await to(page, 5.5, 3);
  await toward(page, 10, 3, (s) => s.complete);
  await finished(page, errors);
});

test("Spark: pellet through the portal into the catcher, lift up, out", async ({ page }) => {
  const errors = await start(page, await levelOf(page, "Spark"));
  stepsPerFrame(4);
  await shootOk(page, 0, m(5, 1, -3));
  await play(page, (s) => s.signals.c === true, 4000);
  await toward(page, 4, 4, (s) => s.pos[1]! > 4.4 * CELL, 4000);
  await toward(page, 9, 4, (s) => s.complete);
  await finished(page, errors);
});

test("Spark: the pellet kills", async ({ page }) => {
  await start(page, await levelOf(page, "Spark"));
  stepsPerFrame(4);
  await to(page, -3, -3);
  await play(page, (s) => s.deaths > 0, 2000);
});

test("Ferry: pellet starts the scaffold, drop onto it, ride to the door", async ({ page }) => {
  test.setTimeout(300_000);
  const errors = await start(page, await levelOf(page, "Ferry"));
  stepsPerFrame(6);
  await shootOk(page, 0, m(4, 5, 3)); // the scorched spot
  await play(page, (s) => s.signals.c === true, 4000);
  await shootOk(page, 0, m(-2, 0, 4)); // the floor panel; orange is on the ceiling now
  await to(page, -2, 5.9);
  // wait for the scaffold to come back under the ceiling portal, then crouch-walk in (slowly,
  // so you don't sail past it)
  await play(page, (s) => s.movers[0]![2]! < -4 * CELL, 4000);
  await play(page, (s) => s.movers[0]![2]! > -2.5 * CELL, 6000);
  await walk(page, -2 * CELL, 4 * CELL, (s) => s.pos[1]! > 4 * CELL, 2400, { crouch: true });
  await play(page, (s) => s.grounded && s.pos[1]! < 4 * CELL, 600);
  expect((await state(page)).pos[1]).toBeGreaterThan(3 * CELL); // on the scaffold, not the floor
  await play(page, (s) => s.movers[0]![2]! < -7.7 * CELL, 6000);
  await toward(page, 0, -16, (s) => s.complete);
  await finished(page, errors);
});

test("Mire: bounce the pellet in, ride over the goo, portal up to the exit", async ({ page }) => {
  test.setTimeout(300_000);
  const errors = await start(page, await levelOf(page, "Mire"));
  stepsPerFrame(6);
  await shootOk(page, 0, m(6, 5, 0)); // where the slanted pellet lands
  await play(page, (s) => s.signals.c === true, 4000);
  await to(page, -1.25, 2.7);
  await play(page, (s) => s.movers[0]![2]! < -2 * CELL, 4000);
  await play(page, (s) => s.movers[0]![2]! > 0.74 * CELL, 6000); // back at the start
  await to(page, -1.25, 0.75);
  await play(page, (s) => s.movers[0]![2]! < -8.7 * CELL, 6000);
  await to(page, -4, -8.75); // onto the ledge
  await shootOk(page, 0, m(-6, 1, -8.5));
  await toward(page, -7, -8.5, (s) => s.pos[1]! > 4 * CELL);
  await to(page, 4, -13);
  await toward(page, 4, -18, (s) => s.complete);
  await finished(page, errors);
});

test("Mire: the goo kills", async ({ page }) => {
  await start(page, await levelOf(page, "Mire"));
  stepsPerFrame(6);
  await toward(page, 3, -3, (s) => s.deaths > 0);
});

test("Sieve: around the grill with the cube, through the opening", async ({ page }) => {
  const errors = await start(page, await levelOf(page, "Sieve"));
  stepsPerFrame(6);
  await shootOk(page, 0, m(-3, 1, 6));
  await to(page, -1.8, 3);
  await pickUp(page);
  await toward(page, -3, 7, (s) => s.pos[1]! > 3 * CELL); // up through orange with the cube
  await play(page, (s) => s.grounded, 600);
  await use(page); // put it down to shoot
  await to(page, -3.5, 0.8);
  await shootOk(page, 0, m(6, 1, 0)); // through the opening onto the far wall
  await to(page, -3.5, 0);
  await pickUp(page);
  await toward(page, -7, 0, (s) => s.pos[0]! > 3 * CELL); // through orange to the far side
  await play(page, (s) => s.grounded, 600);
  await place(page, 4, 2);
  await play(page, (s) => s.doorOpen, 600);
  await to(page, 3, -4);
  await toward(page, 3, -10, (s) => s.complete);
  await finished(page, errors);
});

test("Sieve: the grill destroys the cube", async ({ page }) => {
  await start(page, await levelOf(page, "Sieve"));
  stepsPerFrame(6);
  await to(page, -1.8, 3);
  await pickUp(page);
  await to(page, -2, 4);
  await toward(page, 3, 4, (s) => s.dissolving);
});
