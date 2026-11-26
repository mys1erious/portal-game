import { expect, test } from "vitest";
import { Hints, type Hint } from "./hints";

const run = (h: Hints, seconds: number) => {
  for (let i = 0; i < seconds * 10; i++) h.step(0.1);
};

test("a hint shows after its delay and fades after 10 s", () => {
  const seen: (Hint | null)[] = [];
  const h = new Hints((x) => seen.push(x));
  h.add("move", 16);
  run(h, 15.9);
  expect(seen).toEqual([]);
  run(h, 0.2);
  expect(h.current).toBe("move");
  run(h, 10);
  expect(h.current).toBe(null);
});

test("a repeating hint comes back every 12 s until done, then goes away", () => {
  let done = false;
  const seen: (Hint | null)[] = [];
  const h = new Hints((x) => seen.push(x));
  h.add("use", 0, 12, () => done);
  run(h, 25);
  expect(seen.filter((x) => x === "use")).toHaveLength(3); // at 0, 12, 24
  done = true;
  run(h, 0.1);
  expect(h.current).toBe(null);
  run(h, 30);
  expect(seen.filter((x) => x === "use")).toHaveLength(3);
});

test("a one-off hint goes as soon as its condition is met", () => {
  let dropped = false;
  const h = new Hints(() => {});
  h.add("drop", 0, 0, () => dropped);
  run(h, 1);
  expect(h.current).toBe("drop");
  dropped = true;
  run(h, 0.1);
  expect(h.current).toBe(null);
});
