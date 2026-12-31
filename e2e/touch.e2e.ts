import { devices, expect, test, type Page } from "@playwright/test";
import { playFromTitle, state } from "./bot";

declare const game: { sim(steps: number): void };

// A phone: fingers instead of a mouse. Two at once, as the left thumb walks while the right one looks.
const { defaultBrowserType: _, ...phone } = devices["Pixel 7 landscape"];
test.use(phone);

/** Puts fingers down, moves them and lifts them, each with its own id. */
async function fingers(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  return (type: "touchStart" | "touchMove" | "touchEnd", ...at: [x: number, y: number][]) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: at.map(([x, y], id) => ({ x, y, id })),
    });
}

test("phone: walk with one thumb while the other looks, open a portal, crouch, pause", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await playFromTitle(page, "Sandbox", "tap");
  const { width, height } = page.viewportSize()!;
  const touch = await fingers(page);
  const before = await state(page);

  const thumb: [number, number] = [90, height - 140];
  const right = width - 60;
  await touch("touchStart", [90, height - 90]);
  await touch("touchMove", thumb); // forward
  await expect.poll(async () => (await state(page)).pos[2]).toBeLessThan(before.pos[2]! - 0.3);
  await touch("touchStart", thumb, [right, 150]);
  for (let i = 1; i <= 5; i++) await touch("touchMove", thumb, [right - i * 20, 150]);
  await expect.poll(async () => (await state(page)).yaw).toBeCloseTo(before.yaw + 100 * 0.005, 2);
  await touch("touchEnd");
  const speed = async () => Math.hypot(...(await state(page)).vel);
  await expect.poll(speed).toBeLessThan(0.05); // lifting the thumb stops you

  // a drag that starts on a button both presses it and turns the view
  const yaw = (await state(page)).yaw;
  const b = (await page.locator('[data-key="first"]').boundingBox())!;
  await touch("touchStart", [b.x + 30, b.y + 30]);
  await touch("touchMove", [b.x + 50, b.y + 30]);
  await touch("touchEnd");
  await expect.poll(async () => (await state(page)).portals[0]).not.toBeNull();
  expect((await state(page)).yaw).toBeCloseTo(yaw - 20 * 0.005, 2);

  const crouch = page.getByRole("button", { name: "Crouch" });
  await crouch.tap();
  await expect.poll(async () => (await state(page)).crouching).toBe(true); // stays down
  await crouch.tap();
  await expect.poll(async () => (await state(page)).crouching).toBe(false);

  await page.getByRole("button", { name: "Pause" }).tap();
  await expect(page.locator("#menu h1")).toHaveText("Paused");
  await expect(page.locator("#hud")).toBeHidden();
  await page.getByRole("button", { name: "Resume" }).tap();
  await expect(page.locator("#hud")).toBeVisible();
  expect(errors).toEqual([]);
});

test("phone: hints point at the button to press, and only useful buttons show", async ({
  page,
}) => {
  await playFromTitle(page, "Wake", "tap"); // no device yet
  await expect(page.locator('[data-key="jump"]')).toBeVisible();
  await expect(page.locator('[data-key="first"]')).toBeHidden();
  await expect(page.locator('[data-key="use"]')).toBeHidden();
  await page.evaluate(() => game.sim(16 * 120)); // "Move" comes after 16 s
  await expect(page.locator("#stick.hint")).toBeVisible();
  await expect(page.locator("#keyhint.on")).toHaveText("Move");
  await expect(page.locator("#keyhint kbd")).toHaveCount(0);
});
