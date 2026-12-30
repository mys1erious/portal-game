import * as THREE from "three";
import * as classicProps from "./models";
import * as foldawayProps from "./foldaway";
import { grown } from "./fx";
import { PORTAL_H, PORTAL_W } from "./portal";
import type { Robot } from "./robot";
import type { Style } from "./settings";
import { concrete, creamTiles, floorTiles, metalPads, slatePanels, terrazzo } from "./textures";

// The two looks of the game. "classic" is the test-lab look and the default; "foldaway" is our own
// old postal service. Rooms, physics and puzzles are the same in both.

export type Surface = "light" | "dark" | "floor" | "ceiling";
type Kit = {
  props: typeof foldawayProps;
  /** Where portals stick; and where they do not: walls, floors and ceilings. */
  surfaces(): Record<Surface, THREE.MeshStandardMaterial>;
  lamp: [number, number, number]; // the ceiling lamps' colour
  background: number;
  line: number; // edges of glass and cages
  trim: [number, number, number]; // the lit lip of a moving platform
  robot: Robot; // you, seen through a portal or in a mirror
  /** A portal's width and height, 0..1, `age` seconds after its shot landed. */
  grow(age: number): [number, number];
  /** GLSL: colour of the portal's own quad at `q` (1 = the opening's edge). */
  portal: string;
  /** GLSL: light of a grill at `p` metres and `uv`. */
  grill: string;
  /** GLSL: the deadly pool, from depth `thin` (1: shallow) and `shine` (0..1). */
  pool: string;
  poolLight: [number, number, number]; // what it casts on the walls around it (baked)
};

/** How far a portal's quad reaches, 1 being the opening's edge: room for what flies around it. */
export const REACH = 1.5;

