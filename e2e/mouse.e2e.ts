import { expect, test } from "@playwright/test";
import { playFromTitle } from "./bot";

declare const game: { state(): { portals: (number[] | null)[] } };

test("real mouse: left click opens blue, right click opens orange", async ({ page }) => {
  await playFromTitle(page, "Sandbox");
  expect(await page.evaluate(() => document.pointerLockElement !== null)).toBe(true);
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
