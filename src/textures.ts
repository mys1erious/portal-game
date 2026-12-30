import * as THREE from "three";
import { CELL } from "./level";

// Wall and floor surfaces, drawn on canvases the first time a style needs them: no image files, no
// outside service. In both styles light means a portal sticks here and dark means it does not.

/** Small seeded random so every load draws the same surfaces. */
function rng(seed: number): () => number {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}

const once = <T>(make: () => T): (() => T) => {
  let made: T | undefined;
  return () => (made ??= make());
};

const SIZE = 512;
/** `cells`: how many grid cells one repeat covers. */
function canvasTexture(
  draw: (c: CanvasRenderingContext2D) => void,
  { color = true, cells = 1 } = {},
) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE * cells;
  draw(canvas.getContext("2d")!);
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.repeat.setScalar(1 / cells);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// One texture repeat covers one grid cell, so seams line up with every wall, ledge and panel.
export const TILE = CELL;

/** Stains and wear: soft blots drawn at every wrap, so repeats join without a cut. */
function blots(
  c: CanvasRenderingContext2D,
  seed: number,
  n: number,
  size: number,
  tones: string[],
) {
  const r = rng(seed);
  const W = c.canvas.width;
  for (let k = 0; k < n; k++) {
    const [x, y, s] = [r() * W, r() * W, size * (0.25 + r())];
    const tone = tones[Math.floor(r() * tones.length)]!;
    for (const dx of [-W, 0, W])
      for (const dy of [-W, 0, W]) {
        if (Math.abs(x + dx - W / 2) > W / 2 + s || Math.abs(y + dy - W / 2) > W / 2 + s) continue;
        const g = c.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, s);
        g.addColorStop(0, tone);
        g.addColorStop(1, tone.replace(/[\d.]+\)$/, "0)"));
        c.fillStyle = g;
        c.fillRect(x + dx - s, y + dy - s, 2 * s, 2 * s);
      }
  }
}
/** Calls `draw` for every panel of a 2 x 2 cell texture. */
function panels(draw: (x: number, y: number, w: number, h: number) => void) {
  for (const x of [0, SIZE]) for (const y of [0, SIZE]) draw(x, y, SIZE, SIZE);
}

/** Pale concrete panels, a little worn, with thin dark seams: portals stick here. */
export const concrete = once(
  () =>
    new THREE.MeshStandardMaterial({
      map: canvasTexture(
        (c) => {
          const r = rng(5);
          c.fillStyle = "#c6c8c5";
          c.fillRect(0, 0, 2 * SIZE, 2 * SIZE);
          panels((x, y, w, h) => {
            const v = Math.floor(r() * 9) - 4;
            c.fillStyle = v > 0 ? `rgba(255,255,255,${v * 0.012})` : `rgba(0,0,0,${-v * 0.012})`;
            c.fillRect(x, y, w, h);
          });
          blots(c, 21, 60, 190, [
            "rgba(255,255,255,0.05)",
            "rgba(70,74,78,0.05)",
            "rgba(110,100,84,0.04)",
          ]);
          blots(c, 22, 260, 26, ["rgba(60,62,66,0.05)", "rgba(255,255,255,0.05)"]);
          for (let k = 0; k < 70; k++) {
            // streaks that ran down from the seam above
            const [x, y, h] = [r() * 2 * SIZE, r() > 0.5 ? SIZE : 0, (0.3 + r() * 0.7) * SIZE];
            const g = c.createLinearGradient(0, y, 0, y + h);
            g.addColorStop(0, r() > 0.35 ? "rgba(66,74,78,0.09)" : "rgba(255,255,255,0.12)");
            g.addColorStop(1, "rgba(128,128,128,0)");
            c.fillStyle = g;
            c.fillRect(x, y, 3 + r() * 26, h);
          }
          for (let k = 0; k < 5200; k++) {
            c.fillStyle = r() > 0.5 ? "rgba(40,42,46,0.10)" : "rgba(255,255,255,0.12)";
            c.fillRect(r() * 2 * SIZE, r() * 2 * SIZE, 1 + r() * 2, 1 + r() * 2);
          }
          panels((x, y, w, h) => {
            c.strokeStyle = "rgba(255,255,255,0.28)"; // a worn edge catches the light
            c.lineWidth = 3;
            c.strokeRect(x + 6, y + 6, w - 12, h - 12);
            c.strokeStyle = "#5c6063";
            c.lineWidth = 8;
            c.strokeRect(x, y, w, h);
          });
        },
        { cells: 2 },
      ),
      bumpMap: canvasTexture(
        (c) => {
          c.fillStyle = "#e8e8e8";
          c.fillRect(0, 0, 2 * SIZE, 2 * SIZE);
          blots(c, 23, 300, 40, ["rgba(0,0,0,0.05)", "rgba(255,255,255,0.08)"]);
          c.filter = "blur(2px)";
          c.strokeStyle = "#000";
          c.lineWidth = 12;
          panels((x, y, w, h) => c.strokeRect(x, y, w, h));
        },
        { color: false, cells: 2 },
      ),
      bumpScale: 1.4,
      roughness: 0.62,
    }),
);

