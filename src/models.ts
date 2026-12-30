import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { recoil } from "./fx";
import type { Cable } from "./cables";

// The classic style's props, built from primitives: white shells, black joints, red buttons.
// Signs are blue while off and orange while on, and change shape too (a cross turns into a tick),
// so the state never rests on colour alone. foldaway.ts has the same props in the other style.

/** Seconds into the level; every animated shader reads it. */
export const time = { value: 0 };

const white = new THREE.MeshPhysicalMaterial({
  color: 0xe9ebec,
  roughness: 0.28,
  clearcoat: 0.8,
  clearcoatRoughness: 0.12,
});
const grey = new THREE.MeshStandardMaterial({ color: 0xb4b8bb, roughness: 0.45 });
const dark = new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.45, metalness: 0.3 });
const steel = new THREE.MeshStandardMaterial({ color: 0x565b60, roughness: 0.4, metalness: 0.6 });

/** Unlit light of a colour; `k` above 1 makes it bloom. */
export const lit = (hex: number, k = 2.4) => new THREE.Color(hex).multiplyScalar(k);
export const glow = (hex: number, k?: number) =>
  new THREE.MeshBasicMaterial({ color: lit(hex, k) });
const OFF = lit(0x2f9bff, 1.6);
const ON = lit(0xff8a1f, 1.9);

export const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  return m;
};
/** A flat ring lying on the floor. */
export const ringOf = (r: number, tube: number, mat: THREE.Material, y = 0) =>
  mesh(new THREE.TorusGeometry(r, tube, 10, 64), mat, 0, y, 0).rotateX(Math.PI / 2);

/** 0.5 m storage cube. `body` is its own material so a grill can darken it. */
export function makeCube(special = false): {
  group: THREE.Group;
  body: THREE.MeshStandardMaterial;
} {
  const body = new THREE.MeshStandardMaterial({ color: 0xc3c7ca, roughness: 0.42 });
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(0.45, 0.45, 0.45), steel));
  const corner = new RoundedBoxGeometry(0.19, 0.19, 0.19, 3, 0.028);
  for (const x of [-1, 1])
    for (const y of [-1, 1])
      for (const z of [-1, 1]) g.add(mesh(corner, body, x * 0.155, y * 0.155, z * 0.155));
  const ring = glow(special ? 0xff3f8c : 0x2fa4ff, 1.5);
  for (const n of [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ] as const) {
    const face = new THREE.Group();
    face.add(mesh(new THREE.CylinderGeometry(0.108, 0.108, 0.03, 40).rotateX(Math.PI / 2), dark));
    face.add(mesh(new THREE.TorusGeometry(0.094, 0.007, 8, 48), ring, 0, 0, 0.016));
    face.add(
      mesh(
        new THREE.CylinderGeometry(0.076, 0.08, 0.02, 40).rotateX(Math.PI / 2),
        body,
        0,
        0,
        0.012,
      ),
    );
    face.position.set(n[0] * 0.23, n[1] * 0.23, n[2] * 0.23);
    face.lookAt(n[0], n[1], n[2]);
    g.add(face);
  }
  return { group: g, body };
}

/** Floor button: a wide light base and a big red dome that sinks under weight. */
export function makeButton(): { group: THREE.Group; set(pressed: boolean): void } {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.78, 0.84, 0.07, 56), grey, 0, 0.035, 0));
  g.add(ringOf(0.8, 0.02, dark, 0.03));
  g.add(mesh(new THREE.CylinderGeometry(0.66, 0.68, 0.04, 56), dark, 0, 0.075, 0));
  const ring = new THREE.MeshBasicMaterial({ color: OFF });
  g.add(ringOf(0.72, 0.012, ring, 0.072));
  const red = new THREE.MeshPhysicalMaterial({ color: 0xc31d14, roughness: 0.3, clearcoat: 0.6 });
  const top = new THREE.Group();
  top.add(mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.06, 56), red, 0, -0.03, 0));
  const dome = mesh(new THREE.SphereGeometry(0.6, 56, 14, 0, Math.PI * 2, 0, Math.PI / 2), red);
  dome.scale.y = 0.1;
  top.add(dome);
  top.position.y = 0.14;
  g.add(top);
  return {
    group: g,
    set(pressed) {
      top.position.y += ((pressed ? 0.095 : 0.14) - top.position.y) * 0.25;
      ring.color.copy(pressed ? ON : OFF);
    },
  };
}

