// The game's sounds, drawn sample by sample: things that are struck ring in their own modes, air is
// filtered noise, energy is a gliding tone with a second one inside it. No recordings.
// A tone that slides down below about 200 Hz, or low noise that wobbles, sounds like a body: none here.

export const RATE = 44100;
type Modes = [hz: number, seconds: number, loud: number][]; // seconds: until it has faded by 60 dB
type Pen = ReturnType<typeof pen>;

const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

function pen(b: Float32Array, seed: number, side: number) {
  const same = random(seed); // alike in both ears
  const own = random(seed * 31 + side + 1); // different in each: wide
  const span = (at: number, dur: number) => {
    const from = Math.floor(at * RATE);
    return [from, Math.min(b.length, from + Math.floor(dur * RATE))] as const;
  };
  return {
    rnd: same,

    /** Something hard is hit once. */
    strike(at: number, modes: Modes, loud = 1): void {
      for (const [hz, fade, amp] of modes) {
        const [from, to] = span(at, fade * 1.1);
        const w = (hz * (1 + (same() - 0.5) * 0.012) * 2 * Math.PI) / RATE;
        const phase = same() * 6.28 + side * 0.4;
        for (let i = from; i < to; i++) {
          const t = (i - from) / RATE;
          b[i]! +=
            Math.sin(w * (i - from) + phase) *
            Math.exp((-6.9 * t) / fade) *
            (1 - Math.exp(-t / 0.0005)) *
            amp *
            loud;
        }
      }
    },

    /** Moving air. `hz`: the filter's path from start to end; `rise`: part of `dur` it swells for. */
    air(
      at: number,
      dur: number,
      hz: number[],
      loud: number,
      { q = 0.8, rise = 0.02, fall = 2, kind = "band" as "low" | "band" | "high" } = {},
    ): void {
      const [from, to] = span(at, dur);
      let [s1, s2, g, k, a] = [0, 0, 0, 1 / q, 0];
      for (let i = from; i < to; i++) {
        const u = (i - from) / (dur * RATE);
        if ((i - from) % 32 === 0) {
          const x = u * (hz.length - 1);
          const n = Math.min(hz.length - 2, Math.floor(x));
          const f = hz.length < 2 ? hz[0]! : hz[n]! * (hz[n + 1]! / hz[n]!) ** (x - n);
          g = Math.tan((Math.PI * Math.min(f, RATE * 0.45)) / RATE);
          a = 1 / (1 + g * (g + k));
        }
        const x = own() * 2 - 1;
        const v1 = a * (s1 + g * (x - s2));
        const v2 = s2 + g * v1;
        s1 = 2 * v1 - s1;
        s2 = 2 * v2 - s2;
        const out = kind === "low" ? v2 : kind === "band" ? k * v1 : x - k * v1 - v2;
        b[i]! +=
          out * (u < rise ? Math.sin((u / rise) * 1.571) : ((1 - u) / (1 - rise)) ** fall) * loud;
      }
    },

    /** A tone that glides from `f0` to `f1`; `inner`: how much a second tone bends it (brightness). */
    glide(
      at: number,
      dur: number,
      f0: number,
      f1: number,
      loud: number,
      { inner = 0, ratio = 2, rise = 0.02, fall = 2, curve = 1 } = {},
    ): void {
      const [from, to] = span(at, dur);
      let phase = side * 0.5;
      for (let i = from; i < to; i++) {
        const u = (i - from) / (dur * RATE);
        phase += (2 * Math.PI * f0 * (f1 / f0) ** (u ** curve)) / RATE;
        const e = u < rise ? Math.sin((u / rise) * 1.571) : ((1 - u) / (1 - rise)) ** fall;
        b[i]! += Math.sin(phase + inner * e * Math.sin(phase * ratio)) * e * loud;
      }
    },

    /** Sparks: tiny snaps, `many` a second at the start and none at the end. */
    crackle(at: number, dur: number, many: number, loud: number): void {
      const [from, to] = span(at, dur);
      let last = 0;
      for (let i = from; i < to; i++) {
        const left = 1 - (i - from) / (to - from);
        if (own() > (many * left) / RATE) continue;
        const size = own() ** 2 * loud;
        for (let k = 0; k < 60 && i + k < b.length; k++) {
          const x = own() * 2 - 1;
          b[i + k]! += (x - last) * size * Math.exp(-k / 11);
          last = x;
        }
      }
    },

    /** Everything so far, pushed into a soft ceiling: denser and louder. */
    push(by: number): void {
      for (let i = 0; i < b.length; i++) b[i] = Math.tanh(b[i]! * by);
    },
  };
}

