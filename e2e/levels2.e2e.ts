import { expect, test, type Page } from "@playwright/test";
import { aimAt, play, shootOk, start, state, stepsPerFrame, walk, type State } from "./bot";

// Long levels: 6 physics steps per rendered frame so they fit the timeout in the software renderer.
test.beforeEach(() => stepsPerFrame(6));

// Levels 4-10, each played start to finish by the bot through the real game code.
declare const game: {
  use(): void;
  sim(n: number, i?: object): void;
  fire(i: number): boolean;
  view(yaw: number, pitch: number): void;
};

const near = (a: number[], x: number, z: number, r: number) => Math.hypot(a[0]! - x, a[2]! - z) < r;

/** Walks up to cube `i`, looks at it and picks it up. */
async function grab(page: Page, i = 0): Promise<void> {
  const c = (await state(page)).cubes[i]!;
  await walk(page, c[0]!, c[2]!, (s) => near(s.pos, c[0]!, c[2]!, 1.4));
  await aimAt(page, (await state(page)).cubes[i]!);
  await page.evaluate(() => game.use());
  expect((await state(page)).holding).toBe(true);
}

/** Carries the held cube until it hangs over (x, z), then lets go and waits for it to land. */
async function dropAt(page: Page, x: number, z: number, i = 0): Promise<void> {
  await walk(page, x, z, (s) => near(s.cubes[i]!, x, z, 0.25));
  await page.evaluate(() => {
    game.sim(60); // stand still so it stops swinging, then let go
    game.use();
  });
  await play(page, (s) => near(s.cubes[i]!, x, z, 0.7) && s.cubes[i]![1]! < 0.4, 240);
}

/** Waits at the goo's edge for the platform to come back, steps on and rides it across. */
async function board(page: Page): Promise<void> {
  await walk(page, -3.6, -4, (s) => near(s.pos, -3.6, -4, 0.3));
  await play(page, (s) => s.platforms[0]![0]! > 0, 1200);
  await play(page, (s) => s.platforms[0]![0]! < -1.45, 1200);
  await walk(page, -1.5, -4, (s) => near(s.pos, -1.5, -4, 0.4));
  await play(page, (s) => s.platforms[0]![0]! > 3.45, 1200);
  expect((await state(page)).pos[1]).toBeGreaterThan(0.5); // rode it, didn't fall
}

const finish = async (page: Page, x: number, z: number) =>
  walk(page, x, z, (s) => s.complete, 3000);

test("level 4: carry the cube through a portal to the button", async ({ page }) => {
  const errors = await start(page, 4);
  await shootOk(page, 0, [-5, 1.3, -6]);
  await shootOk(page, 1, [6, 1.3, -6]);
  await grab(page);
  // line up, then walk into blue holding the cube: it goes first, you follow, out of orange
  await walk(page, -5, -1.5, (s) => near(s.pos, -5, -1.5, 0.2));
  await walk(page, -5, -7, (s) => s.pos[0]! > 3);
  expect((await state(page)).holding).toBe(true);
  await dropAt(page, 6, 0);
  await play(page, (s) => s.doorOpen, 400);
  await walk(page, 7.5, 2, (s) => s.pos[0]! > 7);
  const s = await finish(page, 13, 2);
  expect(s.deaths).toBe(0);
  expect(errors).toEqual([]);
});

test("level 4: a cube lost in the goo drops in again", async ({ page }) => {
  const errors = await start(page, 4);
  await grab(page);
  await walk(page, 1, 2, (s) => s.cubes[0]![0]! > -1.2); // hold it out over the goo
  await page.evaluate(() => game.use());
  await play(page, (s) => near(s.cubes[0]!, -6, 2, 0.5) && s.cubes[0]![1]! < 0.4, 600);
  expect(errors).toEqual([]);
});

test("level 5: two cubes, one from the shelf, one from the pit", async ({ page }) => {
  const errors = await start(page, 5);
  // shelf cube: in through a floor-level portal, out over the shelf
  await shootOk(page, 1, [-4, 1.3, 8]);
  await shootOk(page, 0, [-6, 5.3, -8]);
  await walk(page, -4, 9, (s) => s.pos[1]! > 4);
  await play(page, (s) => s.grounded, 120);
  await grab(page, 0);
  await walk(page, -6, -9, (s) => s.pos[1]! < 2); // back through blue with it
  expect((await state(page)).holding).toBe(true);
  await dropAt(page, -2, 2, 0);
  expect((await state(page)).buttons[0]).toBe(true);
  // pit cube: jump in, portal out through the pit wall
  await walk(page, 4, -4, (s) => s.pos[1]! < -1);
  await play(page, (s) => s.grounded, 120);
  await grab(page, 1);
  await aimAt(page, [4, -1.75, -6]);
  expect(await page.evaluate(() => game.fire(0))).toBe(true);
  await play(page, (s) => s.shots === 0, 120);
  await walk(page, 4, -7, (s) => s.pos[1]! > -0.5);
  expect((await state(page)).holding).toBe(true);
  await dropAt(page, 3, 4, 1);
  await play(page, (s) => s.doorOpen, 400);
  await walk(page, 7.5, 4, (s) => s.pos[0]! > 7);
  const s = await finish(page, 13, 4);
  expect(s.deaths).toBe(0);
  expect(errors).toEqual([]);
});