/**
 * Sliding door panel sized `s` (thin along one horizontal axis). One sign per switch it waits
 * for, so a half-open puzzle says how much is left: a blue cross, then an orange tick.
 */
export function makeDoor(
  s: [number, number, number],
  lamps: number,
): { group: THREE.Group; set(on: boolean[]): void } {
  const g = new THREE.Group();
  const thinX = s[0] < s[2];
  // drawn 80% as thick as its box: raised into the wall it hides inside it instead of sharing
  // the wall's faces (which flicker, z-fighting)
  const [w, h, d] = [thinX ? s[2] : s[0], s[1], (thinX ? s[0] : s[2]) * 0.8];
  const inner = new THREE.Group();
  inner.add(mesh(new THREE.BoxGeometry(w, h, d * 0.6), grey));
  for (const y of [-1, 1])
    inner.add(mesh(new THREE.BoxGeometry(w, 0.1, d), steel, 0, y * (h / 2 - 0.05), 0));
  for (const x of [-1, 1])
    inner.add(mesh(new THREE.BoxGeometry(0.08, h, d), steel, x * (w / 2 - 0.04), 0, 0));
  inner.add(mesh(new THREE.BoxGeometry(0.018, h, d * 0.64), dark)); // the two leaves meet here
  // a round boss in the middle, its rim across both leaves
  const boss = Math.min(w, h) * 0.3;
  inner.add(
    mesh(new THREE.CylinderGeometry(boss, boss, d * 0.68, 56).rotateX(Math.PI / 2), steel),
    mesh(
      new THREE.CylinderGeometry(boss * 0.86, boss * 0.86, d * 0.72, 56).rotateX(Math.PI / 2),
      grey,
    ),
    mesh(new THREE.BoxGeometry(0.018, boss * 1.72, d * 0.74), dark),
  );
  const icons = Array.from({ length: lamps }, (_, k) => {
    const mat = new THREE.MeshBasicMaterial({ color: OFF });
    const faces = [-1, 1].map((side) => {
      const face = new THREE.Group();
      face.position.set((k - (lamps - 1) / 2) * 0.42, h * 0.33, side * (d * 0.3 + 0.02));
      if (side < 0) face.rotation.y = Math.PI;
      face.add(mesh(new THREE.BoxGeometry(0.34, 0.34, 0.03), dark));
      const bar = (len: number, x: number, y: number, turn: number) =>
        mesh(new THREE.BoxGeometry(len, 0.036, 0.01), mat, x, y, 0.02).rotateZ(turn);
      const cross = new THREE.Group();
      cross.add(bar(0.22, 0, 0, Math.PI / 4), bar(0.22, 0, 0, -Math.PI / 4));
      const tick = new THREE.Group();
      tick.add(bar(0.09, -0.058, -0.028, -Math.PI / 4), bar(0.19, 0.03, 0.006, Math.PI / 4));
      face.add(cross, tick);
      inner.add(face);
      return { cross, tick };
    });
    return { mat, faces };
  });
  if (thinX) inner.rotation.y = Math.PI / 2;
  g.add(inner);
  return {
    group: g,
    set: (on) =>
      icons.forEach(({ mat, faces }, k) => {
        mat.color.copy(on[k] ? ON : OFF);
        for (const f of faces) {
          f.cross.visible = !on[k];
          f.tick.visible = !!on[k];
        }
      }),
  };
}

/**
 * Pellet launcher or catcher, facing +y. The launcher has a raised nozzle; the catcher is an open
 * dish whose ring says off or on, so the two never look alike.
 */
