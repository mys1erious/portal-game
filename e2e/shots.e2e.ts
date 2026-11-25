import { test } from "@playwright/test";
import { shootOk, start } from "./bot";

// Not a check: fixed views of every level for looking at the art (test-results/shots/).
declare const game: {
  placeEye(x: number, y: number, z: number): void;
  view(yaw: number, pitch: number): void;
  fire(i: number): boolean;
  sim(n: number): void;
};
const views: [number, [number, number, number], number, number][] = [
  [1, [0, 1.6, 5], 0, -0.1],
  [1, [-4, 1.6, 4], -2.4, 0.1],
  [2, [-2, 9.6, 3], 0, -0.5],
  [3, [2, 1.6, 2], Math.PI / 2, 0.05],
  [1, [6, 5.6, -2.6], -0.45, -0.4], // cube on the ledge
  [1, [-4, 1.6, 0], Math.PI / 2, -0.15], // button and door
  [3, [0, 1.6, 0], 0, 0.15], // launcher
  [3, [2, 3, 2], -Math.PI / 2 - 0.4, 0.2], // catcher and door
  [1, [-10.6, 1.6, 0.3], Math.PI / 2, -0.1], // exit elevator
];
for (const [i, [level, eye, yaw, pitch]] of views.entries())
  test(`shot ${i + 1}: level ${level}`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await start(page, level);
    await page.evaluate(
      ([e, y, p]) => {
        game.placeEye(...(e as [number, number, number]));
        game.view(y as number, p as number);
        game.sim(2);
      },
      [eye, yaw, pitch] as const,
    );
    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
    );
    await page.screenshot({ path: `test-results/shots/${i + 1}.png` });
  });

test("shot 10: your body through a portal", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await start(page, 1);
  await page.waitForFunction(
    () => (game as unknown as { state(): { body: boolean } }).state().body,
  );
  // blue ahead, orange behind you: looking into blue shows your own back
  await page.evaluate(() => game.placeEye(-2, 1.6, 2));
  await shootOk(page, 0, [-2, 1.3, -8]);
  await shootOk(page, 1, [-2, 1.3, 8]);
  await page.evaluate(() => {
    game.placeEye(-2, 1.6, 4.3); // off the tile edge: SwiftShader draws a black band there
    game.view(0, 0);
    game.sim(2);
  });
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  await page.screenshot({ path: `test-results/shots/10.png` });
});
