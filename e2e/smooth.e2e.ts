import { expect, test } from "@playwright/test";
import { levelNo } from "./bot";

// the real GPU, so frames come at the display's pace (the suite's default is a software GPU)
test.use({ launchOptions: { args: ["--use-angle=d3d11", "--ignore-gpu-blocklist"] } });

// Real-time play (no bot stepping): hold W and record, every displayed frame, the physics eye
// (what the camera showed before interpolation) and the camera. Walking at a steady speed, the
// distance moved per second of frame time should be steady too.
declare const game: { state(): { eye: number[]; vel: number[] }; cam(): number[] };

test("walking at a steady speed, the camera moves steadily every frame", async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(() => "game" in window);
  await page.goto(`/?level=${await levelNo(page, "Sandbox")}`); // a big open room
  await page.waitForFunction(() => "game" in window);
  const play = (await page.locator("#play").boundingBox())!;
  await page.mouse.click(play.x + play.width / 2, play.y + play.height / 2);
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(600); // up to full walking speed (accel 10: about 0.3 s)
  const frames = await page.evaluate(
    () =>
      new Promise<number[][]>((done) => {
        const out: number[][] = [];
        const rec = (t: number) => {
          out.push([t, ...game.state().eye, ...game.cam()]);
          if (t - out[0]![0]! < 1500) requestAnimationFrame(rec);
          else done(out);
        };
        requestAnimationFrame(rec);
      }),
  );
  await page.keyboard.up("KeyW");
  // speed shown on each frame: horizontal distance moved / frame time
  const spread = (col: number) => {
    const v: number[] = [];
    for (let i = 1; i < frames.length; i++) {
      const [a, b] = [frames[i - 1]!, frames[i]!];
      const dt = (b[0]! - a[0]!) / 1000;
      v.push(Math.hypot(b[col]! - a[col]!, b[col + 2]! - a[col + 2]!) / dt);
    }
    const mean = v.reduce((x, y) => x + y) / v.length;
    const sd = Math.sqrt(v.reduce((x, y) => x + (y - mean) ** 2, 0) / v.length);
    const off = v.filter((x) => Math.abs(x - mean) > 0.1 * mean).length; // frames off by >10%
    return { mean, cv: sd / mean, off, of: v.length };
  };
  const before = spread(1);
  const after = spread(4);
  const dts = frames.slice(1).map((f, i) => f[0]! - frames[i]![0]!);
  console.log(
    JSON.stringify({
      before,
      after,
      frameMs: [Math.min(...dts), Math.max(...dts)].map(Math.round),
    }),
  );
  // measured: before up to 0.32 and 38/90 frames off by >10%; after 0.0004 and none
  expect(after.cv).toBeLessThan(0.02);
  expect(after.off).toBe(0);
});
