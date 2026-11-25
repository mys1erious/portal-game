import { expect, test, type Page } from "@playwright/test";

type State = {
  yaw: number;
  pos: number[];
  eye: number[];
  cube: number[];
  holding: boolean;
  doorOpen: boolean;
  complete: boolean;
  portals: (number[] | null)[];
  shots: number;
  bursts: number;
};
type Game = {
  sim(steps: number, input?: { forward?: number; right?: number; jump?: boolean }): void;
  view(yaw: number, pitch: number): void;
  placeEye(x: number, y: number, z: number): void;
  fire(i: number): boolean;
  use(): void;
  state(): State;
};
declare const game: Game;

const BLUE_SPOT = [-2, 0.5, -8]; // as low as it fits on the light north panel: rim ~8 cm up
const ORANGE_SPOT = [6, 5.2, -8]; // just above the ledge

const state = (page: Page) => page.evaluate(() => game.state());

async function start(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/?bot");
  await page.waitForFunction(() => "game" in window);
  await page.evaluate(() => game.sim(60)); // settle onto the floor
  return errors;
}

async function aimAt(page: Page, [x, y, z]: number[]): Promise<void> {
  const [ex, ey, ez] = (await state(page)).eye as [number, number, number];
  const d = [x! - ex, y! - ey, z! - ez] as [number, number, number];
  const yaw = Math.atan2(-d[0], -d[2]);
  const pitch = Math.asin(d[1] / Math.hypot(...d));
  await page.evaluate(([a, b]) => game.view(a!, b!), [yaw, pitch]);
}

const TURN = 0.09; // rad per frame, about a human mouse turn; keeps the videos honest

/**
 * Walks toward (x, z) until `done` says stop. Two physics steps per rendered frame, so the
 * recorded video plays at roughly real speed. Turns at a human rate and only walks once
 * roughly facing the target.
 */
async function walk(
  page: Page,
  x: number,
  z: number,
  done: (s: State) => boolean,
  maxSteps = 2400,
) {
  for (let n = 0; n < maxSteps; n += 2) {
    const s = await state(page);
    if (done(s)) return s;
    const want = Math.atan2(-(x - s.pos[0]!), -(z - s.pos[2]!));
    const diff = Math.atan2(Math.sin(want - s.yaw), Math.cos(want - s.yaw));
    const yaw = s.yaw + Math.max(-TURN, Math.min(TURN, diff));
    await page.evaluate(
      ([a, f]) =>
        new Promise<void>((r) => {
          game.view(a!, 0);
          game.sim(2, { forward: f });
          requestAnimationFrame(() => r());
        }),
      [yaw, Math.abs(diff) < 0.6 ? 1 : 0],
    );
  }
  throw new Error(`walk to ${x},${z} did not finish: ${JSON.stringify(await state(page))}`);
}

/** Fires portal `i` at `spot` and lets the shot fly until it lands; returns fire()'s verdict. */
async function shoot(page: Page, i: number, spot: number[]): Promise<boolean> {
  await aimAt(page, spot);
  const ok = await page.evaluate((n) => game.fire(n), i);
  for (let n = 0; n < 60 && (await state(page)).shots > 0; n++)
    await page.evaluate(
      () => new Promise<void>((r) => (game.sim(2), requestAnimationFrame(() => r()))),
    );
  await page.evaluate(() => game.sim(30)); // past the opening animation
  return ok;
}

async function placeBoth(page: Page): Promise<void> {
  expect(await shoot(page, 0, BLUE_SPOT)).toBe(true);
  expect(await shoot(page, 1, ORANGE_SPOT)).toBe(true);
}

test("one portal alone is a solid wall", async ({ page }) => {
  const errors = await start(page);
  expect(await shoot(page, 0, BLUE_SPOT)).toBe(true);
  await page.screenshot({ path: "test-results/0-unpaired.png" });
  // push into it for 3 s: we stay in the room
  await walk(page, -2, -9, () => false, 360).catch(() => {});
  const s = await state(page);
  expect(s.pos[2]).toBeGreaterThan(-8);
  expect(s.pos[1]).toBeLessThan(2);
  expect(errors).toEqual([]);
});

