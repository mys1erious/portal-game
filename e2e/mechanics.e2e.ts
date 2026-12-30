import { expect, test, type Page } from "@playwright/test";
import { aimAt, levelNo, m, play, shootOk, start, state, walk } from "./bot";

// Core mechanics in the sandbox room (cells: room x -8..8, z -6..6; white walls and floor, a metal
// east wall with the exit; the grill sits 1.2 cells past the doorway).
declare const game: {
  sim(steps: number, input?: { forward?: number }): void;
  placeEye(x: number, y: number, z: number): void;
  placeCube(x: number, y: number, z: number): void;
  fire(i: number): boolean;
};
const sandbox = async (page: Page) => start(page, await levelNo(page, "Sandbox"));
const drawn = (page: Page) =>
  page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

test("reticle halves fill only where that portal would open", async ({ page }) => {
  const errors = await sandbox(page);
  await aimAt(page, m(-2, 2, -6)); // white north wall
  await drawn(page);
  expect((await state(page)).reticle).toEqual([true, true]);
  await aimAt(page, m(8, 4, -4)); // metal east wall
  await drawn(page);
  expect((await state(page)).reticle).toEqual([false, false]);
  expect(errors).toEqual([]);
});

test("walking through a grill fizzles both portals", async ({ page }) => {
  const errors = await sandbox(page);
  await shootOk(page, 0, m(-2, 2, -6));
  await shootOk(page, 1, m(-8, 2, 2));
  const [x, y, z] = m(8.6, 1, 0);
  await page.evaluate(([a, b, c]) => game.placeEye(a!, b!, c!), [x, y, z]); // in the doorway
  await walk(page, ...(m(12, 0) as [number, number]), (s) => s.pos[0]! > m(11)[0]!);
  expect((await state(page)).portals).toEqual([null, null]);
  expect(errors).toEqual([]);
});

test("a portal shot stops at a grill", async ({ page }) => {
  const errors = await sandbox(page);
  const [x, y, z] = m(8.6, 1, 0);
  await page.evaluate(([a, b, c]) => game.placeEye(a!, b!, c!), [x, y, z]);
  await aimAt(page, m(13, 1.2, 0)); // the corridor's end wall, behind the grill
  const s = await state(page);
  expect(s.aim![0]).toBeLessThan(m(9.3)[0]!); // stopped at the grill, not the wall behind it
  expect(await page.evaluate(() => game.fire(0))).toBe(false);
  expect(errors).toEqual([]);
});

test("a cube in a grill dissolves and a new one drops in", async ({ page }) => {
  const errors = await sandbox(page);
  const [x, y, z] = m(9.2, 1, 0);
  await page.evaluate(([a, b, c]) => game.placeCube(a!, b!, c!), [x, y, z]);
  await page.evaluate(() => game.sim(2));
  expect((await state(page)).dissolving).toBe(true);
  await play(page, (s) => !s.dissolving, 400);
  await play(page, (s) => s.cube[1]! < 0.5, 400); // dropped in again and landed
  const [hx, , hz] = m(-3, 0, 0);
  const s = await state(page);
  expect(Math.hypot(s.cube[0]! - hx!, s.cube[2]! - hz!)).toBeLessThan(0.5); // at its dropper
  expect(errors).toEqual([]);
});

test("your feet stay where they land, whichever way you walk", async ({ page }) => {
  await sandbox(page);
  await expect.poll(async () => (await state(page)).feet.length).toBe(2);
  const ways = { ahead: { forward: 1 }, left: { right: -1 }, back: { forward: -1 }, slant: { forward: 1, right: 1 }, crouched: { forward: 1, crouch: true } }; // prettier-ignore
  for (const [name, input] of Object.entries(ways)) {
    const seen = await page.evaluate((input) => {
      const g = game as unknown as { placeEye(...p: number[]): void; view(a: number, b: number): void; sim(n: number, i: object): void; state(): { feet: number[][]; vel: number[]; steps: number } }; // prettier-ignore
      g.sim(60, { crouch: false });
      g.placeEye(0, 1.2, 0);
      g.view(0.4, 0);
      g.sim(90, input);
      const track = Array.from({ length: 101 }, () => (g.sim(1, input), g.state().feet));
      const { vel } = g.state();
      return { track, speed: Math.hypot(vel[0]!, vel[2]!), steps: g.state().steps };
    }, input);
    const { track, speed } = seen;
    const floor = Math.min(...track.flat().map((f) => f[1]!));
    const slides: number[] = []; // of every foot that is on the floor
    for (let i = 1; i < track.length; i++)
      for (const k of [0, 1]) {
        const [a, b] = [track[i - 1]![k]!, track[i]![k]!];
        if (Math.max(a[1]!, b[1]!) < floor + 0.025)
          slides.push((Math.hypot(b[0]! - a[0]!, b[2]! - a[2]!) * 120) / speed);
      }
    slides.sort((a, b) => a - b);
    expect(slides.length, `${name}: moments a foot is on the floor`).toBeGreaterThan(25);
    expect(slides[slides.length >> 1], `${name}: slide, of your speed`).toBeLessThan(0.15);
  }
});
