import * as THREE from "three";
import type { Box } from "./level";
import { noiseMaps } from "./noise";

// Fire that fills a box, the way Portal 1 does it: many ragged tongues, each a small picture that
// always faces you, burning up from a bed of coals, with soot above and embers thrown out. Where
// each one stands and how far it has burnt follow from the shared clock alone.

/** One stratified spot per part, so a fire of any size has no bare patches: x, z, start, size. */
function parts(n: number, wide: number, deep: number, kind: number): number[] {
  const cols = Math.max(1, Math.round(Math.sqrt((n * wide) / deep)));
  const rows = Math.ceil(n / cols);
  const roll = (k: number) => (Math.sin(k * 127.1 + kind * 311.7) * 43758.5453) % 1;
  return Array.from({ length: n }, (_, k) => [
    ((k % cols) + 0.5 + roll(k) * 0.5) / cols - 0.5,
    (Math.floor(k / cols) + 0.5 + roll(k + 0.3) * 0.5) / rows - 0.5,
    Math.abs(roll(k + 0.6)),
    Math.abs(roll(k + 0.9)),
    kind,
  ]).flat();
}

export function makeFire({ p, s }: Box, time: { value: number }) {
  const [wide, tall, deep] = s;
  const room = wide * deep;
  const count = (perMetre: number) => Math.ceil(room * perMetre);
  // soot first, then the flames over it, then the embers
  const all = [
    ...parts(count(0.5), wide, deep, 1),
    ...parts(count(2.6), wide, deep, 0),
    ...parts(count(2.2), wide, deep, 2),
  ];
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3),
  );
  geo.setIndex([0, 1, 2, 2, 1, 3]);
  const data = new THREE.InstancedInterleavedBuffer(new Float32Array(all), 5);
  geo.setAttribute("seed", new THREE.InterleavedBufferAttribute(data, 4, 0));
  geo.setAttribute("kind", new THREE.InterleavedBufferAttribute(data, 1, 4));
  geo.instanceCount = all.length / 5;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Math.hypot(wide, tall * 2, deep) / 2);

  const { swirl } = noiseMaps();
  const uniforms = {
    time,
    swirl: { value: swirl },
    room: { value: new THREE.Vector3(...s) },
    mid: { value: new THREE.Vector3(...p) },
  };
  const fire = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      uniforms,
      clipping: true,
      transparent: true,
      depthWrite: false,
      // light added on top, and what is behind held back by `a`: flames that overlap keep their
      // shapes instead of adding up to white
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        #include <clipping_planes_pars_vertex>
        uniform float time; uniform vec3 room;
        attribute vec4 seed; attribute float kind;
        varying vec2 q, size; varying vec3 at; varying vec4 one; varying float life;
        vec4 roll(vec2 k) { return fract(sin(vec4(dot(k, vec2(12.99, 78.23)), dot(k, vec2(39.35, 11.14)), dot(k, vec2(73.16, 52.23)), dot(k, vec2(27.17, 91.73)))) * 43758.5453); }
        void main() {
          // each burns out and starts again somewhere near
          float rate = kind < 0.5 ? 0.75 + 0.45 * seed.w : kind < 1.5 ? 0.28 : 0.45 + 0.3 * seed.w;
          float turns = time * rate + seed.z * 7.0;
          life = fract(turns);
          vec4 dice = roll(seed.xy * 9.0 + floor(turns));
          one = vec4(dice.xyz, kind);
          vec3 base = vec3((seed.xy + (dice.xy - 0.5) * 0.22) * room.xz, 0.0).xzy;
          float middle = 1.0 - 0.45 * smoothstep(0.15, 0.55, max(abs(seed.x), abs(seed.y)));
          base.y = -room.y * 0.5;
          if (kind < 0.5) {
            float h = room.y * (0.30 + 0.62 * dice.z * dice.z) * middle * (0.45 + 0.55 * smoothstep(0.0, 0.35, life));
            size = vec2(min(0.30 * h + 0.35, 1.05), h);
            base.y += life * life * h * 0.45 - 0.1;
          } else if (kind < 1.5) {
            size = vec2(0.9 + 1.1 * life, 1.6 + 1.8 * life);
            base.xz *= 0.75;
            base.y += room.y * (0.35 + 0.85 * life);
          } else {
            float up = life * (1.0 - 0.3 * life);
            base.xz += vec2(sin(life * 9.0 + dice.x * 6.3), cos(life * 7.0 + dice.y * 6.3)) * 0.22 * life;
            base.y += room.y * (0.05 + up * (0.6 + 0.8 * dice.z));
            size = vec2(0.012, 0.05 + 0.05 * dice.w);
          }
          // turned to the eye around the upright, and laid back only when seen from above
          vec3 to = normalize((inverse(modelViewMatrix) * vec4(0.0, 0.0, 0.0, 1.0)).xyz - base - vec3(0.0, size.y * 0.4, 0.0));
          vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), to) + vec3(1e-4, 0.0, 0.0));
          vec3 up = normalize(mix(vec3(0.0, 1.0, 0.0), cross(to, right), smoothstep(0.35, 0.95, abs(to.y))));
          q = vec2(position.x, position.y);
          at = base + right * position.x * size.x + up * position.y * size.y;
          vec4 mvPosition = modelViewMatrix * vec4(at, 1.0);
          #include <clipping_planes_vertex>
          gl_Position = projectionMatrix * mvPosition;
        }`,
      fragmentShader: /* glsl */ `
        #include <clipping_planes_pars_fragment>
        uniform float time; uniform vec3 room; uniform sampler2D swirl;
        varying vec2 q, size; varying vec3 at; varying vec4 one; varying float life;
        void main() {
          #include <clipping_planes_fragment>
          vec2 side = room.xz * 0.5 - abs(at.xz); // never cut off by a wall or by the coals
          float soft = smoothstep(-0.05, 0.3, min(side.x, side.y)) * smoothstep(0.03, 0.32, at.y + room.y * 0.5);
          vec2 m = vec2(q.x * size.x, q.y * size.y); // metres
          if (one.w > 1.5) { // an ember
            float spark = smoothstep(1.0, 0.2, abs(q.x)) * smoothstep(0.0, 0.4, q.y) * smoothstep(1.0, 0.6, q.y);
            spark *= smoothstep(1.0, 0.55, life) * (0.6 + 0.4 * sin(time * 23.0 + one.x * 40.0));
            gl_FragColor = vec4(mix(vec3(4.5, 1.7, 0.35), vec3(2.2, 0.3, 0.03), life) * spark, spark * 0.5);
          } else if (one.w > 0.5) { // soot
            vec2 r = vec2(q.x, q.y * 2.0 - 1.0);
            float n = texture2D(swirl, m * 0.16 + one.xy - vec2(0.0, time * 0.10)).r;
            float puff = smoothstep(0.25, 0.9, (1.0 - length(r)) + (n - 0.5) * 1.6) * sin(3.1416 * life) * soft;
            gl_FragColor = vec4(vec3(0.030, 0.013, 0.007) * (1.0 - life) * puff, puff * 0.34);
          } else {
            // the tongue leans and curls more the higher it gets
            float bend = texture2D(swirl, vec2(m.x * 0.05, m.y * 0.12 - time * 0.30) + one.xy).r - 0.5;
            float x = q.x + bend * 2.6 * q.y;
            vec2 k = vec2(x * size.x, m.y);
            vec3 lick = texture2D(swirl, k * vec2(0.30, 0.17) + one.yz * 3.0 - vec2(0.0, time * 0.62)).rgb;
            vec3 tear = texture2D(swirl, k * vec2(0.75, 0.42) + one.xz * 5.0 - vec2(bend * 0.2, time * 1.15)).rgb;
            float n = lick.r * 0.55 + tear.g * 0.45 + (tear.b - 0.35) * 0.16;
            float wide = pow(max(1.0 - q.y, 0.0), 0.75) * smoothstep(-0.12, 0.22, q.y) * 0.86;
            float body = 1.0 - abs(x) / max(wide, 0.02);
            float f = body * 0.95 + (n - 0.5) * (1.6 + 1.6 * q.y) - 0.30 * q.y - 0.55 * life * life - 0.12;
            float a = smoothstep(0.0, 0.22, f) * smoothstep(0.0, 0.10, life) * smoothstep(1.0, 0.72, life) * soft * smoothstep(0.0, 0.07, q.y);
            float heat = smoothstep(0.05, 1.05, f + 0.22 * (tear.b - 0.3) - 0.25 * q.y);
            vec3 c = mix(vec3(0.42, 0.030, 0.004), vec3(1.25, 0.26, 0.020), smoothstep(0.0, 0.38, heat));
            c = mix(c, vec3(2.3, 1.05, 0.20), smoothstep(0.34, 0.95, heat));
            gl_FragColor = vec4(c * a, a * (0.40 + 0.35 * heat));
          }
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  fire.position.set(...p);
  fire.renderOrder = 3;

  // the bed: coals that breathe between cold ones, in a dark tray
  const coals = new THREE.Mesh(
    new THREE.PlaneGeometry(wide, deep).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      uniforms,
      clipping: true,
      vertexShader: /* glsl */ `
        #include <clipping_planes_pars_vertex>
        varying vec3 at;
        void main() {
          at = position;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          #include <clipping_planes_vertex>
          gl_Position = projectionMatrix * mvPosition;
        }`,
      fragmentShader: /* glsl */ `
        #include <clipping_planes_pars_fragment>
        uniform float time; uniform vec3 room; uniform sampler2D swirl; varying vec3 at;
        void main() {
          #include <clipping_planes_fragment>
          vec2 p = at.xz;
          vec4 big = texture2D(swirl, p * 0.33), small = texture2D(swirl, p.yx * 0.9 + 0.3);
          float lump = big.r * 0.5 + small.r * 0.5;
          float breath = texture2D(swirl, p * 0.12 + vec2(time * 0.03, -time * 0.021)).g;
          float crack = smoothstep(0.58, 0.38, lump + (small.a - 0.5) * 0.3);
          float glow = crack * smoothstep(0.30, 0.66, breath + 0.14 * sin(time * 3.1 + big.g * 30.0));
          vec2 side = room.xz * 0.5 - abs(p);
          float rim = smoothstep(0.04, 0.35, min(side.x, side.y));
          vec3 c = vec3(0.020, 0.012, 0.009) * (0.4 + lump) + vec3(2.1, 0.33, 0.025) * (glow + 0.022) * rim;
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  coals.position.set(p[0], p[1] - tall / 2 + 0.03, p[2]);
  const tray = new THREE.Mesh(
    new THREE.BoxGeometry(wide, 0.8, deep),
    new THREE.MeshStandardMaterial({ color: 0x17120f, roughness: 0.75, metalness: 0.4 }),
  );
  tray.position.set(p[0], coals.position.y - 0.41, p[2]);

  // its light on the walls: it moves and flickers, never twice the same
  // shortcut: it casts no shadow, so it must not reach what a wall hides; give it one if it has to
  const light = new THREE.PointLight(0xff7a26, 0, Math.sqrt(room) * 1.6, 1.5);
  const group = new THREE.Group();
  group.add(tray, coals, fire, light);
  return {
    group,
    update() {
      const t = time.value;
      const flick =
        Math.sin(t * 7.3) * 0.4 + Math.sin(t * 12.7 + 1.3) * 0.35 + Math.sin(t * 23.9) * 0.25;
      light.intensity = Math.sqrt(room) * (6.5 + 1.6 * flick);
      light.position.set(
        p[0] + Math.sin(t * 5.1) * 0.12 * wide,
        p[1] - tall * 0.12 + Math.sin(t * 6.7 + 2) * 0.05 * tall,
        p[2] + Math.sin(t * 4.3 + 1) * 0.1 * deep,
      );
    },
  };
}
