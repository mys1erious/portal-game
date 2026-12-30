import { CELL, type Box, type Level, type V3 } from "./level";

// Baked light. Each level's static boxes get one lightmap: a small texture that holds how much
// light reaches every spot, computed ahead of time by scripts/bake.mjs (path traced from the
// ceiling lamps) and drawn at no cost in play, portal views included. This file holds what the
// baker and the game must agree on: where the lamps are and where each box face sits in the map.

/** Lightmap texels per metre. */
const DENSITY = 8 / CELL;
/** Stored light = real light / LIGHT_MAX, sRGB-encoded in 8 bits. */
export const LIGHT_MAX = 12;

/** A ceiling lamp: the centre of its lit face (looking down) and its size along x and z. */
export type Lamp = { p: V3; s: [number, number] };

const solidAt = (boxes: Box[], x: number, y: number, z: number) =>
  boxes.some(
    (b) =>
      !b.glass &&
      Math.abs(x - b.p[0]) < b.s[0] / 2 &&
      Math.abs(y - b.p[1]) < b.s[1] / 2 &&
      Math.abs(z - b.p[2]) < b.s[2] / 2,
  );

/** Lays strip lamps on every ceiling with a room under it. Level in metres. */
export function lamps(level: Level): Lamp[] {
  const out: Lamp[] = [];
  const { boxes } = level;
  for (const b of boxes) {
    if (b.glass || b.portal || b.s[0] < 1.4 * CELL || b.s[2] < 1.4 * CELL) continue;
    const y = b.p[1] - b.s[1] / 2;
    const nx = Math.max(1, Math.round(b.s[0] / (4 * CELL)));
    const nz = Math.max(1, Math.round(b.s[2] / (4 * CELL)));
    const long = b.s[0] >= b.s[2]; // strips run along the longer side
    const run = Math.min(2.2 * CELL, (long ? b.s[0] / nx : b.s[2] / nz) * 0.6);
    const wide = 0.28 * CELL;
    for (let i = 0; i < nx; i++)
      for (let k = 0; k < nz; k++) {
        const x = b.p[0] - b.s[0] / 2 + ((i + 0.5) * b.s[0]) / nx;
        const z = b.p[2] - b.s[2] / 2 + ((k + 0.5) * b.s[2]) / nz;
        const [sx, sz] = long ? [run, wide] : [wide, run];
        // the strip and two cells under it must be open air
        const open = [0.05, 0.6, 1.2, 1.8].every((d) =>
          [-0.5, 0, 0.5].every(
            (e) => !solidAt(boxes, x + (long ? e * sx : 0), y - d * CELL, z + (long ? 0 : e * sz)),
          ),
        );
        if (open) out.push({ p: [x, y, z], s: [sx, sz] });
      }
  }
  return out;
}

/** Where a box face sits in the lightmap, in texels (the outer texel ring is padding). */
export type Rect = { x: number; y: number; w: number; h: number };

/** Packs six faces per box (three.js BoxGeometry order: +x -x +y -y +z -z) into shelves. */
export function atlas(boxes: Box[]): { size: number; rects: Rect[] } {
  const faces = boxes.flatMap(({ s: [x, y, z] }) =>
    [
      [z, y],
      [z, y],
      [x, z],
      [x, z],
      [x, y],
      [x, y],
    ].map(([w, h]) => ({
      w: Math.max(2, Math.ceil(w! * DENSITY)) + 2,
      h: Math.max(2, Math.ceil(h! * DENSITY)) + 2,
    })),
  );
  const order = faces.map((_, i) => i).sort((a, b) => faces[b]!.h - faces[a]!.h);
  for (let size = 256; ; size *= 2) {
    const rects: Rect[] = [];
    let [x, y, shelf] = [0, 0, 0];
    for (const i of order) {
      const f = faces[i]!;
      if (x + f.w > size) {
        x = 0;
        y += shelf;
        shelf = 0;
      }
      rects[i] = { x, y, ...f };
      x += f.w;
      shelf = Math.max(shelf, f.h);
    }
    if (y + shelf <= size && faces.every((f) => f.w <= size)) return { size, rects };
  }
}

/** Changes when a level's static geometry does: a baked map with another key is out of date. */
export function lightKey(level: Level): string {
  let h = 2166136261;
  const text = JSON.stringify([level.boxes, level.gooY ?? null]);
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}
