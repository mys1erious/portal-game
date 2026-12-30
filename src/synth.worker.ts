import { RECIPES, draw, takes, type Sound } from "./synth";

// Draws every sound once, away from the frame loop: the long ones take more than a frame.
for (const name of Object.keys(RECIPES) as Sound[])
  for (let n = 0; n < takes(name); n++) {
    const ears = draw(name, n);
    postMessage([name, n, ears], { transfer: ears.map((b) => b.buffer) });
  }
