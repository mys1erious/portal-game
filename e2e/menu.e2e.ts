import { expect, test, type Page } from "@playwright/test";
import { playFromTitle } from "./bot";

const style = (page: Page) => page.evaluate(() => document.documentElement.dataset.style);

test("menus: pause and go on, change the style, and it is remembered", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await playFromTitle(page, "Gaps");
  await page.evaluate(() => document.exitPointerLock()); // what Esc does
  await expect(page.locator("#menu h1")).toHaveText("Paused");
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("tab", { name: "Picture" }).click();
  expect(await style(page)).toBe("classic");
  await page.getByRole("radio", { name: "Foldaway" }).click();
  expect(await style(page)).toBe("foldaway");
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Resume" }).click();
  await expect(page.locator("#hud")).toBeVisible();
  await page.reload();
  expect(await style(page)).toBe("foldaway");
  await expect(page.locator("#menu .go")).toContainText("Gaps");
  expect(errors).toEqual([]);
});

test("menus: the first Play asks for a style, starts level 1 in it, and never asks again", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Play" }).click();
  await expect(page.locator(".look video")).toHaveCount(2);
  const playing = () =>
    page
      .locator(".look video")
      .evaluateAll((v) => v.filter((x) => (x as HTMLVideoElement).currentTime > 0.1).length);
  await expect.poll(playing).toBe(2);
  const sounds = page.waitForEvent("worker"); // audio starts with the level, even after earlier clicks
  await page.getByRole("button", { name: "Foldaway" }).click();
  await expect(page.locator("#hud")).toBeVisible();
  await sounds;
  expect(await style(page)).toBe("foldaway");
  await page.reload();
  expect(await style(page)).toBe("foldaway");
  await page.getByRole("button", { name: "Play" }).click();
  await expect(page.locator("#hud")).toBeVisible();
});

test("menus: nothing scrolls sideways on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const wide = () =>
    page.locator("#menu").evaluate((m) => m.scrollWidth > m.clientWidth || m.clientWidth > 390);
  expect(await wide()).toBe(false);
  await page.getByRole("button", { name: "Play" }).click();
  await expect(page.locator(".look").first()).toBeVisible();
  expect(await wide()).toBe(false);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Levels" }).click();
  expect(await wide()).toBe(false);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Settings" }).click();
  for (const tab of ["Controls", "Picture", "Sound", "Help"]) {
    await page.getByRole("tab", { name: tab }).click();
    expect(await wide(), tab).toBe(false);
  }
});