export function makeEmitter(launcher: boolean): { group: THREE.Group; set(on: boolean): void } {
  const g = new THREE.Group();
  const ring = launcher ? glow(0xffa040) : new THREE.MeshBasicMaterial({ color: OFF });
  g.add(mesh(new THREE.CylinderGeometry(0.55, 0.6, 0.3, 48), grey, 0, -0.1, 0));
  g.add(ringOf(0.55, 0.02, dark, 0.05));
  if (launcher) {
    g.add(mesh(new THREE.CylinderGeometry(0.24, 0.42, 0.18, 48), steel, 0, 0.12, 0));
    g.add(mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.02, 40), dark, 0, 0.21, 0));
    g.add(ringOf(0.21, 0.022, ring, 0.215));
  } else {
    g.add(ringOf(0.45, 0.07, white, 0.08));
    g.add(mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.02, 48), dark, 0, 0.06, 0));
    g.add(ringOf(0.33, 0.034, ring, 0.09));
    g.add(ringOf(0.14, 0.018, ring, 0.075));
  }
  return { group: g, set: (on) => void ring.color.copy(on ? ON : OFF) };
}

/**
 * A line from a switch to its machine: separate marks while off, lit from the switch on while on.
 * `set(k)` lights the first k (0..1) of its length. `dots`: square dots that stay apart when lit.
 */
