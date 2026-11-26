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

declare const game: { use(): void; sim(n: number): void; view(yaw: number, pitch: number): void };

// Levels are found by name: the other batches' files may be empty in this checkout. Looked up in
// the page, as importing src/levels in Node builds canvas textures and needs `document`.
async function num(page: Page, name: string): Promise<number> {
  await page.goto("/?bot");
  return page.evaluate(
    async (n) =>
      (await import(/* @vite-ignore */ "/src/levels.ts" as string)).LEVELS.findIndex(
        (l: { name: string }) => l.name === n,
      ) + 1,
    name,
  );
}

/** Within r metres of cell (x, z), on the ground plane. */
const near = (a: number[], x: number, z: number, r = 0.3) =>
  Math.hypot(a[0]! - x * CELL, a[2]! - z * CELL) < r;

const to = (page: Page, x: number, z: number, done: (s: State) => boolean, max?: number) =>
  walk(page, x * CELL, z * CELL, done, max);

async function pickUpCube(page: Page) {
  await aimAt(page, (await state(page)).cubes[0]!);
  await page.evaluate(() => game.use());
  expect((await state(page)).holding).toBe(true);
}

/** Walks the held cube onto the button at (x, z), lets go and waits for the door. */
async function placeCube(page: Page, x: number, z: number) {
  await to(page, x, z, (s) => near(s.cubes[0]!, x, z));
  await page.evaluate(() => (game.sim(60), game.use()));
  await play(page, (s) => s.doorOpen, 600);
}

async function finish(page: Page, errors: string[]) {
  const s = await state(page);
  expect(s.complete).toBe(true);
  expect(s.deaths).toBe(0);
  expect(errors).toEqual([]);
}

test("Wake: through the chamber's portals, cube on button, out", async ({ page }) => {
  stepsPerFrame(6);
  const errors = await start(page, await num(page, "Wake"));
  expect((await state(page)).gun).toBe(0);
  await to(page, -5, 0, (s) => s.pos[0]! > -0.5 * CELL); // in through the rest room's portal
  await to(page, 4, -1.8, (s) => near(s.pos, 4, -1.8));
  await pickUpCube(page);
  await placeCube(page, 6, 2);
  await to(page, 8, -1, (s) => near(s.pos, 8, -1));
  await to(page, 14.5, 0, (s) => s.complete);
  await finish(page, errors);
});

test("Timer: wait for each view, fetch the cube, place it, leave", async ({ page }) => {
  test.setTimeout(300_000); // three waits on an 18 s portal cycle, on a software GPU
  stepsPerFrame(6);
  const errors = await start(page, await num(page, "Timer"));
  const orangeX = (s: State) => s.portals[1]?.[0] ?? 0;
  const orangeZ = (s: State) => s.portals[1]?.[2] ?? 0;
  // waits for the moving portal to arrive at a spot, so its whole 6 s are left
  const waitFor = async (at: (s: State) => boolean) => {
    await play(page, (s) => !at(s), 2400);
    await play(page, at, 2400);
  };
  const faceBlue = async () => {
    await to(page, 0, 0.5, (s) => near(s.pos, 0, 0.5));
    await page.evaluate(() => game.view(Math.PI, 0)); // face +z, the fixed portal
  };
  const inArea = (s: State) => s.pos[1]! > 2 * CELL;
  const cubeView = (s: State) => orangeX(s) < -6 * CELL;
  const buttonView = (s: State) => orangeZ(s) < -6 * CELL;
  const exitView = (s: State) => orangeX(s) > 4 * CELL;

  await to(page, 0, 1, (s) => s.pos[1]! < 1.2 * CELL); // drop into the pit
  await faceBlue();
  await waitFor(cubeView);
  await to(page, 0, 5, (s) => inArea(s) && s.pos[0]! < -3.5 * CELL);
  await to(page, -5, 0.8, (s) => near(s.pos, -5, 0.8));
  await pickUpCube(page);
  await to(page, 0, 0, (s) => s.pos[1]! < 1.2 * CELL); // back down through the gap, cube in hand
  await faceBlue();
  await waitFor(buttonView);
  await to(page, 0, 5, (s) => inArea(s) && s.pos[2]! < -3.5 * CELL);
  expect((await state(page)).holding).toBe(true);
  await placeCube(page, 1.5, -5);
  await to(page, 0, -1, (s) => s.pos[1]! < 1.2 * CELL);
  await faceBlue();
  await waitFor(exitView);
  await to(page, 0, 5, (s) => inArea(s) && s.pos[0]! > 3.5 * CELL);
  await to(page, 6, 0, (s) => near(s.pos, 6, 0));
  await to(page, 11.5, 0, (s) => s.complete);
  await finish(page, errors);
});