/** The pads of a 4 x 4 cell metal wall, as x, y and width: large ones with smaller ones between. */
const PADS = [
  [0, 0, 2],
  [2, 0, 1],
  [3, 0, 1],
  [2, 1, 1],
  [3, 1, 1],
  [2, 2, 2],
  [0, 2, 1],
  [1, 2, 1],
  [0, 3, 1],
  [1, 3, 0.5],
  [1.5, 3, 0.5],
  [1, 3.5, 0.5],
  [1.5, 3.5, 0.5],
].map(([x, y, w]) => [x! * SIZE, y! * SIZE, w! * SIZE] as const);

/** Dark metal pads, puffed like cushions, with worn edges: portals do not stick here. */
export const metalPads = once(
  () =>
    new THREE.MeshStandardMaterial({
      map: canvasTexture(
        (c) => {
          const r = rng(3);
          c.fillStyle = "#5f6162";
          c.fillRect(0, 0, 4 * SIZE, 4 * SIZE);
          for (const [x, y, w] of PADS) {
            const v = r();
            c.fillStyle = v > 0.5 ? `rgba(255,255,255,${v * 0.05})` : `rgba(0,0,0,${v * 0.16})`;
            c.fillRect(x, y, w, w);
          }
          blots(c, 31, 260, 170, [
            "rgba(0,0,0,0.09)",
            "rgba(150,132,108,0.07)",
            "rgba(255,255,255,0.05)",
          ]);
          blots(c, 32, 520, 30, ["rgba(0,0,0,0.08)", "rgba(190,180,165,0.06)"]);
          for (const [x, y, w] of PADS) {
            for (const [wide, tone] of [
              [44, "rgba(74,58,42,0.10)"], // rust and dirt gather at the seams
              [34, "rgba(70,54,40,0.12)"],
              [24, "rgba(60,46,34,0.2)"],
              [10, "#17181a"],
            ] as const) {
              c.strokeStyle = tone;
              c.lineWidth = wide;
              c.strokeRect(x, y, w, w);
            }
          }
        },
        { cells: 4 },
      ),
      bumpMap: canvasTexture(
        (c) => {
          c.fillStyle = "#000";
          c.fillRect(0, 0, 4 * SIZE, 4 * SIZE);
          // each pad rises from its seam over the same distance, then stays nearly flat
          for (const [x, y, w] of PADS)
            for (let k = 0; k < 48; k++) {
              const inset = 5 + (k / 48) * Math.min(w * 0.45, SIZE * 0.42);
              const v = Math.round(250 * Math.sin((((k + 1) / 48) * Math.PI) / 2));
              c.fillStyle = `rgb(${v},${v},${v})`;
              c.beginPath();
              c.roundRect(x + inset, y + inset, w - 2 * inset, w - 2 * inset, 10 + k * 2);
              c.fill();
            }
          c.filter = "blur(9px)"; // no steps
          c.drawImage(c.canvas, 0, 0);
          c.filter = "none";
          blots(c, 33, 600, 60, ["rgba(0,0,0,0.05)", "rgba(255,255,255,0.05)"]); // dents
        },
        { color: false, cells: 4 },
      ),
      bumpScale: 4,
      roughness: 0.42,
      metalness: 0.35,
    }),
);

/** Dark floor tiles, half a cell each: portals do not stick here. */
export const floorTiles = once(
  () =>
    new THREE.MeshStandardMaterial({
      map: canvasTexture(
        (c) => {
          const r = rng(8);
          c.fillStyle = "#676b6e";
          c.fillRect(0, 0, 2 * SIZE, 2 * SIZE);
          const tiles = Array.from({ length: 16 }, (_, k) => [k % 4, Math.floor(k / 4)] as const);
          const h = SIZE / 2;
          for (const [x, y] of tiles) {
            const v = r();
            c.fillStyle = v > 0.5 ? `rgba(255,255,255,${v * 0.06})` : `rgba(0,0,0,${v * 0.2})`;
            c.fillRect(x * h, y * h, h, h);
          }
          blots(c, 41, 90, 150, ["rgba(0,0,0,0.07)", "rgba(200,210,215,0.05)"]);
          blots(c, 42, 260, 22, ["rgba(0,0,0,0.07)", "rgba(255,255,255,0.05)"]);
          c.strokeStyle = "#2b2e31";
          c.lineWidth = 9;
          for (const [x, y] of tiles) c.strokeRect(x * h, y * h, h, h);
        },
        { cells: 2 },
      ),
      roughness: 0.5,
      metalness: 0.1,
    }),
);

