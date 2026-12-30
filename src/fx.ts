import * as THREE from "three";
import { Line2 } from "three/examples/jsm/lines/Line2.js";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import type { Box } from "./level";

// Light in motion. Most of it lives for less than a second: the shot, the energy where it lands,
// and sparks. Fire stays.
// Timings and shapes follow a frame-by-frame look at Portal 1: a white-hot flash, a soft ball with
// a crooked thread behind it, a scribble of light at the wall, then the portal grows out of that.

type Fx = {
  object: THREE.Object3D & { geometry: THREE.BufferGeometry; material: THREE.Material };
  age: number;
  life: number;
  draw(x: number): void; // x: 0 new .. 1 gone
};

const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
const hot = (color: number, by: number) => new THREE.Color(color).multiplyScalar(by);

/** A soft light that always faces you: white in the middle, coloured around it. */
export function ball(color: number, metres: number) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(metres, metres),
    new THREE.ShaderMaterial({
      ...additive,
      uniforms: { color: { value: new THREE.Color(color) }, power: { value: 1 } },
      vertexShader: /* glsl */ `
        varying vec2 p;
        void main() {
          p = uv * 2.0 - 1.0;
          vec4 at = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          at.xy += position.xy * length(modelMatrix[0].xyz);
          gl_Position = projectionMatrix * at;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 color; uniform float power; varying vec2 p;
        void main() {
          float r = length(p);
          float core = smoothstep(0.34, 0.12, r);
          float halo = pow(max(0.0, 1.0 - r), 2.4);
          gl_FragColor = vec4((vec3(1.6) * core + color * halo * 1.5) * power, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  m.frustumCulled = false;
  return m;
}

function thread(points: THREE.Vector3[], color: number, pixels: number) {
  const line = new Line2(
    new LineGeometry().setPositions(points.flatMap((p) => p.toArray())),
    new LineMaterial({ ...additive, linewidth: pixels }),
  );
  (line.material as LineMaterial).color = hot(color, 2.2);
  line.frustumCulled = false;
  return line;
}

/** Fire that fills a box: a few upright sheets, one behind the other. */
export function flames({ p, s }: Box, time: { value: number }): THREE.Mesh {
  const sheets: number[] = [];
  const uv: number[] = [];
  const n = Math.max(2, Math.round(s[2] / 0.7));
  for (let i = 0; i < n; i++) {
    const [x, y, z] = [s[0] / 2, s[1] / 2, ((i + 0.5) / n - 0.5) * s[2]];
    sheets.push(-x, -y, z, x, -y, z, -x, y, z, -x, y, z, x, -y, z, x, y, z);
    const [u, w] = [i * 5.3, i * 5.3 + s[0]]; // in metres, and no two sheets alike
    uv.push(u, 0, w, 0, u, 1, u, 1, w, 0, w, 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(sheets, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  const mat = new THREE.ShaderMaterial({
    ...additive,
    side: THREE.DoubleSide,
    uniforms: { time },
    vertexShader: /* glsl */ `
      varying vec2 at;
      void main() { at = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float time; varying vec2 at;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      void main() {
        vec2 p = vec2(at.x * 1.1, at.y * 2.2 - time * 1.5);
        p.x += (noise(p * 1.3 + 4.0) - 0.5) * 0.9;
        float n = noise(p) * 0.65 + noise(p * 2.3 - vec2(0.0, time * 0.9)) * 0.35;
        float heat = smoothstep(0.0, 0.5, n - at.y * 0.85);
        gl_FragColor = vec4(mix(vec3(0.9, 0.12, 0.01), vec3(1.6, 0.75, 0.2), heat) * heat * 0.4, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(...p);
  mesh.renderOrder = 3;
  return mesh;
}

export function makeFx(scene: THREE.Scene) {
  const live: Fx[] = [];
  function add(object: Fx["object"], life: number, draw: Fx["draw"]): void {
    object.renderOrder = 3;
    scene.add(object);
    live.push({ object, age: 0, life, draw });
    draw(0);
  }

  /** Bright slivers thrown out of `at`, drawn as long as they are fast. The GPU moves them. */
  function sparks(
    at: THREE.Vector3,
    normal: THREE.Vector3,
    color: number,
    n = 60,
    life = 0.5,
  ): void {
    const [from, vel, side]: [number[], number[], number[]] = [[], [], []];
    const index: number[] = [];
    for (let k = 0; k < n; k++) {
      const v = new THREE.Vector3().randomDirection().addScaledVector(normal, 1.1);
      v.multiplyScalar(1.2 + Math.random() ** 2 * 5);
      const late = Math.random() * 0.5; // some die early
      for (const [x, y] of [
        [-1, 0],
        [1, 0],
        [-1, 1],
        [1, 1],
      ] as const) {
        // prettier-ignore
        from.push(...at.toArray());
        vel.push(...v.toArray());
        side.push(x, y, late);
      }
      index.push(k * 4, k * 4 + 1, k * 4 + 2, k * 4 + 2, k * 4 + 1, k * 4 + 3);
    }
    const geo = new THREE.BufferGeometry().setIndex(index);
    geo.setAttribute("position", new THREE.Float32BufferAttribute(from, 3));
    geo.setAttribute("vel", new THREE.Float32BufferAttribute(vel, 3));
    geo.setAttribute("side", new THREE.Float32BufferAttribute(side, 3));
    const mat = new THREE.ShaderMaterial({
      ...additive,
      side: THREE.DoubleSide,
      uniforms: { color: { value: hot(color, 2.4) }, t: { value: 0 }, x: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec3 vel, side; uniform float t, x; varying float left; varying vec2 p;
        void main() {
          float drag = (1.0 - exp(-3.0 * t)) / 3.0;
          vec3 at = position + vel * drag + vec3(0.0, -3.2 * t * t, 0.0);
          vec3 now = vel * exp(-3.0 * t) + vec3(0.0, -6.4 * t, 0.0);
          vec4 head = modelViewMatrix * vec4(at, 1.0);
          vec4 tail = modelViewMatrix * vec4(at - now * 0.026, 1.0);
          vec4 e = mix(head, tail, side.y);
          vec2 run = head.xy - tail.xy;
          vec2 across = length(run) > 1e-5 ? normalize(vec2(-run.y, run.x)) : vec2(1.0, 0.0);
          e.xy += across * side.x * max(0.004, -e.z * 0.0011);
          left = 1.0 - smoothstep(0.35, 1.0, x + side.z);
          p = side.xy;
          gl_Position = projectionMatrix * e;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 color; varying float left; varying vec2 p;
        void main() {
          float a = (1.0 - p.x * p.x) * (1.0 - p.y * 0.85) * left;
          gl_FragColor = vec4(mix(color, vec3(2.2), 0.45 * (1.0 - p.y)) * a, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false;
    add(m, life, (x) => {
      mat.uniforms.t!.value = x * life;
      mat.uniforms.x!.value = x;
    });
  }

  /** A light that swells and goes out. */
  function flash(at: THREE.Vector3, color: number, metres: number, life: number): void {
    const b = ball(color, metres);
    b.position.copy(at);
    add(b, life, (x) => {
      b.scale.setScalar(0.55 + 0.45 * Math.sqrt(x));
      b.material.uniforms.power!.value = (1 - x) ** 1.6;
    });
  }

  /** A crooked line through `points` that writhes while it fades. */
  function bolt(
    points: THREE.Vector3[],
    color: number,
    pixels: number,
    life: number,
    shake: number,
  ): void {
    const bend = points.map(() => new THREE.Vector3().randomDirection());
    const line = thread(points, color, pixels);
    add(line, life, (x) => {
      const now = points.map((p, i) => p.clone().addScaledVector(bend[i]!, shake * x));
      line.geometry.setPositions(now.flatMap((p) => p.toArray()));
      line.material.opacity = (1 - x) ** 1.5;
    });
  }

  /** The energy a shot leaves on the wall, just before the portal grows out of it. */
  function splash(at: THREE.Vector3, normal: THREE.Vector3, color: number): void {
    const out = at.clone().addScaledVector(normal, 0.03);
    flash(out, color, 1.5, 0.28);
    const u = new THREE.Vector3(normal.y, normal.z, normal.x).cross(normal).normalize();
    const v = new THREE.Vector3().crossVectors(normal, u);
    for (let k = 0; k < 4; k++) {
      let [x, y, turn] = [0, 0, Math.random() * 7];
      const points = Array.from({ length: 11 }, () => {
        const p = out.clone().addScaledVector(u, x).addScaledVector(v, y);
        turn += (Math.random() - 0.5) * 3.4;
        x += Math.cos(turn) * 0.09;
        y += Math.sin(turn) * 0.09;
        return p;
      });
      bolt(points, color, 2.2, 0.26 + 0.08 * k, 0.09);
    }
  }

  /** The ball in flight. `land` lets go of it and leaves its thread behind for a moment. */
  function shot(from: THREE.Vector3, color: number) {
    const b = ball(color, 0.5);
    b.renderOrder = 3;
    b.position.copy(from);
    scene.add(b);
    return {
      move: (to: THREE.Vector3) => void b.position.copy(to),
      land() {
        scene.remove(b);
        b.geometry.dispose();
        b.material.dispose();
        const n = Math.max(4, Math.min(48, Math.round(from.distanceTo(b.position) / 0.35)));
        const points = Array.from({ length: n + 1 }, (_, i) =>
          from
            .clone()
            .lerp(b.position, i / n)
            .add(new THREE.Vector3().randomDirection().multiplyScalar(i && i < n ? 0.05 : 0)),
        );
        bolt(points, color, 1.8, 0.3, 0.12);
      },
    };
  }

  return {
    sparks,
    flash,
    splash,
    shot,
    count: () => live.length,
    update(dt: number): void {
      for (const f of live.slice()) {
        f.age += dt;
        if (f.age < f.life) {
          f.draw(f.age / f.life);
          continue;
        }
        live.splice(live.indexOf(f), 1);
        scene.remove(f.object);
        f.object.geometry.dispose();
        f.object.material.dispose();
      }
    },
  };
}

/**
 * How far open a portal is, `age` seconds after its shot landed: it grows out of a point, fast
 * first. Measured on Portal 1's: about 0.4 of its size after 0.1 s, 0.7 after 0.2 s, all of it
 * after 0.45 s.
 */
export function grown(age: number): number {
  const left = 1 - Math.min(1, Math.max(0, age) / 0.45);
  return Math.max(0.02, 1 - left * left);
}

/** The gun's jerk back, `t` seconds after a shot: there in 0.09 s, back within half a second. */
export const recoil = (t: number): number => (t / 0.09) * Math.exp(1 - t / 0.09);