test("Device: down to the device, first portal, out", async ({ page }) => {
  stepsPerFrame(6);
  const errors = await start(page, await num(page, "Device"));
  await to(page, -3, -1, (s) => near(s.pos, -3, -1));
  await to(page, -3, -5, (s) => s.pos[1]! < -1 * CELL); // the chamber's portal to the pit
  await to(page, 4, 0, (s) => s.gun === 1);
  await shootOk(page, 0, m(4, -3, 4));
  await to(page, 4, 5, (s) => s.pos[0]! > 8.6 * CELL && s.pos[1]! > -0.5 * CELL);
  await to(page, 18.5, 0, (s) => s.complete);
  await finish(page, errors);
});

test("Gaps: blue across each gap, through the chamber's orange", async ({ page }) => {
  stepsPerFrame(6);
  const errors = await start(page, await num(page, "Gaps"));
  await shootOk(page, 0, m(9, 0.95, -4));
  await to(page, 2, -6, (s) => s.pos[0]! > 6.5 * CELL);
  await play(page, (s) => s.signals.mid === true && near(s.portals[1]!, 9, 4, 0.6), 120);
  await shootOk(page, 0, m(16, 0.95, -4));
  await to(page, 9, 6, (s) => s.pos[0]! > 13.5 * CELL);
  await to(page, 17, 0, (s) => near(s.pos, 17, 0));
  await to(page, 22.5, 0, (s) => s.complete);
  await finish(page, errors);
});

test("Gaps: a gap can't be jumped, and a fall in is not a dead end", async ({ page }) => {
  stepsPerFrame(6);
  const errors = await start(page, await num(page, "Gaps"));
  await walk(page, 8 * CELL, 0, (s) => s.pos[1]! < -1 * CELL, 2400, { jump: true });
  expect((await state(page)).pos[0]!).toBeLessThan(7 * CELL); // in the first pit
  await shootOk(page, 0, m(7, -2.05, 0)); // its wall takes portals
  await to(page, 8, 0, (s) => s.pos[1]! > -0.5 * CELL); // out through the chamber's orange
  expect(near((await state(page)).pos, 2, -3.5, 0.8)).toBe(true);
  expect((await state(page)).deaths).toBe(0);
  expect(errors).toEqual([]);
});

test("Drop: blue under the cube, cube on button, out", async ({ page }) => {
  stepsPerFrame(6);
  const errors = await start(page, await num(page, "Drop"));
  await to(page, 0, -1.5, (s) => s.pos[2]! < -1.4 * CELL);
  await shootOk(page, 0, m(0, -3, -3.7));
  await play(page, (s) => s.cubes[0]![1]! > -0.5 * CELL && s.cubes[0]![0]! < -3 * CELL, 600);
  await page.evaluate(() => game.sim(120)); // let it settle
  const c = (await state(page)).cubes[0]!;
  const cx = c[0]! / CELL + 1.2;
  const cz = c[2]! / CELL;
  await to(page, cx, cz, (s) => near(s.pos, cx, cz));
  await pickUpCube(page);
  await placeCube(page, 3, -1);
  await to(page, 4.5, 3, (s) => near(s.pos, 4.5, 3));
  await to(page, 10.5, 3, (s) => s.complete);
  await finish(page, errors);
});
