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
  pellets: (number[] | null)[];
  signals: Record<string, boolean>;
  movers: number[][];
  doors: boolean[];
  gun: number;
  hint: string | null;
  rockets: number;
  portals: (number[] | null)[];
  shots: number;
  bursts: number;
  reticle: boolean[];
  cubes: number[][];
  turrets: boolean[];
  health: number;
  crouching: boolean;
  buttons: boolean[];
  feet: number[][];
  steps: number;
};
export type Input = { forward?: number; right?: number; jump?: boolean; crouch?: boolean };
type Game = {
  sim(steps: number, input?: Input): void;
  view(yaw: number, pitch: number): void;
  placeEye(x: number, y: number, z: number): void;
  placeCube(x: number, y: number, z: number): void;
  placeProp(i: number, x: number, y: number, z: number): void;
  fire(i: number): boolean;
  use(): void;
  state(): State;
};
declare const game: Game;

export const state = (page: Page) => page.evaluate(() => game.state());

/** Levels are written in grid cells of 64 Hammer units; the game state is in metres. */
export const CELL = 64 * 0.01905;
export const m = (...cells: number[]) => cells.map((c) => c * CELL);

/** Opens a level the way a player does, from the title screen, and waits until it runs. */
export async function playFromTitle(
  page: Page,
  name: string,
  press: "click" | "tap" = "click",
): Promise<void> {
  const n = await levelNo(page, name);
  await page.goto(`/?level=${n}`);
  await page.locator("#menu .go")[press](); // takes the pointer lock
  // the first Play of level 1 asks for a style
  if (n === 1) await page.getByRole("button", { name: "Classic" })[press]();
  await page.locator("#hud").waitFor({ state: "visible" });
  await page.waitForFunction(
    (want) => (window as unknown as { game: Game }).game?.state().level === want,
    n,
  );
  await page.waitForFunction(() => document.getElementById("fade")!.style.opacity === "0");
}

/** A level's number by name, looked up in the page (levels.ts needs a DOM to load). */
export async function levelNo(page: Page, name: string): Promise<number> {
  await page.goto("/?bot");
  const n = await page.evaluate(
    async (want) =>
      (await import(/* @vite-ignore */ "/src/levels.ts" as string)).LEVELS.findIndex(
        (l: { name: string }) => l.name === want,
      ) + 1,
    name,
  );
  if (n < 1) throw new Error(`no level named ${name}`);
  return n;
}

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

/** Physics steps per rendered frame: 2 plays at about real speed on video; long levels use more. */
let per = 2;
export const stepsPerFrame = (n: number) => {
  per = n;
};

/** Runs the sim two steps per rendered frame (about real time on video) until `done`. */
export async function play(page: Page, done: (s: State) => boolean, maxSteps = 1200) {
  for (let n = 0; n < maxSteps; n += per) {
    const s = await state(page);
    if (done(s)) return s;
    await page.evaluate(
      (k) => new Promise<void>((r) => (game.sim(k), requestAnimationFrame(() => r()))),
      per,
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
  extra: Input = {},
) {
  for (let n = 0; n < maxSteps; n += per) {
    const s = await state(page);
    if (done(s)) return s;
    const want = Math.atan2(-(x - s.pos[0]!), -(z - s.pos[2]!));
    const diff = Math.atan2(Math.sin(want - s.yaw), Math.cos(want - s.yaw));
    const turn = (TURN * per) / 2;
    const yaw = s.yaw + Math.max(-turn, Math.min(turn, diff));
    await page.evaluate(
      ([a, f, x, k]) =>
        new Promise<void>((r) => {
          game.view(a as number, 0);
          game.sim(k as number, { ...(x as Input), forward: f as number });
          requestAnimationFrame(() => r());
        }),
      [yaw, Math.abs(diff) < 0.6 ? 1 : 0, extra, per] as const,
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