// what things are made of
const bell = (hz: number, fade: number): Modes => [
  [hz, fade, 1],
  [hz * 2.001, fade * 0.6, 0.34],
  [hz * 3.01, fade * 0.3, 0.12],
  [hz * 4.2, fade * 0.14, 0.07],
];
const plate: Modes = [
  [172, 0.16, 0.9],
  [263, 0.2, 0.75],
  [418, 0.17, 0.6],
  [655, 0.13, 0.42],
  [1040, 0.1, 0.3],
  [1710, 0.07, 0.2],
  [2630, 0.045, 0.14],
];
const latch: Modes = [
  [930, 0.035, 0.7],
  [1650, 0.03, 0.8],
  [2870, 0.022, 0.6],
  [4600, 0.014, 0.4],
];
const crate: Modes = [
  [389, 0.42, 0.7],
  [587, 0.48, 0.6],
  [911, 0.4, 0.5],
  [1373, 0.32, 0.36],
  [2210, 0.24, 0.26],
  [3140, 0.16, 0.18],
  [4720, 0.09, 0.1],
];
const spring: Modes = [
  [1320, 0.11, 0.3],
  [2140, 0.09, 0.34],
  [3480, 0.06, 0.22],
];

/** [seconds, peak loudness 0..1, how to draw it, takes (so repeats differ)] */
type Recipe = [seconds: number, peak: number, draw: (p: Pen) => void, takes?: number];
const shot = (k: number): Recipe => [
  0.75,
  0.7,
  (p) => {
    p.strike(0, [[110 * k, 0.11, 1.2], [174 * k, 0.1, 1], [349 * k, 0.07, 0.7]]); // prettier-ignore
    p.air(0, 0.05, [6500, 2400], 1.5, { q: 0.5, rise: 0.01, fall: 2.4 });
    p.push(1.7);
    p.air(0, 0.3, [5200 * k, 1700 * k], 0.62, { q: 1.1, rise: 0.02, fall: 2.8 });
    p.crackle(0.01, 0.22, 900, 0.5);
    p.strike(0.012, bell(1318 * k, 0.5), 0.26);
    p.strike(0.03, bell(1976 * k, 0.42), 0.15);
  },
  2,
];
const bloom = (root: number): Recipe => [
  1.1,
  0.5,
  (p) => {
    p.air(0, 0.55, [420, 2600, 1500], 0.9, { q: 1.7, rise: 0.22, fall: 2.2 });
    for (const [n, k] of [1, 1.5, 2, 3].entries())
      p.strike(0.05 + n * 0.035, bell(root * k, 0.95 - n * 0.1), 0.3 / (1 + n * 0.45));
    p.crackle(0.02, 0.5, 160, 0.35);
  },
  2,
];
const step = (loud: number): Recipe => [
  0.16,
  loud,
  (p) => {
    const k = 0.9 + p.rnd() * 0.2;
    p.air(0, 0.045, [2100 * k, 900 * k], 0.9, { q: 0.7, fall: 3 });
    p.strike(0, [[212 * k, 0.05, 0.8], [331 * k, 0.045, 0.6], [590 * k, 0.03, 0.4]]); // prettier-ignore
    p.air(0.028 + p.rnd() * 0.012, 0.03, [3200 * k, 2200], 0.35, { q: 0.8, fall: 3 }); // the toe
    p.strike(0.004, spring, 0.12);
  },
  6,
];
const tick = (k: number): Recipe => [
  0.2,
  0.45,
  (p) => {
    for (const [at, loud] of [[0, 1], [0.028, 0.45]] as const) // prettier-ignore
      p.strike(at, [[1180 * k, 0.05, 0.7], [2360 * k, 0.06, 1], [3950 * k, 0.045, 0.7], [6100 * k, 0.02, 0.4]], loud); // prettier-ignore
    p.air(0, 0.006, [7000, 5200], 0.8);
  },
];