export function makeCable(
  { runs, length }: Cable,
  [off, on]: THREE.Color[] = [OFF, ON],
  dots = true,
): { mesh: THREE.Mesh; set(k: number): void } {
  const W = dots ? 0.045 : 0.032; // half width, m
  const pos: number[] = [];
  const at: number[] = [];
  const index: number[] = [];
  for (const r of runs) {
    const a = new THREE.Vector3(...r.a);
    const b = new THREE.Vector3(...r.b);
    const n = new THREE.Vector3(...r.n);
    const dir = b.clone().sub(a);
    const len = dir.length();
    dir.divideScalar(len);
    const side = dir.clone().cross(n).multiplyScalar(W);
    const base = pos.length / 3;
    // reach half a width past each end so corners close
    for (const [p, along] of [
      [a.addScaledVector(dir, -W), r.at - W],
      [b.addScaledVector(dir, W), r.at + len + W],
    ] as const)
      for (const s of [-1, 1]) {
        const v = p.clone().addScaledVector(side, s).addScaledVector(n, 0.008);
        pos.push(v.x, v.y, v.z);
        at.push(along, s);
      }
    index.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("along", new THREE.Float32BufferAttribute(at, 2));
  geo.setIndex(index);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      time,
      lit: { value: 0 },
      len: { value: length },
      off: { value: off },
      on: { value: on },
    },
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    vertexShader: /* glsl */ `
      attribute vec2 along; varying vec2 vA;
      void main() { vA = along; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float time, lit, len; uniform vec3 off, on; varying vec2 vA;
      void main() {
        float isOn = step(vA.x, lit * (len + 0.1) - 0.05);
        ${
          dots
            ? `if (step(0.09, mod(vA.x + 0.045, 0.18)) > 0.5) discard;
        vec3 c = mix(off * 0.55, on * 0.75, isOn);`
            : `float dash = step(fract(vA.x / 0.3), 0.5);
        float core = smoothstep(0.95, 0.6, abs(vA.y));
        float run = pow(0.5 + 0.5 * sin(vA.x * 5.0 - time * 7.0), 6.0);
        vec3 dim = mix(vec3(0.012, 0.018, 0.018), off * 0.34, dash * core);
        vec3 c = mix(dim, on * (0.55 + 0.6 * run) * core, isOn);`
        }
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  return { mesh: new THREE.Mesh(geo, mat), set: (k) => void (mat.uniforms.lit!.value = k) };
}

/** Lathe around the gun's axis: profile is [radius, distance forward], placed from `z` on. */
export function lathe(
  profile: [number, number][],
  mat: THREE.Material,
  z: number,
  segments = 48,
): THREE.Mesh {
  const geo = new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    segments,
  ).rotateX(-Math.PI / 2); // lathe's +y becomes forward (-z)
  return mesh(geo, mat, 0, 0, z);
}

/**
 * The portal gun: a fat white shell split by a dark seam with a lamp in it, a lit glass chamber, a
 * black stepped barrel with a white jaw along its left side, and three thin jointed claws fed by
 * loose cables. Lamp, chamber and muzzle show the colour fired last.
 */
export type Gun = {
  group: THREE.Group;
  setColor(c: number, both: boolean): void;
  /** Every frame, `t` seconds after the last shot: the claws spring open, the core flares. */
  fire(t: number): void;
};
export function makeGun(): Gun {
  const g = new THREE.Group();
  const core = glow(0x2f8cff);
  const black = new THREE.MeshStandardMaterial({ color: 0x08090a, roughness: 0.7 });
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0xeaf6ff,
    transparent: true,
    opacity: 0.14,
    envMapIntensity: 0.6,
    roughness: 0.03,
    clearcoat: 1,
    depthWrite: false,
  });
  const hull: [r: number, f: number][] = [
    [0, 0],
    [0.04, 0.002],
    [0.074, 0.018],
    [0.1, 0.055],
    [0.111, 0.1],
    [0.113, 0.145],
    [0.107, 0.195],
    [0.094, 0.24],
    [0.079, 0.272],
    [0.072, 0.28],
    [0.064, 0.276],
  ];
  const BACK = 0.32; // the shell's end, z
  g.add(lathe(hull, white, BACK, 72));
  const seam = new THREE.CatmullRomCurve3(
    hull.slice(1, 10).map(([r, f]) => new THREE.Vector3(0, r, BACK - f)),
  );
  g.add(mesh(new THREE.TubeGeometry(seam, 48, 0.0026, 6), black));
  const lamp = new THREE.Group();
  lamp.add(mesh(new THREE.CylinderGeometry(0.021, 0.024, 0.012, 32), dark, 0, 0, 0));
  lamp.add(mesh(new THREE.CylinderGeometry(0.0135, 0.0135, 0.004, 32), core, 0, 0.0055, 0));
  lamp.position.set(0, 0.106, 0.118);
  lamp.rotation.x = -0.2;
  g.add(lamp);
  g.add(mesh(new THREE.SphereGeometry(0.024, 24, 16).scale(1, 0.8, 1.6), white, 0.066, 0.075, 0.1));

  // the chamber: a lit coil behind glass, lying in a black cradle
  const along = (geo: THREE.BufferGeometry) => geo.rotateX(Math.PI / 2);
  const coil = new THREE.CatmullRomCurve3(
    Array.from({ length: 49 }, (_, i) => {
      const a = (i / 48) * Math.PI * 2 * 4;
      return new THREE.Vector3(Math.cos(a) * 0.03, Math.sin(a) * 0.03, 0.04 - (i / 48) * 0.1);
    }),
  );
  g.add(mesh(new THREE.TubeGeometry(coil, 160, 0.0055, 8), core));
  g.add(mesh(along(new THREE.CylinderGeometry(0.012, 0.012, 0.11, 16)), core, 0, 0, -0.01));
  g.add(mesh(along(new THREE.CylinderGeometry(0.053, 0.053, 0.12, 40, 1, true)), glass, 0, 0, -0.01)); // prettier-ignore
  const half = [[0.056, 0], [0.066, 0], [0.066, 0.12], [0.056, 0.12]] as const; // prettier-ignore
  const cradle = new THREE.LatheGeometry(
    half.map(([r, y]) => new THREE.Vector2(r, y)),
    32,
    Math.PI / 2, // the lower half
    Math.PI,
  );
  g.add(mesh(cradle.rotateX(-Math.PI / 2), dark, 0, 0, 0.05));

  // the barrel: three black steps, notched around the widest
  g.add(
    lathe(
      [
        [0.05, 0],
        [0.082, 0.003],
        [0.09, 0.011],
        [0.09, 0.047],
        [0.084, 0.054],
        [0.077, 0.055],
        [0.079, 0.061],
        [0.079, 0.083],
        [0.074, 0.09],
        [0.067, 0.091],
        [0.069, 0.097],
        [0.069, 0.128],
        [0.064, 0.135],
        [0.051, 0.135],
        [0.046, 0.128],
        [0.043, 0.085],
      ],
      dark,
      -0.058,
      64,
    ),
  );
  for (let k = 0; k < 9; k++) {
    const notch = mesh(new RoundedBoxGeometry(0.03, 0.004, 0.022, 2, 0.0015), black, 0, 0.0895, 0);
    const turn = new THREE.Group();
    turn.add(notch);
    turn.position.z = -0.087;
    turn.rotation.z = ((k + 0.5) / 9) * Math.PI * 2;
    g.add(turn);
  }
  g.add(mesh(new THREE.CircleGeometry(0.044, 40).rotateY(Math.PI), core, 0, 0, -0.146));

  // the jaw: a curved white plate from under the shell to a point beside the muzzle
  const LEFT = Math.PI * 1.16; // around the barrel, 0 = right
  const plate: [r: number, f: number][] = [
    [0.1, 0],
    [0.108, 0.004],
    [0.112, 0.06],
    [0.108, 0.13],
    [0.096, 0.2],
    [0.09, 0.203],
    [0.1, 0.13],
    [0.104, 0.06],
    [0.1, 0],
  ];
  const jaw = new THREE.CylinderGeometry(1, 1, 1, 40, plate.length - 1, true);
  const at = jaw.attributes.position!;
  for (let v = 0; v < at.count; v++) {
    const [r, f] = plate[Math.floor(v / 41)]!;
    const side = ((v % 41) / 40 - 0.5) * 2; // -1..1 across the plate
    const a = LEFT + side * (0.95 - 0.7 * (f / 0.203) ** 2);
    at.setXYZ(v, Math.cos(a) * r, Math.sin(a) * r, 0.03 - f);
  }
  jaw.computeVertexNormals();
  const plateWhite = white.clone();
  plateWhite.side = THREE.DoubleSide;
  g.add(mesh(jaw, plateWhite));

  // three claws: out from the barrel to an elbow, forward to a wrist, and a blade turned inward
  const pin = (r: number, w: number) =>
    new THREE.CylinderGeometry(r, r, w, 16).rotateZ(Math.PI / 2);
  const limb = (a: [number, number], b: [number, number], thin: number, thick: number) => {
    const [f, r] = [b[0] - a[0], b[1] - a[1]];
    const bar = new THREE.CylinderGeometry(thin, thick, Math.hypot(f, r), 6).scale(0.8, 1, 1);
    const m = mesh(bar, dark, 0, (a[1] + b[1]) / 2, -(a[0] + b[0]) / 2);
    m.rotation.x = -Math.atan2(f, r);
    return m;
  };
  const claws: THREE.Group[] = [];
  for (const turn of [-0.12, 1.86, -2.2]) {
    const arm = new THREE.Group();
    claws.push(arm);
    const [root, elbow, wrist, tip] = [[0, 0.085], [0.036, 0.15], [0.128, 0.166], [0.162, 0.112]] as [number, number][]; // prettier-ignore
    arm.add(limb(root!, elbow!, 0.0058, 0.0075), limb(elbow!, wrist!, 0.0048, 0.0068));
    arm.add(limb(wrist!, tip!, 0.003, 0.0095));
    arm.add(mesh(new RoundedBoxGeometry(0.026, 0.02, 0.034, 2, 0.004), dark, 0, 0.094, 0.002));
    arm.add(mesh(pin(0.0075, 0.03), steel, 0, 0.104, -0.008));
    arm.add(mesh(pin(0.0085, 0.02), steel, 0, elbow![1], -elbow![0]));
    arm.add(mesh(pin(0.007, 0.017), steel, 0, wrist![1], -wrist![0]));
    // its hinge sits on the barrel, so opening it swings the tip outward
    const hinge = new THREE.Group();
    hinge.position.z = -0.08;
    hinge.rotation.z = turn;
    hinge.add(arm);
    g.add(hinge);
  }
  const cable = (...points: [number, number, number][]) =>
    g.add(
      mesh(
        new THREE.TubeGeometry(
          new THREE.CatmullRomCurve3(points.map((q) => new THREE.Vector3(...q))),
          36,
          0.0046,
          8,
        ),
        dark,
      ),
    );
  cable([0.066, 0.08, 0.075], [0.07, 0.1, 0.035], [0.058, 0.158, -0.02], [0.034, 0.166, -0.055], [0.012, 0.1, -0.075]); // prettier-ignore
  cable([-0.1, 0.02, 0.14], [-0.135, 0.02, 0.06], [-0.15, -0.01, -0.02], [-0.095, -0.028, -0.07]);
  g.add(mesh(new THREE.BoxGeometry(0.04, 0.12, 0.05), dark, 0, -0.115, 0.14).rotateX(0.35));
  let color = 0;
  return {
    group: g,
    setColor: (c) => void (color = c),
    fire(t) {
      const open = recoil(t);
      for (const c of claws) {
        c.rotation.x = open * 0.34;
        c.position.set(0, -open * 0.02, 0);
      }
      core.color.copy(lit(color, 0.95 + 3.2 * Math.exp(-(((t - 0.3) / 0.13) ** 2))));
    },
  };
}

/**
 * Exit elevator: a round glass tube, open on local +z. `close(k)` swings a glass door across the
 * gap, k from 0 (open) to 1 (shut). `trim` and `lamp`: ring material, colours of floor and roof.
 */
export function makeElevator(
  r: number,
  trim: THREE.Material = grey,
  [floor, roof]: [number, number] = [0x6fd0ff, 0xf2f8ff],
): { group: THREE.Group; close(k: number): void } {
  const g = new THREE.Group();
  const H = 2.6;
  const GAP = (110 * Math.PI) / 180;
  const glass = new THREE.MeshStandardMaterial({
    color: 0xcfe8ff,
    transparent: true,
    opacity: 0.22,
    roughness: 0.05,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  g.add(mesh(new THREE.CylinderGeometry(r + 0.1, r + 0.15, 0.1, 48), dark, 0, 0.05, 0));
  g.add(mesh(new THREE.CylinderGeometry(r - 0.05, r - 0.05, 0.02, 48), white, 0, 0.11, 0));
  g.add(ringOf(r - 0.12, 0.03, glow(floor, 1.8), 0.13));
  // a lamp in the roof: from across a room, this is where you're going
  g.add(mesh(new THREE.CylinderGeometry(r - 0.2, r - 0.2, 0.02, 40), glow(roof), 0, H + 0.09, 0));
  g.add(
    mesh(
      new THREE.CylinderGeometry(r, r, H, 48, 1, true, GAP / 2, Math.PI * 2 - GAP),
      glass,
      0,
      H / 2 + 0.1,
      0,
    ),
  );
  g.add(mesh(new THREE.CylinderGeometry(r + 0.15, r + 0.15, 0.2, 48), dark, 0, H + 0.2, 0));
  for (const y of [0.1, H + 0.09]) g.add(ringOf(r + 0.1, 0.018, trim, y));
  const door = new THREE.Group();
  door.add(
    mesh(
      new THREE.CylinderGeometry(r - 0.03, r - 0.03, H, 24, 1, true, -GAP / 2, GAP),
      glass,
      0,
      H / 2 + 0.1,
      0,
    ),
  );
  g.add(door);
  const close = (k: number) => (door.rotation.y = (1 - k) * Math.PI);
  close(0);
  return { group: g, close };
}

/**
 * Sentry: a smooth white egg on three thin black legs, with one red eye in a black slot, facing
 * local +z. 1.1 m tall and narrow, so a dropped cube or a push tips it over. `set` shows its
 * state: the eye is bright while it sees you, dark for good once it is over.
 */
export function makeTurret(): {
  group: THREE.Group;
  shell: THREE.MeshStandardMaterial;
  set: (state: "idle" | "alert" | "off") => void;
} {
  const g = new THREE.Group();
  const shell = white.clone();
  const egg = mesh(new THREE.SphereGeometry(0.2, 40, 28), shell, 0, 0.24, 0);
  egg.scale.set(0.86, 1.7, 0.92);
  g.add(egg);
  // the seam where its sides open, and the slot the eye looks out of
  const seam = mesh(new THREE.SphereGeometry(0.2, 40, 28), dark, 0, 0.24, 0);
  seam.scale.set(0.12, 1.708, 0.935);
  g.add(seam);
  g.add(mesh(new RoundedBoxGeometry(0.075, 0.2, 0.05, 3, 0.02), dark, 0, 0.27, 0.168));
  const lens = glow(0xff2412);
  g.add(mesh(new THREE.SphereGeometry(0.026, 20, 14), lens, 0, 0.29, 0.186));
  for (const [x, z] of [
    [-0.13, 0.12],
    [0.13, 0.12],
    [0, -0.2],
  ] as const) {
    const leg = new THREE.CatmullRomCurve3([
      new THREE.Vector3(x * 0.35, 0.02, z * 0.4),
      new THREE.Vector3(x * 0.95, -0.12, z * 0.8),
      new THREE.Vector3(x * 1.15, -0.5, z * 0.95),
    ]);
    g.add(mesh(new THREE.TubeGeometry(leg, 16, 0.014, 8), dark));
    g.add(mesh(new THREE.SphereGeometry(0.022, 12, 8), white, x * 1.15, -0.53, z * 0.95));
  }
  return {
    group: g,
    shell,
    set: (s) => void lens.color.copy(lit(0xff2412, s === "alert" ? 5 : s === "idle" ? 1.2 : 0.04)),
  };
}

/** Cube dropper: a white tube with a lit ring that hangs over where its cube drops in. */
export function makeDropper(): THREE.Group {
  const g = new THREE.Group();
  const tube = grey.clone();
  tube.side = THREE.DoubleSide;
  g.add(mesh(new THREE.CylinderGeometry(0.45, 0.45, 1, 40, 1, true), tube, 0, 0.5, 0));
  g.add(ringOf(0.46, 0.04, dark));
  g.add(ringOf(0.4, 0.015, glow(0x6fd0ff), 0.03));
  return g;
}

/** A ring that can empty like a clock: `left` 0..1 of it stays drawn. */
export function timerRing(r: number, tube: number, y: number) {
  const mat = new THREE.MeshBasicMaterial();
  const N = 64;
  const TUBE = 8;
  const ring = mesh(new THREE.TorusGeometry(r, tube, TUBE, N), mat, 0, y, 0).rotateX(Math.PI / 2);
  // torus index order runs around the tube first: rebuild it to run around the ring
  const src = Array.from(ring.geometry.index!.array);
  const around: number[] = [];
  for (let i = 0; i < N; i++)
    for (let j = 0; j < TUBE; j++) around.push(...src.slice((j * N + i) * 6, (j * N + i + 1) * 6));
  ring.geometry.setIndex(around);
  return {
    ring,
    mat,
    show: (left: number) => ring.geometry.setDrawRange(0, Math.ceil(left * N) * TUBE * 6),
  };
}

/**
 * Pedestal button: a slim post with a red button on top, 1 m tall. Pressing it runs its timer:
 * the ring around the button empties as the time runs out. `bare`: just the post, as a stand.
 */
export function makePedestal(bare = false): {
  group: THREE.Group;
  set(on: boolean, left?: number): void;
  press(): void;
} {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.2, 0.26, 0.05, 40), dark, 0, 0.025, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.07, 0.1, 0.88, 32), grey, 0, 0.47, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.13, 0.09, 0.07, 40), white, 0, 0.93, 0));
  const red = new THREE.MeshPhysicalMaterial({ color: 0xc31d14, roughness: 0.3, clearcoat: 0.6 });
  const cap = mesh(new THREE.CylinderGeometry(0.066, 0.07, 0.05, 32), red, 0, 0.985, 0);
  const { ring, mat, show } = timerRing(0.102, 0.01, 0.967);
  if (!bare) g.add(cap, ring);
  return {
    group: g,
    press: () => void (cap.position.y = 0.965),
    set(on, left = 0) {
      mat.color.copy(on ? ON : OFF);
      show(on ? left : 1);
      cap.position.y += (0.985 - cap.position.y) * 0.1;
    },
  };
}

/**
 * Rocket turret: a dark ceiling or floor mount with a white launch tube on a yoke and a lock-on
 * laser. `head` turns to aim; `set` shows the lock state.
 */
export function makeRocketTurret(): {
  group: THREE.Group;
  head: THREE.Group;
  set: (state: "idle" | "locking" | "fire") => void;
} {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.35, 0.45, 0.3, 40), dark, 0, -0.45, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.5, 16), steel, 0, -0.2, 0));
  const head = new THREE.Group();
  head.add(mesh(new RoundedBoxGeometry(0.36, 0.32, 0.52, 4, 0.08), white));
  const tube = mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.7, 32), dark, 0, 0, 0.25);
  tube.rotation.x = Math.PI / 2;
  head.add(tube);
  const eye = glow(0x8a1a10);
  head.add(mesh(new THREE.CircleGeometry(0.05, 24), eye, 0.12, 0.08, 0.262));
  g.add(head);
  return {
    group: g,
    head,
    set: (st) => void eye.color.copy(lit(0xff2412, st === "fire" ? 8 : st === "locking" ? 4 : 0.8)),
  };
}