test("a shot flies, then the portal opens where it lands", async ({ page }) => {
  const errors = await start(page);
  await aimAt(page, BLUE_SPOT);
  expect(await page.evaluate(() => game.fire(0))).toBe(true);
  await page.evaluate(() => game.sim(6)); // 50 ms: still in the air
  let s = await state(page);
  expect(s.shots).toBe(1);
  expect(s.portals[0]).toBeNull();
  await page.screenshot({ path: "test-results/0-shot-flying.png" });
  await page.evaluate(() => game.sim(60));
  s = await state(page);
  expect(s.shots).toBe(0);
  expect(s.portals[0]![2]).toBeCloseTo(-8);
  expect(errors).toEqual([]);
});

test("a shot onto the other portal opens beside it", async ({ page }) => {
  const errors = await start(page);
  expect(await shoot(page, 0, BLUE_SPOT)).toBe(true);
  expect(await shoot(page, 1, BLUE_SPOT)).toBe(true);
  const [b, o] = (await state(page)).portals as number[][];
  expect(Math.abs(o![0]! - b![0]!)).toBeGreaterThanOrEqual(1.2); // side by side, not on top
  expect(o![2]).toBeCloseTo(-8);
  await page.screenshot({ path: "test-results/0-bumped.png" });
  expect(errors).toEqual([]);
});

test("a shot at a surface that takes no portal fizzles", async ({ page }) => {
  const errors = await start(page);
  await aimAt(page, [-4, 0, 2]); // grey floor tile
  await page.evaluate(() => game.sim(60)); // a still second for the video
  expect(await shoot(page, 0, [-2, 0, 2])).toBe(false);
  const s = await state(page);
  expect(s.portals[0]).toBeNull();
  expect(s.bursts).toBe(1);
  await page.screenshot({ path: "test-results/0-fizzle.png" });
  expect(errors).toEqual([]);
});

test("portals work both ways: blue -> orange, then orange -> blue", async ({ page }) => {
  const errors = await start(page);
  await placeBoth(page);
  await walk(page, -2, -9, (s) => s.pos[1]! > 3);
  await page.evaluate(() => game.sim(120));
  expect((await state(page)).pos[1]).toBeGreaterThan(4); // on the ledge

  // turn around into orange: should come out of blue, back on the floor near the north wall
  await walk(page, 6, -9, (s) => s.pos[1]! < 2);
  await page.evaluate(() => game.sim(60));
  const s = await state(page);
  expect(s.pos[1]).toBeLessThan(2);
  expect(Math.abs(s.pos[0]! + 2)).toBeLessThan(1);
  expect(s.pos[2]).toBeGreaterThan(-8);
  expect(errors).toEqual([]);
});

test("a bot can finish level 1 through the real game code", async ({ page }) => {
  const errors = await start(page);
  await placeBoth(page);
  await page.screenshot({ path: "test-results/1-portals.png" });
  // close up, looking straight into blue: should show the ledge from above orange
  await walk(page, -2, -6, (st) => st.pos[2]! < -5.5);
  await aimAt(page, BLUE_SPOT);
  await page.screenshot({ path: "test-results/1b-through-blue.png" });
  // right at the mouth (eye ~0.2 m away): the near plane must not show the wall behind
  await walk(page, -2, -9, (st) => st.pos[2]! < -7.75);
  await page.evaluate(() => game.view(0, 0));
  await page.screenshot({ path: "test-results/1c-at-mouth.png" });

  // walk into blue, come out of orange and land on the ledge
  await walk(page, -2, -9, (s) => s.pos[1]! > 3);
  await page.evaluate(() => game.sim(120));
  let s = await state(page);
  expect(s.pos[1]).toBeGreaterThan(4);
  await page.screenshot({ path: "test-results/2-ledge.png" });

  // pick up the cube, carry it down
  await aimAt(page, s.cube);
  await page.evaluate(() => game.use());
  expect((await state(page)).holding).toBe(true);
  await walk(page, 6, 0, (st) => st.pos[1]! < 1.5);

  // carry it until it hangs over the button, drop it
  const button = [-4, -2];
  await walk(
    page,
    button[0]!,
    button[1]!,
    (st) => Math.hypot(st.cube[0]! - button[0]!, st.cube[2]! - button[1]!) < 0.3,
  );
  await page.evaluate(() => {
    game.use();
    game.sim(120);
  });
  s = await state(page);
  expect(s.holding).toBe(false);
  expect(s.doorOpen).toBe(true);

  // out through the door
  await walk(page, -6, 0, (st) => Math.hypot(st.pos[0]! + 6, st.pos[2]!) < 0.4);
  await walk(page, -14, 0, (st) => st.complete);
  await page.screenshot({ path: "test-results/3-complete.png" });
  expect(errors).toEqual([]);
});
