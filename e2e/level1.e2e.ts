import { expect, test, type Page } from "@playwright/test";

type State = {
  pos: number[];
  eye: number[];
  cube: number[];
  holding: boolean;
  doorOpen: boolean;
  complete: boolean;
};
type Game = {
  sim(steps: number, input?: { forward?: number; right?: number; jump?: boolean }): void;
  view(yaw: number, pitch: number): void;
  fire(i: number): boolean;
  use(): void;
  state(): State;
};
declare const game: Game;

const state = (page: Page) => page.evaluate(() => game.state());

async function aimAt(page: Page, [x, y, z]: number[]): Promise<void> {
  const [ex, ey, ez] = (await state(page)).eye as [number, number, number];
  const d = [x! - ex, y! - ey, z! - ez] as [number, number, number];
  const yaw = Math.atan2(-d[0], -d[2]);
  const pitch = Math.asin(d[1] / Math.hypot(...d));
  await page.evaluate(([a, b]) => game.view(a!, b!), [yaw, pitch]);
}

/** Walks toward (x, z) until `done` says stop; fails after maxSteps physics steps. */
async function walk(
  page: Page,
  x: number,
  z: number,
  done: (s: State) => boolean,
  maxSteps = 2400,
) {
  for (let n = 0; n < maxSteps; n += 6) {
    const s = await state(page);
    if (done(s)) return s;
    const yaw = Math.atan2(-(x - s.pos[0]!), -(z - s.pos[2]!));
    await page.evaluate((a) => {
      game.view(a, 0);
      game.sim(6, { forward: 1 });
    }, yaw);
  }
  throw new Error(`walk to ${x},${z} did not finish: ${JSON.stringify(await state(page))}`);
}

test("a bot can finish level 1 through the real game code", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/?bot");
  await page.waitForFunction(() => "game" in window);
  await page.evaluate(() => game.sim(60)); // settle onto the floor

  // blue portal low on the light north panel, orange above the ledge
  await aimAt(page, [-2, 1.5, -8]);
  expect(await page.evaluate(() => game.fire(0))).toBe(true);
  await aimAt(page, [6, 6.5, -8]);
  expect(await page.evaluate(() => game.fire(1))).toBe(true);
  await page.screenshot({ path: "test-results/1-portals.png" });
  // close up, looking straight into blue: should show the ledge from above orange
  await walk(page, -2, -6, (st) => st.pos[2]! < -5.5);
  await aimAt(page, [-2, 1.5, -8]);
  await page.screenshot({ path: "test-results/1b-through-blue.png" });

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
