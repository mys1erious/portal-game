import { expect, test } from "@playwright/test";
import { play, shootOk, start, state, walk } from "./bot";

declare const game: { placeEye(x: number, y: number, z: number): void; sim(n: number): void };

test("level 2: fling across the goo pit", async ({ page }) => {
  const errors = await start(page, 2);
  expect((await state(page)).level).toBe(2);
  await walk(page, -2, -6, (s) => s.pos[2]! < 2.5); // to the edge, to see the floor below
  await shootOk(page, 0, [-2, 0, -2.6]); // where you land off the balcony
  await shootOk(page, 1, [-6, 6, -2]); // high on the west wall
  await page.screenshot({ path: "test-results/l2-portals.png" });
  // walk off the balcony, fall 8 m into blue, fly out of orange over the pit
  await walk(page, -2, -6, (s) => s.pos[1]! < 7);
  let top = 0;
  await play(page, (s) => {
    top = Math.max(top, s.vel[0]!);
    return s.deaths > 0 || (s.grounded && s.pos[0]! > 8);
  });
  let s = await state(page);
  expect(top).toBeGreaterThan(14); // speed in, speed out
  expect(s.deaths).toBe(0);
  await page.screenshot({ path: "test-results/l2-landed.png" });
  s = await walk(page, 11, 0, (st) => st.complete);
  expect(s.deaths).toBe(0);
  expect(errors).toEqual([]);
});

test("level 2: falling into the goo kills and respawns you", async ({ page }) => {
  const errors = await start(page, 2);
  await walk(page, 10, 4, (s) => s.deaths > 0);
  const s = await state(page);
  expect(s.pos[1]).toBeGreaterThan(8); // back on the balcony
  expect(errors).toEqual([]);
});

test("level 3: two portals steer the pellet into the catcher", async ({ page }) => {
  const errors = await start(page, 3);
  await shootOk(page, 0, [-4, 1.29, 8]); // where the pellet hits the south wall
  await shootOk(page, 1, [-8, 5, 4]); // level with the catcher
  await page.screenshot({ path: "test-results/l3-portals.png" });
  await play(page, (s) => s.caught || s.deaths > 0, 1800);
  let s = await state(page);
  expect(s.caught).toBe(true);
  await play(page, (st) => st.doorOpen, 400);
  await walk(page, 7, -4, (st) => st.pos[0]! > 6.5);
  s = await walk(page, 13, -4, (st) => st.complete);
  expect(s.deaths).toBe(0);
  await page.screenshot({ path: "test-results/l3-complete.png" });
  expect(errors).toEqual([]);
});

test("level 3: the pellet kills on touch and expires without a portal", async ({ page }) => {
  const errors = await start(page, 3);
  // stand in its path
  await page.evaluate(() => {
    game.placeEye(-4, 1.4, 0);
  });
  await play(page, (s) => s.deaths > 0, 600);
  // left alone it bounces between the walls, then pops after its lifetime; a new one launches
  await play(page, (s) => s.pellet !== null, 600);
  let pops = 0;
  let had = true;
  await play(
    page,
    (s) => {
      if (had && s.pellet === null) pops++;
      had = s.pellet !== null;
      return pops === 1 && had;
    },
    2400,
  );
  expect((await state(page)).deaths).toBe(1); // it popped by itself, not on us
  expect(errors).toEqual([]);
});

test("the exit elevator shuts and takes you to the next level", async ({ page }) => {
  await start(page, 2);
  await walk(page, -2, -6, (s) => s.pos[2]! < 2.5);
  await shootOk(page, 0, [-2, 0, -2.6]);
  await shootOk(page, 1, [-6, 6, -2]);
  await walk(page, -2, -6, (s) => s.pos[1]! < 7);
  await play(page, (s) => s.grounded && s.pos[0]! > 8);
  await walk(page, 11, 0, (s) => s.complete);
  // the sim runs until the page navigates away under it
  await Promise.all([
    page.waitForURL(/level=3/),
    page.evaluate(() => game.sim(600)).catch(() => {}),
  ]);
});
