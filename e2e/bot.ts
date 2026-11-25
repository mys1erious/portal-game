import { expect, type Page } from "@playwright/test";

export type State = {
  level: number;
  yaw: number;
  pos: number[];
  vel: number[];
  eye: number[];
  grounded: boolean;
  aim: number[] | null;
  cube: number[];
  holding: boolean;
  dissolving: boolean;
  doorOpen: boolean;
  complete: boolean;
  deaths: number;
  caught: boolean;
  pellet: number[] | null;
  portals: (number[] | null)[];
  shots: number;
  bursts: number;
  reticle: boolean[];
};
type Game = {
  sim(steps: number, input?: { forward?: number; right?: number; jump?: boolean }): void;
  view(yaw: number, pitch: number): void;
  placeEye(x: number, y: number, z: number): void;
  placeCube(x: number, y: number, z: number): void;
  fire(i: number): boolean;
  use(): void;
  state(): State;
};
declare const game: Game;

export const state = (page: Page) => page.evaluate(() => game.state());

/** Opens a level in bot mode and lets the player settle; returns the page errors seen. */
export async function start(page: Page, level = 1): Promise<string[]> {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`/?bot&level=${level}`);
  await page.waitForFunction(() => "game" in window);
  await page.evaluate(() => game.sim(60)); // settle onto the floor
  return errors;
}

export async function aimAt(page: Page, [x, y, z]: number[]): Promise<void> {
  const [ex, ey, ez] = (await state(page)).eye as [number, number, number];
  const d = [x! - ex, y! - ey, z! - ez] as [number, number, number];
  const yaw = Math.atan2(-d[0], -d[2]);
  const pitch = Math.asin(d[1] / Math.hypot(...d));
  await page.evaluate(([a, b]) => game.view(a!, b!), [yaw, pitch]);
}

/** Runs the sim two steps per rendered frame (about real time on video) until `done`. */
export async function play(page: Page, done: (s: State) => boolean, maxSteps = 1200) {
  for (let n = 0; n < maxSteps; n += 2) {
    const s = await state(page);
    if (done(s)) return s;
    await page.evaluate(
      () => new Promise<void>((r) => (game.sim(2), requestAnimationFrame(() => r()))),
    );
  }
  throw new Error(`play did not finish: ${JSON.stringify(await state(page))}`);
}

const TURN = 0.09; // rad per frame, about a human mouse turn; keeps the videos honest

/**
 * Walks toward (x, z) until `done` says stop. Two physics steps per rendered frame, so the
 * recorded video plays at roughly real speed. Turns at a human rate and only walks once
 * roughly facing the target.
 */
export async function walk(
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
export async function shoot(page: Page, i: number, spot: number[]): Promise<boolean> {
  await aimAt(page, spot);
  const ok = await page.evaluate((n) => game.fire(n), i);
  await play(page, (s) => s.shots === 0, 240);
  await page.evaluate(() => game.sim(30)); // past the opening animation
  return ok;
}

export async function shootOk(page: Page, i: number, spot: number[]): Promise<void> {
  expect(await shoot(page, i, spot)).toBe(true);
}
