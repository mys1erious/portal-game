import { expect, test } from "@playwright/test";
import { aimAt, play, shootOk, start, state, walk } from "./bot";

declare const game: {
  sim(steps: number, input?: { forward?: number }): void;
  placeEye(x: number, y: number, z: number): void;
  placeCube(x: number, y: number, z: number): void;
  fire(i: number): boolean;
};

test("reticle halves fill only where that portal would open", async ({ page }) => {
  const errors = await start(page);
  await aimAt(page, [-2, 2, -8]); // light north panel
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  ); // drawn
  expect((await state(page)).reticle).toEqual([true, true]);
  await page.screenshot({ path: "test-results/m-reticle-can.png" });
  await aimAt(page, [2, 2, -8]); // grey north panel
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  ); // drawn
  expect((await state(page)).reticle).toEqual([false, false]);
  await page.screenshot({ path: "test-results/m-reticle-cannot.png" });
  expect(errors).toEqual([]);
});

test("walking through a grill fizzles both portals", async ({ page }) => {
  const errors = await start(page);
  await shootOk(page, 0, [-2, 2, -8]);
  await shootOk(page, 1, [6, 5.2, -8]);
  await page.evaluate(() => game.placeEye(-9, 1.4, 0)); // past the door, before the grill
  await walk(page, -12, 0, (s) => s.pos[0]! < -11);
  const s = await state(page);
  expect(s.portals).toEqual([null, null]);
  expect(errors).toEqual([]);
});

test("a portal shot stops at a grill", async ({ page }) => {
  const errors = await start(page);
  await page.evaluate(() => game.placeEye(-9, 1.4, 0));
  await aimAt(page, [-14.5, 1.5, 0]);
  const s = await state(page);
  expect(s.aim![0]).toBeCloseTo(-9.95, 1); // the grill's face, not the wall behind it
  expect(await page.evaluate(() => game.fire(0))).toBe(false);
  expect(errors).toEqual([]);
});

test("a cube in a grill dissolves and a new one drops in", async ({ page }) => {
  const errors = await start(page);
  await page.evaluate(() => game.placeCube(-10, 1.5, 0));
  await page.evaluate(() => game.sim(2));
  expect((await state(page)).dissolving).toBe(true);
  await play(page, (s) => !s.dissolving, 400);
  const s = await state(page);
  expect(Math.hypot(s.cube[0]! - 7.2, s.cube[2]! + 5)).toBeLessThan(0.5); // back on the ledge
  expect(errors).toEqual([]);
});