export const RECIPES = {
  fire0: shot(1),
  fire1: shot(0.84),
  open0: bloom(392),
  open1: bloom(311),
  /** The surface refuses: a dead knock and a spit of sparks. */
  bad: [
    0.35,
    0.4,
    (p) => {
      p.strike(0, [[410, 0.05, 1], [655, 0.04, 0.8], [1180, 0.03, 0.5]]); // prettier-ignore
      p.strike(0.075, [[345, 0.05, 0.8], [560, 0.04, 0.6]]); // prettier-ignore
      p.crackle(0, 0.28, 420, 1.1);
    },
    2,
  ],
  fizzle: [
    1.5,
    0.5,
    (p) => {
      p.air(0, 1.2, [5200, 2600, 7000], 0.8, { q: 3, rise: 0.08, fall: 1.7 });
      p.air(0, 1.1, [900, 1900, 3400], 0.5, { q: 2.4, rise: 0.12, fall: 1.8 });
      p.crackle(0, 1, 900, 0.9);
      for (let n = 0; n < 34; n++) {
        const at = p.rnd() ** 1.5 * 0.95; // it comes apart: grains, higher as they thin out
        p.strike(at, bell(900 + 2600 * at + p.rnd() * 900, 0.22), 0.1 * (1.1 - at));
      }
    },
    2,
  ],
  enter: [
    0.8,
    0.42,
    (p) => {
      p.air(0, 0.62, [900, 2900, 1200], 1, { q: 0.6, rise: 0.3, fall: 2 });
      p.air(0.03, 0.6, [4200, 7500, 5000], 0.4, { q: 0.6, rise: 0.4 });
      p.strike(0.05, bell(587, 0.7), 0.1);
      p.strike(0.09, bell(880, 0.6), 0.08);
    },
    3,
  ],
  pickup: [
    0.6,
    0.42,
    (p) => {
      p.strike(0, crate, 0.35);
      p.strike(0, latch, 0.8);
      p.air(0.01, 0.4, [700, 2600, 1900], 0.55, { q: 2.2, rise: 0.4, fall: 1.6 });
      for (const f of [220, 330, 332])
        p.glide(0.01, 0.42, f * 0.84, f, 0.24, { inner: 1.1, ratio: 2, rise: 0.35, fall: 1.6 });
      p.strike(0.13, latch, 0.45);
    },
  ],
  drop: [
    0.9,
    0.8,
    (p) => {
      p.strike(0, [[151, 0.2, 1], [236, 0.3, 0.7]]); // prettier-ignore
      p.air(0, 0.03, [3000, 1200], 1.2, { fall: 3 });
      p.strike(0, crate, 0.75);
      p.strike(0.085 + p.rnd() * 0.02, crate, 0.3); // it settles
      p.strike(0.15 + p.rnd() * 0.02, crate, 0.14);
    },
    3,
  ],
  press: [
    1.1,
    0.5,
    (p) => {
      p.strike(0, latch, 0.8);
      p.strike(0.035, plate, 0.9);
      p.air(0.03, 0.05, [1900, 900], 0.7, { fall: 3 });
      p.strike(0.12, bell(659, 0.75), 0.42);
      p.strike(0.23, bell(988, 0.85), 0.42);
    },
  ],
  release: [
    0.8,
    0.4,
    (p) => {
      p.strike(0, plate, 0.6);
      p.strike(0.05, latch, 0.7);
      p.strike(0.1, bell(494, 0.6), 0.42);
    },
  ],
  /** A panel slides: latch, a smooth motor under the hiss of its rails, and home. */
  door: [
    1,
    0.42,
    (p) => {
      p.strike(0, latch, 0.8);
      p.air(0.02, 0.62, [1700, 3100, 2100], 0.8, { q: 0.7, rise: 0.25, fall: 0.8 });
      for (const f of [174.6, 261.6, 349.2])
        p.glide(0.02, 0.6, f, f * 1.03, 0.05, { rise: 0.35, fall: 0.8 });
      p.strike(0.6, plate, 0.85);
      p.air(0.6, 0.04, [2000, 1000], 0.6, { fall: 3 });
    },
  ],
  bounce: [
    0.35,
    0.36,
    (p) => {
      p.strike(0, [[1240, 0.2, 0.7], [2110, 0.24, 1], [3370, 0.16, 0.7], [5230, 0.09, 0.4]]); // prettier-ignore
      p.crackle(0, 0.12, 500, 0.7);
    },
    3,
  ],
  caught: [
    1.6,
    0.5,
    (p) => {
      p.strike(0, plate, 0.7);
      p.strike(0.02, latch, 0.6);
      for (const [n, f] of [523, 659, 784, 1047].entries())
        p.strike(0.08 + n * 0.085, bell(f, 1.1), 0.36);
    },
  ],
  /** You break down: a knock, sparks, and your motors run out. */
  death: [
    1.9,
    0.7,
    (p) => {
      p.air(0, 0.03, [5200, 2400], 1.8, { q: 0.5, fall: 1.4 });
      p.strike(0, crate, 1.1);
      p.air(0, 0.6, [2800, 700], 1.2, { q: 0.5, rise: 0.005, fall: 3 });
      p.push(1.6);
      p.crackle(0.03, 1.1, 700, 1);
      for (let n = 0; n < 9; n++) {
        const f = 740 * 0.86 ** n; // the motors cut in and out, lower each time
        p.glide(0.12 + n * 0.1 + n * n * 0.007, 0.075, f, f * 0.97, 0.34 - n * 0.025, { inner: 2.2, ratio: 1.5, rise: 0.08, fall: 0.6 }); // prettier-ignore
      }
      p.strike(0.75, crate, 0.4);
      p.strike(0.98, latch, 0.4);
    },
  ],
  /** One dry round. */
  round: [
    0.5,
    0.9,
    (p) => {
      p.air(0, 0.012, [7600, 4200], 3, { q: 0.4, rise: 0.004, fall: 1 });
      p.strike(0, [[131, 0.09, 1.3], [215, 0.07, 1], [392, 0.05, 0.8]]); // prettier-ignore
      p.air(0, 0.09, [2600, 900], 1.6, { q: 0.4, rise: 0.004, fall: 3 });
      p.push(2.6);
      p.air(0.006, 0.4, [4800, 1500], 0.3, { q: 0.5, rise: 0.01, fall: 4 }); // the room answers
      p.strike(
        0.1 + p.rnd() * 0.05,
        [
          [3100, 0.14, 1],
          [4650, 0.1, 0.7],
        ],
        0.08,
      ); // the shell falls
    },
    4,
  ],
  /** A sentry gives up: three small notes down and a clatter. */
  sentryOff: [
    1.3,
    0.42,
    (p) => {
      for (const [n, f] of [932, 740, 554].entries())
        p.strike(n * 0.15, bell(f, 0.5 + n * 0.2), 0.45);
      p.strike(0.42, plate, 0.7);
      p.strike(0.55, plate, 0.3);
      p.crackle(0.05, 0.5, 90, 0.5);
    },
  ],
  step: step(0.26),
  sneak: step(0.12),
  /** Sprung heels take the fall: a knock, then the springs ring. */
  land: [
    0.7,
    0.8,
    (p) => {
      p.strike(0, [[92, 0.16, 1], [151, 0.13, 0.9], [236, 0.1, 0.7], [418, 0.06, 0.5]]); // prettier-ignore
      p.air(0, 0.06, [2200, 700], 1.2, { fall: 3 });
      for (const [n, k] of [1, 0.55, 0.3].entries())
        p.strike(0.015 + n * 0.07, [[1320, 0.3, 0.6], [1990, 0.34, 0.8], [3480, 0.2, 0.5]], 0.3 * k); // prettier-ignore
    },
    3,
  ],
  tick: tick(1),
  tock: tick(1.42),
  /** The device wakes up in your hands. */
  device: [
    2,
    0.5,
    (p) => {
      p.strike(0, latch, 0.8);
      p.strike(0.06, plate, 0.5);
      p.glide(0.08, 0.9, 262, 784, 0.24, { inner: 1.3, ratio: 2, rise: 0.6, fall: 1.4 });
      p.air(0.1, 0.9, [900, 5200], 0.35, { q: 1.6, rise: 0.7 });
      for (const [n, f] of [523, 784, 1047, 1568].entries())
        p.strike(0.62 + n * 0.05, bell(f, 1.1), 0.24);
    },
  ],
  lock: [
    0.3,
    0.32,
    (p) => {
      p.strike(0, bell(1480, 0.16), 0.8);
      p.strike(0.1, bell(1480, 0.16), 0.8);
    },
  ],
  rocket: [
    1.1,
    0.5,
    (p) => {
      p.air(0, 0.05, [3000, 900], 1.4, { q: 0.5, fall: 2 });
      p.air(0, 1, [2600, 1300, 700], 1, { q: 0.6, rise: 0.05, fall: 1.7 });
      p.air(0, 0.9, [6500, 3500], 0.4, { kind: "high", rise: 0.08 });
      p.push(1.4);
    },
  ],
  boom: [
    2.2,
    0.85,
    (p) => {
      p.air(0, 0.03, [5200, 2400], 2.4, { q: 0.5, fall: 1.4 });
      p.strike(0, [[55, 0.8, 0.6], [83, 0.5, 0.5]]); // prettier-ignore
      p.air(0, 1.9, [3800, 900, 380], 3.2, { kind: "low", q: 0.6, rise: 0.004, fall: 3 });
      p.air(0, 1, [2200, 1200], 1, { q: 0.5, rise: 0.01, fall: 3.4 });
      p.push(1.8);
      p.crackle(0.1, 1.7, 170, 0.8); // what comes down again
      for (let n = 0; n < 7; n++) p.strike(0.35 + p.rnd() * 1.1, latch, 0.14);
    },
    2,
  ],
  glass: [
    1.7,
    0.9,
    (p) => {
      p.air(0, 0.025, [4200, 3000], 2.2, { q: 0.4, fall: 1.4 });
      p.strike(0, [[487, 0.09, 1], [811, 0.12, 0.9], [1390, 0.16, 0.8], [2470, 0.2, 0.6]]); // prettier-ignore
      p.air(0, 0.4, [6200, 8200], 0.7, { kind: "high", rise: 0.01, fall: 3 });
      p.push(1.4);
      for (let n = 0; n < 90; n++) {
        const at = 0.02 + p.rnd() ** 1.8 * 1.1; // shards, then what falls on the floor
        const f = 1700 + p.rnd() ** 1.4 * 7000;
        p.strike(at, [[f, 0.05 + p.rnd() * 0.2, 1], [f * 1.57, 0.06, 0.5]], 0.26 * (1.25 - at)); // prettier-ignore
      }
    },
    2,
  ],
  burn: [
    2.1,
    0.55,
    (p) => {
      p.strike(0, crate, 0.35);
      p.air(0, 1.9, [300, 900, 520], 2, { kind: "low", q: 0.7, rise: 0.1, fall: 1.5 });
      p.air(0, 1.7, [900, 2300, 1300], 0.7, { q: 0.5, rise: 0.14, fall: 1.6 });
      p.push(1.3);
      p.crackle(0.05, 1.8, 330, 1.2);
    },
  ],
  /**
   * The end of a level (game.ts: the doors take 0.6 s, the ride 1.4 s more): two soft bells, the
   * glass door glides home and seals, then you rise out on a clean motor and a chord that opens up.
   */
  elevator: [
    3.4,
    0.5,
    (p) => {
      p.strike(0, bell(1175, 1.5), 0.5);
      p.strike(0.2, bell(880, 1.7), 0.5);
      p.air(0.06, 0.52, [2400, 4200, 3000], 0.2, { q: 0.9, rise: 0.4, fall: 1 });
      p.strike(0.58, plate, 0.32);
      p.air(0.58, 0.22, [5200, 3200], 0.24, { q: 0.7, fall: 2.6 }); // the seal
      for (const d of [0, 0.7])
        p.glide(0.66, 2.1, 220 + d, 330 + d, 0.1, { inner: 0.5, rise: 0.35, fall: 1.4 });
      p.air(0.7, 2, [900, 2300], 0.1, { q: 0.8, rise: 0.4, fall: 1.4 });
      for (const [n, f] of [293.7, 440, 554.4, 659.3, 880].entries())
        p.glide(0.62 + n * 0.12, 2.5 - n * 0.12, f, f * 1.002, 0.085, { inner: 0.35, rise: 0.4 });
    },
  ],
  tap: [0.14, 0.22, (p) => p.strike(0, [[587, 0.1, 1], [1175, 0.06, 0.5], [2350, 0.02, 0.3]])], // prettier-ignore
} satisfies Record<string, Recipe>;