/** 2 x 2 glazed tiles with slightly different shades, a thin warm grout and faint speckle. */
export const creamTiles = once(
  () =>
    new THREE.MeshStandardMaterial({
      map: canvasTexture((c) => {
        const r = rng(7);
        c.fillStyle = "#a99c86";
        c.fillRect(0, 0, SIZE, SIZE);
        const s = SIZE / 2;
        for (let i = 0; i < 2; i++)
          for (let j = 0; j < 2; j++) {
            const v = 224 + Math.floor(r() * 14);
            c.fillStyle = `rgb(${v + 6},${v - 1},${v - 17})`;
            c.beginPath();
            c.roundRect(i * s + 3, j * s + 3, s - 6, s - 6, 6);
            c.fill();
          }
        for (let k = 0; k < 900; k++) {
          c.fillStyle = `rgba(120,96,64,${r() * 0.1})`;
          c.fillRect(r() * SIZE, r() * SIZE, 1 + r() * 2, 1 + r() * 2);
        }
      }),
      bumpMap: canvasTexture(
        (c) => {
          c.fillStyle = "#000";
          c.fillRect(0, 0, SIZE, SIZE);
          c.filter = "blur(2px)";
          c.fillStyle = "#fff";
          const s = SIZE / 2;
          for (let i = 0; i < 2; i++)
            for (let j = 0; j < 2; j++) c.fillRect(i * s + 5, j * s + 5, s - 10, s - 10);
        },
        { color: false },
      ),
      bumpScale: 1.2,
      roughness: 0.28,
    }),
);

/** Slate-green panelling: one framed panel per cell with a brass pin in each corner. */
export const slatePanels = once(
  () =>
    new THREE.MeshStandardMaterial({
      map: canvasTexture((c) => {
        const r = rng(3);
        c.fillStyle = "#435c5b";
        c.fillRect(0, 0, SIZE, SIZE);
        for (let y = 0; y < SIZE; y += 2) {
          c.fillStyle = `rgba(${r() > 0.5 ? "255,255,255" : "0,0,0"},${r() * 0.035})`; // brushed grain
          c.fillRect(0, y, SIZE, 1);
        }
        c.fillStyle = "rgba(255,255,255,0.045)";
        c.fillRect(38, 38, SIZE - 76, SIZE - 76); // raised field
        c.strokeStyle = "#1c2a2b";
        c.lineWidth = 7;
        c.strokeRect(0, 0, SIZE, SIZE);
        c.strokeStyle = "rgba(10,18,18,0.55)";
        c.lineWidth = 3;
        c.strokeRect(38, 38, SIZE - 76, SIZE - 76);
        c.fillStyle = "#a98a56";
        for (const x of [20, SIZE - 20])
          for (const y of [20, SIZE - 20]) {
            c.beginPath();
            c.arc(x, y, 5, 0, Math.PI * 2);
            c.fill();
          }
      }),
      bumpMap: canvasTexture(
        (c) => {
          c.fillStyle = "#777";
          c.fillRect(0, 0, SIZE, SIZE);
          c.filter = "blur(2px)";
          c.strokeStyle = "#000";
          c.lineWidth = 10;
          c.strokeRect(0, 0, SIZE, SIZE);
          c.fillStyle = "#fff";
          c.fillRect(40, 40, SIZE - 80, SIZE - 80);
        },
        { color: false },
      ),
      bumpScale: 1.6,
      roughness: 0.5,
      metalness: 0.15,
    }),
);

/** Dark terrazzo for floors no door sticks to: stone chips in slabs, thin brass between them. */
export const terrazzo = once(
  () =>
    new THREE.MeshStandardMaterial({
      map: canvasTexture((c) => {
        const r = rng(11);
        c.fillStyle = "#56615c";
        c.fillRect(0, 0, SIZE, SIZE);
        const chips = ["#b5ae98", "#7c8d86", "#33433f", "#c2a877", "#8a8676", "#5b6f68"];
        for (let k = 0; k < 1500; k++) {
          const [x, y, s] = [r() * SIZE, r() * SIZE, 1.5 + r() ** 3 * 9];
          c.fillStyle = chips[Math.floor(r() * chips.length)]!;
          c.globalAlpha = 0.35 + r() * 0.5;
          // drawn at every wrap, so slabs join without a cut
          for (const dx of [-SIZE, 0, SIZE])
            for (const dy of [-SIZE, 0, SIZE]) {
              c.beginPath();
              for (let i = 0; i < 5; i++) {
                const a = (i / 5) * Math.PI * 2 + s;
                const l = s * (0.6 + 0.4 * Math.sin(i * 2.4 + x));
                c.lineTo(x + dx + Math.cos(a) * l, y + dy + Math.sin(a) * l);
              }
              c.fill();
            }
        }
        c.globalAlpha = 1;
        c.strokeStyle = "#15201f";
        c.lineWidth = 10;
        c.strokeRect(0, 0, SIZE, SIZE);
        c.strokeStyle = "#a3854f";
        c.lineWidth = 6;
        c.strokeRect(0, 0, SIZE, SIZE);
      }),
      roughness: 0.3,
    }),
);

/** Soft round dot: sparks, contact shadows. */
export const softDot = canvasTexture((c) => {
  const g = c.createRadialGradient(SIZE / 2, SIZE / 2, 0, SIZE / 2, SIZE / 2, SIZE / 2);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.35, "rgba(255,255,255,0.55)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  c.fillStyle = g;
  c.fillRect(0, 0, SIZE, SIZE);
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
