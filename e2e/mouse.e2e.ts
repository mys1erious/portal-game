import { expect, test } from "@playwright/test";

declare const game: { state(): { portals: (number[] | null)[] } };

test("real mouse: left click opens blue, right click opens orange", async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(() => "game" in window);
  const play = (await page.locator("#play").boundingBox())!;
  const [x, y] = [play.x + play.width / 2, play.y + play.height / 2];
  await page.mouse.click(x, y); // the start menu's Play button takes the pointer lock
  expect(await page.evaluate(() => document.pointerLockElement !== null)).toBe(true);
  await page.mouse.move(x - 100, y); // turn a little left, onto the light north panel
  await page.mouse.down({ button: "left" });
  await page.mouse.up({ button: "left" });
  await expect
    .poll(() => page.evaluate(() => game.state().portals[0]), { timeout: 10_000 })
    .not.toBeNull();
  await page.mouse.down({ button: "right" }); // same aim: lands beside blue
  await page.mouse.up({ button: "right" });
  await expect
    .poll(() => page.evaluate(() => game.state().portals[1]), { timeout: 10_000 })
    .not.toBeNull();
});