test("level 6: crouch under the pellet and through the duct", async ({ page }) => {
  const errors = await start(page, 6);
  await walk(page, 0, 0, (s) => s.pos[0]! > -1);
  const crouch = { crouch: true };
  await walk(page, 11, 0, (s) => s.pos[0]! > 10.8, 6000, crouch);
  expect((await state(page)).crouching).toBe(true);
  const s = await finish(page, 15, 0);
  expect(s.deaths).toBe(0);
  expect(errors).toEqual([]);
});

test("level 6: standing in the pellet's path kills", async ({ page }) => {
  const errors = await start(page, 6);
  await walk(page, 2, 0, (s) => s.pos[0]! > 1.8);
  await play(page, (s) => s.deaths > 0, 2400);
  expect(errors).toEqual([]);
});

test("level 7: the caught pellet starts the platform; ride it over the goo", async ({ page }) => {
  const errors = await start(page, 7);
  await shootOk(page, 0, [-5, 1.29, 8]);
  await shootOk(page, 1, [-8, 5, 4]);
  await play(page, (s) => s.caught || s.deaths > 0, 1800);
  expect((await state(page)).caught).toBe(true);
  // board when it is back at the near end
  await board(page);
  await walk(page, 7, -4, (s) => s.pos[0]! > 6);
  const s = await finish(page, 13, -4);
  expect(s.deaths).toBe(0);
  expect(errors).toEqual([]);
});

test("level 8: a cube dropped through the portals knocks the turret over", async ({ page }) => {
  const errors = await start(page, 8);
  await shootOk(page, 1, [5, 7, 0]); // ceiling over the turret
  await walk(page, -6, -1.5, (s) => near(s.pos, -6, -1.5, 0.4));
  await shootOk(page, 0, [-6, 0, 0.3]); // floor
  await grab(page);
  // stand 1.5 m short of the floor portal facing it, so the cube hangs over its middle; let go
  await walk(page, -7.6, 2.5, (s) => near(s.pos, -7.6, 2.5, 0.4)); // around the floor portal
  await walk(page, -7.6, -2.5, (s) => near(s.pos, -7.6, -2.5, 0.4));
  await walk(page, -6, -2.5, (s) => near(s.pos, -6, -2.5, 0.4));
  stepsPerFrame(1);
  await walk(page, -6, -1.2, (s) => near(s.pos, -6, -1.2, 0.08));
  await page.evaluate(() => {
    game.view(Math.PI, 0);
    game.sim(90);
    game.use();
  });
  stepsPerFrame(6);
  await play(page, (s) => !s.turrets[0], 600);
  await walk(page, -5, 4.8, (s) => s.pos[2]! > 4.5);
  await walk(page, 5, 4, (s) => s.pos[0]! > 4);
  await walk(page, 8.5, 0, (s) => s.pos[0]! > 8);
  const s = await finish(page, 13, 0);
  expect(s.deaths).toBe(0);
  expect(errors).toEqual([]);
});

test("level 8: the turret shoots you in the open", async ({ page }) => {
  const errors = await start(page, 8);
  await walk(page, -5, 4.8, (s) => s.pos[2]! > 4.5);
  let low = 100;
  const track = (s: State) => ((low = Math.min(low, s.health)), s.deaths > 0);
  await walk(page, -1.5, 4.8, (s) => track(s) || s.pos[0]! > -2);
  await walk(page, 0, 0, (s) => track(s) || near(s.pos, 0, 0, 0.5), 3000);
  await play(page, track, 600); // stand in front of it
  expect(low).toBeLessThan(50);
  expect(errors).toEqual([]);
});

test("level 9: loop between floor and ceiling, then fly out of the wall", async ({ page }) => {
  const errors = await start(page, 9);
  await shootOk(page, 0, [-5, 0, 0]);
  await shootOk(page, 1, [-5, 12, 0]);
  await walk(page, -5, 0, (s) => s.pos[1]! > 4); // step in: fall out of the ceiling
  await play(page, (s) => s.pos[1]! < 9, 240); // clear of the ceiling
  // falling: move orange to the high west wall, then the next fall comes out of it
  await aimAt(page, [-8, 9, 0]);
  expect(await page.evaluate(() => game.fire(1))).toBe(true);
  let top = 0;
  const s: State = await play(
    page,
    (st) => ((top = Math.max(top, st.vel[0]!)), st.deaths > 0 || (st.grounded && st.pos[0]! > 8)),
    2400,
  );
  expect(top).toBeGreaterThan(15);
  expect(s.deaths).toBe(0);
  const end = await finish(page, 21, 0);
  expect(end.deaths).toBe(0);
  expect(errors).toEqual([]);
});

test("level 10: pellet, platform, cube, button", async ({ page }) => {
  const errors = await start(page, 10);
  await shootOk(page, 0, [10, 1.29, 6]);
  await shootOk(page, 1, [10, 5, -4]);
  await play(page, (s) => s.caught || s.deaths > 0, 2400);
  expect((await state(page)).caught).toBe(true);
  await grab(page);
  await board(page);
  expect((await state(page)).holding).toBe(true);
  await walk(page, 6, -3, (s) => s.pos[0]! > 5.8); // off the platform first
  await dropAt(page, 7.5, -1);
  await play(page, (s) => s.doorOpen, 400);
  await walk(page, 9.5, 2, (s) => s.pos[0]! > 9);
  const s = await finish(page, 15, 2);
  expect(s.deaths).toBe(0);
  expect(errors).toEqual([]);
});
