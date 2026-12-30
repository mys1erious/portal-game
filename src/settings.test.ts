import { expect, test } from "vitest";
import { DEFAULTS, keyName, rebind } from "./settings";

test("a key already in use swaps, so every action keeps one", () => {
  const keys = rebind(DEFAULTS.keys, "use", "KeyW");
  expect(keys.use).toBe("KeyW");
  expect(keys.forward).toBe("KeyE");
  expect(new Set(Object.values(keys)).size).toBe(Object.keys(keys).length);
});

test("keys are named as printed", () => {
  expect(["KeyW", "Digit1", "Space", "ArrowUp"].map(keyName)).toEqual(["W", "1", "Space", "↑"]);
});
