import * as THREE from "three";

// Two small textures that repeat without a seam, worked out once: the water and the fire read them
// instead of computing noise per pixel, which is cheaper and does not shimmer far away.

const SIZE = 256;

/** A random direction at every point of an `n` by `n` grid, worked out once: 25 reads a texel. */
const grids = new Map<number, Float32Array>();
function grid(n: number, seed: number): Float32Array {
  const known = grids.get(n * 1e4 + seed);
  if (known) return known;
  const to = new Float32Array(n * n * 2);
  for (let k = 0; k < n * n; k++) {
    let h = Math.imul((k % n) * 374761393 + Math.floor(k / n) * 668265263, 1) ^ seed;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    const a = ((h ^ (h >>> 16)) >>> 0) * (Math.PI / 2 ** 31);
    to[k * 2] = Math.cos(a);
    to[k * 2 + 1] = Math.sin(a);
  }
  grids.set(n * 1e4 + seed, to);
  return to;
}
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** Smooth noise, about -1..1, for x and y in 0..n; it repeats every `n`. */
function perlin(x: number, y: number, n: number, seed: number): number {
  const to = grid(n, seed);
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const [u, v] = [x - i, y - j];
  const [i0, i1, j0, j1] = [i % n, (i + 1) % n, (j % n) * n, ((j + 1) % n) * n];
  const a = to[(j0 + i0) * 2]! * u + to[(j0 + i0) * 2 + 1]! * v;
  const b = to[(j0 + i1) * 2]! * (u - 1) + to[(j0 + i1) * 2 + 1]! * v;
  const c = to[(j1 + i0) * 2]! * u + to[(j1 + i0) * 2 + 1]! * (v - 1);
  const d = to[(j1 + i1) * 2]! * (u - 1) + to[(j1 + i1) * 2 + 1]! * (v - 1);
  const top = a + fade(u) * (b - a);
  return (top + fade(v) * (c + fade(u) * (d - c) - top)) * 1.5;
}

/** Layers of it, at `x`, `y` in repeats; `n`: blobs across one repeat. */
export function fbm(x: number, y: number, n: number, layers: number, seed: number): number {
  let sum = 0;
  for (let k = 0, by = 0.5; k < layers; k++, by /= 2, n *= 2)
    sum += by * perlin((x - Math.floor(x)) * n, (y - Math.floor(y)) * n, n, seed + k * 101);
  return sum;
}

function repeating(texel: (x: number, y: number) => number[]): THREE.DataTexture {
  // half floats: a mirror shows the steps between 8-bit slopes as contour lines
  const data = new Uint16Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++)
      texel(x / SIZE, y / SIZE).forEach((v, k) => {
        data[(y * SIZE + x) * 4 + k] = THREE.DataUtils.toHalfFloat(Math.min(1, Math.max(0, v)));
      });
  const t = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat, THREE.HalfFloatType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

let made: { swirl: THREE.Texture; waves: THREE.Texture } | undefined;

/**
 * `swirl`: clouds (r), other clouds (g), curled strands (b), fine grain (a), all 0..1.
 * `waves`: the slope of rippling water (rg) and slow eddies to push things along (ba), 0.5 = none.
 */
export function noiseMaps() {
  if (made) return made;
  const swirl = repeating((x, y) => {
    const [a, b] = [fbm(x, y, 4, 5, 11), fbm(x, y, 3, 5, 23)];
    const strand = fbm(x + a * 0.16, y + b * 0.16, 6, 4, 37);
    return [
      0.5 + a * 0.75,
      0.5 + b * 0.75,
      (1 - Math.min(1, Math.abs(strand) * 3.2)) ** 1.5,
      0.5 + fbm(x, y, 20, 3, 53) * 0.9,
    ];
  });
  // ripples: many small waves running every way, each a whole number of times across the repeat
  const waves = Array.from({ length: 34 }, (_, k) => {
    const turn = k * 2.399963; // the golden angle: no two alike
    const far = 3 + 19 * ((k * 0.618034) % 1) ** 1.4;
    const [i, j] = [Math.round(Math.cos(turn) * far), Math.round(Math.sin(turn) * far)];
    const along = (n: number, from: number) =>
      Array.from({ length: SIZE }, (_, x) => {
        const w = (2 * Math.PI * n * x) / SIZE + from;
        return [Math.cos(w), Math.sin(w)] as const;
      });
    return { i, j, tall: 1 / (6 + far), x: along(i, k * 1.7), y: along(j, 0) };
  });
  const push = (x: number, y: number) => fbm(x, y, 3, 2, 71);
  const e = 1 / SIZE;
  const rough = repeating((x, y) => {
    let [dx, dy] = [0, 0];
    for (const { i, j, tall, x: a, y: b } of waves) {
      const [p, q] = [a[x * SIZE]!, b[y * SIZE]!];
      const slope = (p[0] * q[0] - p[1] * q[1]) * tall; // the cosine of both angles together
      dx += slope * i;
      dy += slope * j;
    }
    const [here, right, below] = [push(x, y), push(x + e, y), push(x, y + e)];
    return [0.5 + dx * 0.11, 0.5 + dy * 0.11, 0.5 + (below - here) * 32, 0.5 - (right - here) * 32];
  });
  return (made = { swirl, waves: rough });
}
