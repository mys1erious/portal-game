import { expect, test, type Page } from "@playwright/test";
import { CELL, aimAt, levelNo, m, play, shootOk, start, state, stepsPerFrame, walk } from "./bot";
import type { State } from "./bot";

// The key hints fire where and when Portal's maps fire them (see src/hints.ts).
declare const game: { use(): void };

const near = (a: number[], x: number, z: number, r = 0.3) =>
  Math.hypot(a[0]! - x * CELL, a[2]! - z * CELL) < r;
const to = (page: Page, x: number, z: number, done: (s: State) => boolean) =>
  walk(page, x * CELL, z * CELL, done);
const text = (page: Page) => page.locator("#keyhint.on").textContent();

test("Wake: move at 16 s, jump at 26 s, pick-up by the cube until you take it", async ({
  page,
}) => {
  test.setTimeout(400_000); // 36 s of game time on a software GPU
  stepsPerFrame(6);
  const errors = await start(page, await levelNo(page, "Wake"));
  await expect(play(page, (s) => s.hint !== null, 15.5 * 120)).rejects.toThrow(); // nothing yet
  await play(page, (s) => s.hint === "move", 120);
  expect(await text(page)).toContain("Move");
  await play(page, (s) => s.hint === "jump", 10 * 120 + 12);
  await play(page, (s) => s.hint === null, 10 * 120 + 12); // faded
  await to(page, -5, 0, (s) => s.pos[0]! > -0.5 * CELL);
  await to(page, 4, -1.8, (s) => s.hint === "use");
  expect(await text(page)).toContain("Pick up");
  await to(page, 4, -1.8, (s) => near(s.pos, 4, -1.8));
  await aimAt(page, (await state(page)).cubes[0]!);
  await page.evaluate(() => game.use());
  await play(page, (s) => s.hint === null, 12);
  await to(page, 6, 2, (s) => s.hint === "drop");
  await page.evaluate(() => game.use());
  await play(page, (s) => s.hint === null, 12);
  expect(errors).toEqual([]);
});

test("Device: the blue-portal hint after taking the device, gone once you place one", async ({
  page,
}) => {
  stepsPerFrame(6);
  const errors = await start(page, await levelNo(page, "Device"));
  await to(page, -3, -1, (s) => near(s.pos, -3, -1));
  await to(page, -3, -5, (s) => s.pos[1]! < -1 * CELL);
  await to(page, 4, 0, (s) => s.gun === 1);
  await play(page, (s) => s.hint === "blue", 0.6 * 120);
  expect(await text(page)).toContain("Open the blue portal");
  await shootOk(page, 0, m(4, -3, 4));
  await play(page, (s) => s.hint === null, 120);
  expect(errors).toEqual([]);
});
