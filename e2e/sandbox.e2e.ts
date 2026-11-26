import { expect, test } from "@playwright/test";
import { CELL, aimAt, levelNo, play, start, state, walk } from "./bot";

declare const game: { use(): void; sim(n: number): void };
const near = (a: number[], x: number, z: number, r: number) =>
  Math.hypot(a[0]! - x * CELL, a[2]! - z * CELL) < r;

test("sandbox: cube on button opens the door", async ({ page }) => {
  const errors = await start(page, await levelNo(page, "Sandbox"));
  await walk(page, -3 * CELL, 1 * CELL, (s) => near(s.pos, -3, 1, 0.3));
  await aimAt(page, (await state(page)).cubes[0]!);
  await page.evaluate(() => game.use());
  expect((await state(page)).holding).toBe(true);
  await walk(page, 3 * CELL, 0, (s) => near(s.cubes[0]!, 3, 0, 0.3)); // the cube, held ahead, gets there first
  await page.evaluate(() => (game.sim(60), game.use()));
  const s = await play(page, (st) => st.doorOpen, 600);
  expect(s.signals.b).toBe(true);
  expect(errors).toEqual([]);
});