const NOISE = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) { return noise(p) * 0.55 + noise(p * 2.1 + 3.7) * 0.3 + noise(p * 4.3 + 9.1) * 0.15; }`;

export const STYLES: Record<Style, Kit> = {
  classic: {
    props: classicProps,
    surfaces: () => ({
      light: concrete(),
      dark: metalPads(),
      floor: floorTiles(),
      ceiling: floorTiles(),
    }),
    lamp: [3.9, 4.1, 4.3],
    background: 0x0c0e10,
    line: 0x3b4046,
    trim: [0.7, 1.0, 1.3],
    robot: { shell: 0xe6e8ea, joints: 0x1d2023, metal: 0x7b8187, eye: 0xff9a2e, cap: false },
    grow: (age) => [grown(age), grown(age)],
    // Portal 1's own, by eye: a ring with a sharp outside, flames licking inward, hotter toward the
    // bottom, and long strokes thrown off it that run around the outside
    portal: /* glsl */ `
      ${NOISE}
      // noise around the rim: \`n\` cells to a turn, so it has no seam
      float around(float turn, float y, float n) {
        vec2 p = vec2(turn * n, y), i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = mod(i.x, n), b = mod(i.x + 1.0, n);
        return mix(mix(hash(vec2(a, i.y)), hash(vec2(b, i.y)), f.x),
                   mix(hash(vec2(a, i.y + 1.0)), hash(vec2(b, i.y + 1.0)), f.x), f.y);
      }
      float strokes(float turn, float d, float n, float speed, float seed) {
        float u = turn * n + time * speed, id = mod(floor(u), n), f = fract(u);
        float h = hash(vec2(id, seed)), t = time * (0.55 + 0.5 * h) + h * 9.0;
        float life = fract(t), g = hash(vec2(id + 3.0, seed + floor(t)));
        float path = 0.012 + g * 0.09 + life * 0.13 + (f - 0.5) * 0.085; // metres from the rim
        float wide = 0.0035 + 0.011 * g * g;
        return smoothstep(wide, wide * 0.25, abs(d - path)) * smoothstep(0.0, 0.35, f)
          * smoothstep(1.0, 0.55, f) * sin(3.1416 * life) * step(0.35, g);
      }
      vec4 look(vec2 q) {
        vec2 half_ = vec2(${(PORTAL_W / 2).toFixed(4)}, ${(PORTAL_H / 2).toFixed(4)}) * grown;
        float r = max(length(q), 1e-3);
        float d = (r - 1.0) * r / length(q / half_); // metres from the rim, < 0 inside
        float turn = atan(q.y, q.x) / 6.2831853 + 0.5;
        float low = smoothstep(0.75, -1.05, q.y);
        vec3 pure = pow(color, vec3(1.45)) * 1.15; // white rooms wash colour out
        vec3 warm = mix(pure, pure + vec3(0.02, 0.34, 0.0), low);
        vec3 hot = mix(warm, vec3(1.0), 0.07) * 1.3;
        // flames: two sizes, both turning, reaching further in where the noise is high
        float big = around(turn + time * 0.035, d * 9.0 + time * 0.9, 13.0);
        float fine = around(turn - time * 0.05 + d * 0.35, d * 26.0 + time * 2.1, 41.0);
        float flame = big * 0.62 + fine * 0.38;
        float deep = 0.052 + 0.15 * flame * flame + 0.014 * low;
        float ring = smoothstep(0.006, -0.004, d) * smoothstep(-deep, -deep * 0.42, d);
        float haze = smoothstep(-deep * 2.3, -deep * 0.5, d) * step(d, 0.0) * (0.2 + 0.5 * fine);
        if (ghost > 0.5) return vec4(color, smoothstep(0.004, 0.0, d) * smoothstep(-0.05, -0.03, d) * 0.45);
        vec3 fire = mix(warm * 0.8, hot, smoothstep(-deep * 0.75, -0.004, d) * (0.55 + 0.6 * fine));
        // not linked yet: the surface itself churns, and it is still a solid wall
        float churn = fbm(q * 2.6 + vec2(fbm(q * 2.0 + time * 0.25) * 2.4, -time * 0.22));
        vec3 closed = color * (0.05 + 0.75 * churn * churn) + hot * 0.12 * smoothstep(0.62, 0.85, churn);
        vec3 seen = open > 0.5 ? texture2D(map, gl_FragCoord.xy / res).rgb : closed;
        vec3 inside_ = mix(seen + color * exp(-age * 9.0) * 0.9, fire, clamp(ring + haze, 0.0, 1.0));
        // outside: smears of the same light, dragged around the rim, and the strokes over them
        float drag = around(turn + time * 0.09 + d * 0.5, d * 62.0, 23.0) * around(turn + time * 0.09, time * 0.35, 7.0);
        float smear = smoothstep(0.26, 0.62, drag) * exp(-max(d, 0.0) * 8.5) * smoothstep(0.0, 0.02, d);
        float line = strokes(turn, d, 9.0, 1.15, 1.0) + strokes(turn, d, 14.0, 1.7, 5.0) + strokes(turn, d, 19.0, 1.35, 9.0);
        float glow = exp(-max(d, 0.0) * 30.0) * 0.32;
        float out_ = clamp(smear * 0.85 + line * 0.95 + glow, 0.0, 1.0) * smoothstep(${REACH.toFixed(2)}, ${(REACH - 0.12).toFixed(2)}, max(abs(q.x), abs(q.y)));
        float solid = smoothstep(0.004, -0.004, d);
        return vec4(mix(mix(pure * 0.85, warm * 1.2, clamp(line + glow, 0.0, 1.0)), inside_, solid), max(solid, out_));
      }`,
    grill: /* glsl */ `
      ${NOISE}
      // short level dashes drifting over a faint sheet
      float dashes(vec2 p, float size, float seed) {
        vec2 g = vec2(p.x / (size * 9.0), p.y / size);
        float row = floor(g.y), way = hash(vec2(row, seed)) - 0.5;
        g.x += time * (0.35 * way + 0.25 * sign(way)) + way * 40.0;
        float h = hash(vec2(floor(g.x), row + seed * 31.0));
        vec2 f = fract(g) - 0.5;
        return step(0.86, h) * smoothstep(0.42, 0.2, abs(f.x)) * smoothstep(0.16, 0.05, abs(f.y))
          * (0.5 + 0.5 * sin(time * (2.0 + 3.0 * h) + h * 90.0));
      }
      vec3 grill(vec2 p, vec2 uv) {
        float sheet = noise(vec2(p.x * 1.6 - time * 0.5, p.y * 2.2 + time * 0.35));
        float line = dashes(p, 0.045, 1.0) + dashes(p + 3.7, 0.03, 2.0) * 0.7;
        return vec3(0.34, 0.74, 1.0) * (0.045 + 0.075 * sheet + 1.5 * line);
      }`,
    pool: "mix(vec3(0.016, 0.020, 0.008), vec3(0.078, 0.080, 0.022), thin) + vec3(0.7, 0.8, 0.8) * shine * 0.16",
    poolLight: [0.02, 0.025, 0.008],
  },
  foldaway: {
    props: foldawayProps,
    surfaces: () => ({
      light: creamTiles(),
      dark: slatePanels(),
      floor: terrazzo(),
      ceiling: slatePanels(),
    }),
    lamp: [4.2, 3.8, 3.1],
    background: 0x0b1213,
    line: 0xc9a36a,
    trim: [1.5, 1.1, 0.55],
    robot: { shell: 0xe6dcc6, joints: 0x24302f, metal: 0xc79a52, eye: 0x35e6a6, cap: true },
    // a letter slot: it opens to its full width first, then the flap goes up
    grow: (age) => [grown(age * 1.9), Math.max(0.035, grown(age * 1.25 - 0.09))],
    // a rounded doorway with a line of light around it
    portal: /* glsl */ `
      vec4 look(vec2 q) {
        vec2 half_ = vec2(${(PORTAL_W / 2).toFixed(4)}, ${(PORTAL_H / 2).toFixed(4)}) * grown;
        vec2 p = q * half_; // metres
        vec2 corner = vec2(min(0.34, min(half_.x, half_.y)));
        vec2 e = abs(p) - half_ + corner;
        float d = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0) - corner.x; // < 0 inside
        float along = atan(p.y * 0.6, p.x);
        float shimmer = 0.5 + 0.5 * sin(along * 6.0 - time * 2.6) * sin(along * 3.0 + time * 1.7);
        float line = smoothstep(0.012, 0.0, abs(d + 0.022) - 0.018);
        if (ghost > 0.5) return vec4(color * 0.9, line * 0.32);
        float inner = exp(min(d + 0.03, 0.0) * 16.0) * step(d, 0.0) * (0.35 + 0.35 * shimmer);
        float outer = max(0.0, exp(-max(d, 0.0) * 34.0) - 0.03) * step(0.0, d) * (0.55 + 0.4 * exp(-age * 3.0));
        // unpaired: a closed door of slow light (and a solid wall, see passThrough)
        float swirl = 0.5 + 0.5 * sin(p.y * 7.0 + sin(p.x * 5.0 + time * 1.2) * 1.6 - time * 1.8);
        vec3 closed = color * (0.10 + 0.22 * swirl);
        vec3 seen = open > 0.5 ? texture2D(map, gl_FragCoord.xy / res).rgb : closed;
        vec3 body = seen + color * (inner * 0.9 + exp(-age * 7.0) * 1.8);
        // as it opens, a bright point runs once around the line
        float lap = fract(along / 6.2831853 + 0.5 - age * 1.15);
        float run = smoothstep(0.72, 1.0, lap) * exp(-age * 2.6);
        vec3 rim = mix(color * 1.9, vec3(2.4), 0.06 + 0.16 * shimmer * smoothstep(0.012, 0.0, abs(d + 0.022)) + run);
        float solid = smoothstep(0.004, -0.004, d);
        return vec4(mix(color * 1.5, mix(body, rim, line), solid), max(solid, outer));
      }`,
    // threads of light falling like a bead curtain
    grill: /* glsl */ `
      ${NOISE}
      vec3 grill(vec2 p, vec2 uv) {
        float col = floor(p.x * 22.0);
        float fall = fract(p.y * 0.7 + time * (0.18 + 0.2 * hash(vec2(col, 1.0))) + hash(vec2(col, 2.0)));
        float bead = smoothstep(0.86, 1.0, fall);
        float thread = smoothstep(0.5, 0.1, abs(fract(p.x * 22.0) - 0.5));
        return vec3(0.36, 0.95, 0.86) * (0.05 + thread * (0.10 + 1.3 * bead));
      }`,
    pool: "mix(vec3(0.26, 0.008, 0.014), vec3(1.15, 0.09, 0.025), thin) + vec3(1.0, 0.8, 0.65) * shine * 0.35",
    poolLight: [1.5, 0.2, 0.05],
  },
};
