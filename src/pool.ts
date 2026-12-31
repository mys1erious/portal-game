import * as THREE from "three";
import type { Box, Level } from "./level";
import { noiseMaps } from "./noise";

// The deadly pool. One flat sheet; everything you see in it is worked out per pixel: ripples, what
// drifts below them, the room mirrored in them (drawn by the game, like the mirror's glass) and the
// scum where it meets the walls. Only the shared clock moves it.

const PER_METRE = 4; // texels of the shore map
const REACH = 1; // metres: further than this from every wall is open water

/** Metres from (x, z) to the nearest wall standing in the pool; negative inside one. */
export function toShore(walls: Box[], x: number, z: number): number {
  let d = REACH;
  for (const { p, s } of walls) {
    const [a, b] = [Math.abs(x - p[0]) - s[0] / 2, Math.abs(z - p[2]) - s[2] / 2];
    d = Math.min(d, Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0));
  }
  return Math.max(-REACH, d);
}

/** `level` in metres; `look`: the style's own `pool()`; `res`: the size of the picture. */
export function makePool(level: Level, look: string, time: { value: number }, res: THREE.Vector2) {
  const y = level.gooY!;
  const fires = (level.things ?? []).flatMap((t) => (t.kind === "incinerator" ? [t.box] : []));
  const walls = [
    ...level.boxes.filter((b) => Math.abs(b.p[1] - y) < b.s[1] / 2),
    ...fires.filter((b) => b.p[1] - b.s[1] / 2 - y < 1), // the burner stands in it
  ];
  const lo = [0, 2].map((k) => Math.min(...level.boxes.map((b) => b.p[k]! - b.s[k]! / 2)));
  const hi = [0, 2].map((k) => Math.max(...level.boxes.map((b) => b.p[k]! + b.s[k]! / 2)));
  const [w, d] = [hi[0]! - lo[0]!, hi[1]! - lo[1]!];
  const [nx, nz] = [Math.ceil(w * PER_METRE), Math.ceil(d * PER_METRE)];
  const data = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const at = toShore(walls, lo[0]! + ((i + 0.5) / nx) * w, lo[1]! + ((j + 0.5) / nz) * d);
      data[j * nx + i] = Math.round((at / REACH) * 127 + 128);
    }
  const shore = new THREE.DataTexture(data, nx, nz, THREE.RedFormat);
  shore.magFilter = shore.minFilter = THREE.LinearFilter;
  shore.unpackAlignment = 1;
  shore.needsUpdate = true;

  const { swirl, waves } = noiseMaps();
  const uniforms = {
    time,
    swirl: { value: swirl },
    waves: { value: waves },
    shore: { value: shore },
    area: { value: new THREE.Vector4(lo[0], lo[1], w, d) },
    map: { value: null as THREE.Texture | null }, // the room, mirrored, as the eye sees it
    res: { value: res },
    on: { value: 0 }, // whether `map` is this eye's
  };
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d),
    new THREE.ShaderMaterial({
      uniforms,
      clipping: true,
      vertexShader: /* glsl */ `
        #include <clipping_planes_pars_vertex>
        varying vec3 vW;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vW = w.xyz;
          vec4 mvPosition = viewMatrix * w;
          #include <clipping_planes_vertex>
          gl_Position = projectionMatrix * mvPosition;
        }`,
      fragmentShader: /* glsl */ `
        #include <clipping_planes_pars_fragment>
        uniform float time, on; uniform vec2 res; uniform vec4 area;
        uniform sampler2D swirl, waves, shore, map;
        varying vec3 vW;

        // Carried along by \`push\` in two turns that fade into each other, so it eddies and never
        // runs off (Vlachos, "Water Flow in Portal 2", SIGGRAPH 2010).
        // \`smooth_\`: leaves the fine grain out.
        vec4 carried(sampler2D t, vec2 uv, vec2 push, float speed, float smooth_) {
          float a = time * speed + texture2D(swirl, uv * 0.31, 3.0).r;
          float one = fract(a), two = fract(a + 0.5);
          return mix(texture2D(t, uv - push * (one - 0.5), smooth_), texture2D(t, uv + 0.37 - push * (two - 0.5), smooth_), abs(2.0 * one - 1.0));
        }
        vec2 slope(vec2 at) { return texture2D(waves, at).rg * 2.0 - 1.0; }

        struct Pool { vec3 body; vec2 lean; float gloss, blur; };
        ${look}

        void main() {
          #include <clipping_planes_fragment>
          vec3 v = cameraPosition - vW;
          float far = length(v);
          v /= far;
          float edge = (texture2D(shore, (vW.xz - area.xy) / area.zw).r * 255.0 - 128.0) / 127.0; // metres from a wall
          vec2 push = texture2D(waves, vW.xz * 0.05).ba * 2.0 - 1.0;
          Pool it = pool(vW.xz, v, edge, push);
          vec3 n = normalize(vec3(-it.lean.x, 1.0, -it.lean.y));
          // the room in it: more of it the flatter you look, bent and smeared by the ripples
          vec2 at = gl_FragCoord.xy / res;
          vec2 bend = (viewMatrix * vec4(it.lean.x, 0.0, it.lean.y, 0.0)).xy * vec2(0.5, 1.1) / (1.0 + far * 0.2);
          vec2 seen = clamp(vec2(1.0 - at.x + bend.x, at.y + bend.y), 0.002, 0.998);
          vec3 room = vec3(0.035, 0.037, 0.036);
          float blur = it.blur + 3.5 / (1.0 + far * 0.25);
          if (on > 0.5) room = textureLod(map, seen, blur).rgb * 0.6 + textureLod(map, seen, blur + 2.0).rgb * 0.4;
          float mirror = min(it.gloss * (0.045 + 0.85 * pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 4.0)), 0.85);
          gl_FragColor = vec4(mix(it.body, min(room, 5.0), mirror), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(lo[0]! + w / 2, y, lo[1]! + d / 2);
  return { mesh, uniforms, shore };
}