export type Sound = keyof typeof RECIPES;
export type Ears = [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>];

/** How many versions of a sound there are. */
export const takes = (name: Sound) => (RECIPES[name] as Recipe)[3] ?? 1;

/** Draws take number `take` of a sound: left and right. */
export function draw(name: Sound, take = 0): Ears {
  const [seconds, peak, paint] = RECIPES[name] as Recipe;
  const out = [0, 1].map((side) => {
    const b = new Float32Array(Math.ceil(seconds * RATE));
    paint(pen(b, take * 977 + 5, side));
    const end = Math.floor(0.012 * RATE); // never cut off
    for (let i = 1; i <= end; i++) b[b.length - i]! *= i / end;
    return b;
  }) as Ears;
  let top = 1e-6;
  for (const b of out) for (const v of b) top = Math.max(top, Math.abs(v));
  for (const b of out) for (let i = 0; i < b.length; i++) b[i]! *= peak / top;
  return out;
}

/** The sound of a big hard room: a few early echoes, then a tail that grows darker as it dies. */
export function chamber(rate: number, seconds = 2.1): Float32Array<ArrayBuffer>[] {
  return [0, 1].map((side) => {
    const b = new Float32Array(Math.ceil(seconds * rate));
    const rnd = random(71 + side);
    for (const [ms, loud] of [
      [11, 0.5],
      [17, 0.42],
      [23, 0.36],
      [31, 0.3],
      [41, 0.22],
    ] as const)
      // prettier-ignore
      b[Math.floor(((ms + side * 1.7) / 1000) * rate)] = loud * (rnd() < 0.5 ? -1 : 1);
    let low = 0;
    for (let i = Math.floor(0.014 * rate); i < b.length; i++) {
      const t = i / rate;
      const dark = 0.06 + 0.5 * Math.exp(-t * 3.2); // one-pole lowpass, closing
      low += dark * (rnd() * 2 - 1 - low);
      b[i]! += low * Math.exp((-6.9 * t) / seconds) * Math.min(1, (t - 0.014) / 0.03) * 0.5;
    }
    return b;
  });
}
