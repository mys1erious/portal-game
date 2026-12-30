import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { LEVELS } from "./levels";
import { Narrator } from "./narrator";
import { SCRIPTS, allLines } from "./script";

const SCRIPT = SCRIPTS.classic.levels;

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const setup = () => {
  const shown: string[] = [];
  const n = new Narrator({ subtitle: (t) => t && shown.push(t), play: async () => null });
  const on = new Set<string>();
  const quiet = () => vi.advanceTimersByTimeAsync(60_000); // she finishes talking
  return { n, shown, on, quiet };
};

test.each(Object.keys(SCRIPTS) as (keyof typeof SCRIPTS)[])(
  "the %s script covers every level and waits only for switches the level has",
  (style) => {
    for (const l of LEVELS.filter((x) => x.name !== "Sandbox")) {
      const part = SCRIPTS[style].levels[l.name];
      expect(part, l.name).toBeDefined();
      const ids = l.things!.flatMap((t) => ("id" in t ? [t.id] : []));
      for (const s of part!.steps)
        for (const id of s.until ?? []) expect(ids, l.name).toContain(id);
    }
    const names = allLines().map((l) => l.id);
    expect(new Set(names).size).toBe(names.length);
  },
);

test("she nudges first, tells later, and starts over when you make progress", async () => {
  const { n, shown, on, quiet } = setup();
  n.enter("Wake", (id) => on.has(id));
  await quiet();
  shown.length = 0;
  n.tick(30);
  expect(shown).toEqual([]);
  n.tick(6);
  await quiet();
  expect(shown).toEqual([SCRIPT.Wake!.steps[0]!.nudge]);
  n.tick(50);
  await quiet();
  expect(shown.at(-1)).toBe(SCRIPT.Wake!.steps[0]!.tell);
  on.add("b");
  n.tick(1);
  n.tick(30);
  await quiet();
  expect(shown).toHaveLength(2);
  n.help(); // asked: at once, for the new step
  await quiet();
  expect(shown.at(-1)).toBe(SCRIPT.Wake!.steps[1]!.nudge);
});

test("a new level cuts off the old one, and hints can be turned off", async () => {
  const { n, shown, quiet } = setup();
  n.enter("Wake", () => false);
  await vi.advanceTimersByTimeAsync(100);
  n.enter("Drop", () => false);
  await quiet();
  expect(shown).toEqual([SCRIPT.Wake!.intro[0], ...SCRIPT.Drop!.intro]);
  n.pace = "off";
  n.tick(10_000);
  await quiet();
  expect(shown).toHaveLength(2);
});

test("she waits while the game is paused, then says the cut line again", async () => {
  const { n, shown, quiet } = setup();
  n.enter("Wake", () => false);
  await vi.advanceTimersByTimeAsync(100);
  n.pause(true);
  await quiet();
  expect(shown).toEqual([SCRIPT.Wake!.intro[0]]);
  n.pause(false);
  await quiet();
  expect(shown).toEqual([SCRIPT.Wake!.intro[0], ...SCRIPT.Wake!.intro]);
});
