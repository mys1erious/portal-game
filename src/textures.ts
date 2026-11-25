import * as THREE from "three";

// Lab surfaces drawn on canvases at load: no image files, no outside service.

/** Small seeded random so every load draws the same tiles. */
function rng(seed: number): () => number {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}

function canvasTexture(size: number, draw: (c: CanvasRenderingContext2D) => void, color = true) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  draw(canvas.getContext("2d")!);
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Grid of `n` x `n` tiles; `shade` picks each tile's grey, `seam` is the gap in px. */
function tiles(n: number, shade: (r: () => number) => number, seam: string, gap: number) {
  return canvasTexture(512, (c) => {
    const r = rng(7);
    const s = 512 / n;
    c.fillStyle = seam;
    c.fillRect(0, 0, 512, 512);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const v = shade(r);
        c.fillStyle = `rgb(${v},${v},${v + 2})`;
        c.fillRect(i * s + gap / 2, j * s + gap / 2, s - gap, s - gap);
      }
  });
}

/** Height-like map for the seams: grooves read as lines under light. */
function seamBump(n: number, gap: number) {
  return canvasTexture(
    512,
    (c) => {
      const s = 512 / n;
      c.fillStyle = "#000";
      c.fillRect(0, 0, 512, 512);
      c.fillStyle = "#fff";
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) c.fillRect(i * s + gap / 2, j * s + gap / 2, s - gap, s - gap);
    },
    false,
  );
}

// One texture repeat covers TILE metres. White: 2 x 2 tiles of 0.5 m. Metal: one 1 m plate.
export const TILE = 1;

/** White glossy tiles: portals stick here. */
export const whiteTiles = new THREE.MeshStandardMaterial({
  map: tiles(2, (r) => 196 + Math.floor(r() * 16), "#6f747b", 8),
  bumpMap: seamBump(2, 6),
  bumpScale: 1.5,
  roughness: 0.35,
});

/** Dark brushed metal plates with corner bolts: portals do not stick here. */
export const metalPlates = new THREE.MeshStandardMaterial({
  map: canvasTexture(512, (c) => {
    const r = rng(3);
    c.fillStyle = "#3d4249";
    c.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 512; y += 2) {
      c.fillStyle = `rgba(255,255,255,${r() * 0.035})`; // brushed streaks
      c.fillRect(0, y, 512, 1);
    }
    c.strokeStyle = "#1d2025";
    c.lineWidth = 6;
    c.strokeRect(3, 3, 506, 506);
    c.fillStyle = "#6b7078";
    for (const [x, y] of [
      [24, 24],
      [488, 24],
      [24, 488],
      [488, 488],
    ]) {
      c.beginPath();
      c.arc(x!, y!, 7, 0, Math.PI * 2);
      c.fill();
    }
  }),
  bumpMap: seamBump(1, 12),
  bumpScale: 2,
  roughness: 0.55,
  metalness: 0.6,
});

/**
 * Sets a box geometry's UVs from world position (box centred at `at`) so tiles keep one size
 * and line up from box to box, whatever each box's size.
 */
export function worldUVs(geo: THREE.BoxGeometry, at: THREE.Vector3): void {
  const pos = geo.getAttribute("position");
  const nrm = geo.getAttribute("normal");
  const uv = geo.getAttribute("uv");
  for (let i = 0; i < pos.count; i++) {
    const p = [pos.getX(i) + at.x, pos.getY(i) + at.y, pos.getZ(i) + at.z];
    const n = [Math.abs(nrm.getX(i)), Math.abs(nrm.getY(i)), Math.abs(nrm.getZ(i))];
    const [a, b] = n[0]! > 0.5 ? [2, 1] : n[1]! > 0.5 ? [0, 2] : [0, 1];
    uv.setXY(i, p[a]! / TILE, p[b]! / TILE);
  }
  uv.needsUpdate = true;
}
