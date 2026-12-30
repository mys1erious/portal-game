import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { DecorKind } from "./level";
import { glow, mesh } from "./models";
import type { Style } from "./settings";
import { softDot } from "./textures";

// Furniture: nothing a puzzle needs, but a room somebody lives in. Every piece faces +z and stands
// on (or, for the clock and the camera, hangs at) its own origin.

export type Decor = {
  group: THREE.Group;
  /** What you bump into: width, height, depth. None: out of your way. */
  solid?: [number, number, number];
  /** The glass, which the game fills with the reflection. */
  mirror?: THREE.Mesh<THREE.PlaneGeometry>;
  update?(dt: number, eye: THREE.Vector3): void;
};

const mat = (color: number, roughness: number, metalness = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });
const KIT: Record<
  Style,
  Record<"frame" | "metal" | "cloth" | "accent" | "dark", THREE.Material>
> = {
  classic: {
    frame: mat(0xdfe2e4, 0.35),
    metal: mat(0x7b8187, 0.32, 0.7),
    cloth: mat(0xb9c6cf, 0.95),
    accent: mat(0xd0692a, 0.85),
    dark: mat(0x1d2023, 0.5, 0.2),
  },
  foldaway: {
    frame: mat(0x6e4427, 0.5),
    metal: mat(0xc79a52, 0.3, 0.85),
    cloth: mat(0xe3d8bf, 0.95),
    accent: mat(0x2f5f5a, 0.85),
    dark: mat(0x24201c, 0.55, 0.1),
  },
};
const box = (x: number, y: number, z: number, r = 0.012) =>
  new RoundedBoxGeometry(x, y, z, 3, Math.min(r, x / 2, y / 2, z / 2));

/** A turned shape, upright: [radius, height] from the axis outward and back. */
const turned = (profile: [number, number][], m: THREE.Material) =>
  mesh(
    new THREE.LatheGeometry(
      profile.map(([r, y]) => new THREE.Vector2(r, y)),
      48,
    ),
    m,
  );

type Kit = (typeof KIT)[Style];
const pieces: Record<DecorKind, (k: Kit, style: Style) => Decor> = {
  bed(k) {
    const g = new THREE.Group(); // lies along x, its head at -x
    for (const x of [-0.95, 0.95])
      for (const z of [-0.4, 0.4])
        g.add(mesh(new THREE.CylinderGeometry(0.022, 0.018, 0.3, 14), k.metal, x, 0.15, z));
    g.add(mesh(box(2, 0.09, 0.9, 0.03), k.frame, 0, 0.32, 0));
    g.add(mesh(box(0.05, 0.5, 0.9, 0.02), k.frame, -1, 0.55, 0));
    g.add(mesh(box(1.94, 0.17, 0.86, 0.06), k.cloth, 0, 0.44, 0));
    const pillow = mesh(box(0.36, 0.13, 0.6, 0.06), k.cloth, -0.73, 0.57, 0);
    pillow.rotation.set(0.03, 0.06, 0.12);
    // the blanket, thrown back: somebody has just got up
    const cover = mesh(box(1.12, 0.05, 0.92, 0.024), k.accent, 0.42, 0.535, 0.004);
    const fold = mesh(box(0.3, 0.075, 0.94, 0.036), k.accent, -0.13, 0.565, 0.012);
    fold.rotation.set(0, -0.11, 0.05);
    const side = mesh(box(1.1, 0.26, 0.03, 0.014), k.accent, 0.42, 0.43, 0.45);
    g.add(pillow, cover, fold, side);
    return { group: g, solid: [2.05, 0.56, 0.94] };
  },

  table(k) {
    const g = new THREE.Group();
    g.add(mesh(box(0.56, 0.035, 0.44), k.frame, 0, 0.6, 0));
    g.add(mesh(box(0.5, 0.2, 0.4), k.frame, 0, 0.48, 0));
    g.add(mesh(box(0.44, 0.13, 0.012, 0.005), k.cloth, 0, 0.48, 0.2));
    g.add(mesh(new THREE.SphereGeometry(0.016, 16, 12), k.metal, 0, 0.48, 0.218));
    for (const x of [-0.23, 0.23])
      for (const z of [-0.17, 0.17])
        g.add(mesh(new THREE.CylinderGeometry(0.018, 0.014, 0.4, 12), k.metal, x, 0.2, z));

    const radio = new THREE.Group();
    radio.position.set(-0.08, 0.618, -0.02);
    radio.rotation.y = 0.22;
    radio.add(mesh(box(0.27, 0.16, 0.09, 0.03), k.accent, 0, 0.08, 0));
    radio.add(mesh(box(0.245, 0.135, 0.092, 0.024), k.cloth, 0, 0.08, 0.004));
    const speaker = new THREE.CylinderGeometry(0.047, 0.047, 0.01, 36).rotateX(Math.PI / 2);
    radio.add(mesh(speaker, k.dark, -0.06, 0.08, 0.05));
    for (const r of [0.012, 0.024, 0.036])
      radio.add(mesh(new THREE.TorusGeometry(r, 0.0022, 6, 36), k.metal, -0.06, 0.08, 0.056));
    radio.add(mesh(box(0.095, 0.03, 0.006, 0.002), glow(0xffc37a, 1.1), 0.06, 0.112, 0.05));
    radio.add(mesh(box(0.003, 0.028, 0.004, 0.001), k.accent, 0.078, 0.112, 0.055));
    for (const x of [0.035, 0.085]) {
      const knob = new THREE.CylinderGeometry(0.015, 0.017, 0.018, 20).rotateX(Math.PI / 2);
      radio.add(mesh(knob, k.metal, x, 0.058, 0.054));
    }
    const aerial = mesh(
      new THREE.CylinderGeometry(0.0018, 0.0026, 0.3, 8),
      k.metal,
      0.1,
      0.28,
      -0.03,
    );
    aerial.position.x += 0.045;
    aerial.rotation.z = -0.32;
    radio.add(aerial);

    const mug = new THREE.Group();
    mug.position.set(0.18, 0.618, 0.09);
    const cup = turned(
      [
        [0, 0.004],
        [0.031, 0.004],
        [0.036, 0.012],
        [0.037, 0.09],
        [0.033, 0.09],
        [0.032, 0.014],
        [0, 0.012],
      ],
      k.cloth,
    );
    mug.add(cup, mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.002, 28), k.dark, 0, 0.074, 0));
    const handle = mesh(new THREE.TorusGeometry(0.023, 0.005, 10, 24), k.cloth, 0.043, 0.048, 0);
    handle.scale.x = 0.8;
    mug.add(handle);
    mug.rotation.y = 0.7;
    g.add(radio, mug);
    return { group: g, solid: [0.56, 0.62, 0.44] };
  },

  locker(k) {
    const g = new THREE.Group();
    g.add(mesh(box(0.8, 1.8, 0.44, 0.02), k.frame, 0, 0.95, 0));
    g.add(mesh(new THREE.BoxGeometry(0.76, 0.06, 0.4), k.dark, 0, 0.03, 0));
    for (const s of [-1, 1]) {
      g.add(mesh(box(0.375, 1.7, 0.02, 0.008), k.cloth, s * 0.196, 0.95, 0.222));
      for (let i = 0; i < 5; i++)
        g.add(mesh(box(0.2, 0.012, 0.006, 0.002), k.dark, s * 0.196, 1.62 - i * 0.03, 0.233));
      g.add(mesh(box(0.016, 0.13, 0.026, 0.007), k.metal, s * 0.036, 0.98, 0.242));
      g.add(mesh(box(0.11, 0.05, 0.005, 0.002), k.accent, s * 0.196, 1.4, 0.234)); // a name plate
    }
    // on top, a box nobody has unpacked
    const crate = mesh(box(0.42, 0.24, 0.3, 0.012), k.accent, -0.12, 1.97, -0.02);
    crate.rotation.y = 0.16;
    g.add(crate);
    return { group: g, solid: [0.8, 1.85, 0.46] };
  },

  plant(k) {
    const g = new THREE.Group();
    const pot: [number, number][] = [
      [0, 0],
      [0.1, 0],
      [0.14, 0.24],
      [0.152, 0.25],
      [0.152, 0.28],
      [0.13, 0.28],
      [0.128, 0.25],
      [0, 0.25],
    ];
    g.add(turned(pot, k.frame));
    g.add(mesh(new THREE.CylinderGeometry(0.126, 0.126, 0.012, 32), k.dark, 0, 0.252, 0));
    const green = mat(0x3f6b3a, 0.55);
    green.side = THREE.DoubleSide;
    for (let i = 0; i < 13; i++) {
      // a long leaf, bent over by its own weight
      const long = 0.46 + (i % 4) * 0.09;
      const leaf = new THREE.PlaneGeometry(0.075, long, 4, 14).translate(0, long / 2, 0);
      const at = leaf.getAttribute("position");
      for (let v = 0; v < at.count; v++) {
        const t = at.getY(v) / long;
        const wide = Math.sin(Math.PI * Math.min(1, 0.16 + t * 0.84)) ** 0.8;
        const x = at.getX(v) * wide;
        at.setXYZ(v, x, at.getY(v) * (1 - 0.22 * t * t), 0.34 * long * t * t + Math.abs(x) * 0.35);
      }
      leaf.computeVertexNormals();
      const m = mesh(leaf, green, 0, 0.24, 0);
      m.rotation.set(0.1 + (i % 3) * 0.16, i * 2.4, 0, "YXZ");
      g.add(m);
    }
    return { group: g, solid: [0.34, 0.7, 0.34] };
  },

  clock(k) {
    const g = new THREE.Group();
    const disc = (r: number, deep: number, m: THREE.Material, z: number) =>
      mesh(new THREE.CylinderGeometry(r, r, deep, 56).rotateX(Math.PI / 2), m, 0, 0, z);
    g.add(disc(0.18, 0.05, k.metal, 0.025), disc(0.162, 0.012, k.cloth, 0.046));
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const tick = mesh(box(0.007, i % 3 ? 0.018 : 0.034, 0.003, 0.001), k.dark, 0, 0, 0.054);
      tick.position.set(Math.sin(a) * 0.137, Math.cos(a) * 0.137, 0.054);
      tick.rotation.z = -a;
      g.add(tick);
    }
    const hand = (long: number, wide: number, m: THREE.Material, z: number) => {
      const h = mesh(
        new THREE.BoxGeometry(wide, long, 0.003).translate(0, long * 0.42, 0),
        m,
        0,
        0,
        z,
      );
      g.add(h);
      return h;
    };
    const [hours, minutes, seconds] = [
      hand(0.092, 0.012, k.dark, 0.057),
      hand(0.135, 0.008, k.dark, 0.06),
      hand(0.14, 0.003, k.accent, 0.063),
    ];
    return {
      group: g,
      update() {
        const now = new Date(); // the time where you are
        const s = now.getSeconds();
        const m = now.getMinutes() + s / 60;
        seconds!.rotation.z = (-s / 60) * Math.PI * 2;
        minutes!.rotation.z = (-m / 60) * Math.PI * 2;
        hours!.rotation.z = (-(now.getHours() + m / 60) / 12) * Math.PI * 2;
      },
    };
  },

  /** Hangs in a corner and never takes its eye off you. */
  camera(k, style) {
    const g = new THREE.Group();
    g.add(mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.03, 32).rotateX(Math.PI / 2), k.metal));
    const arm = mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.2, 16).rotateX(Math.PI / 2), k.metal);
    arm.position.z = 0.1;
    const head = new THREE.Group();
    head.position.z = 0.22;
    const shell = mesh(new THREE.SphereGeometry(0.1, 32, 24), k.frame);
    shell.scale.set(0.86, 0.86, 1.2);
    head.add(shell);
    const barrel = new THREE.CylinderGeometry(0.052, 0.06, 0.09, 32).rotateX(Math.PI / 2);
    head.add(mesh(barrel, k.dark, 0, 0, 0.105));
    head.add(mesh(new THREE.TorusGeometry(0.052, 0.007, 10, 36), k.metal, 0, 0, 0.15));
    const eye = glow(style === "classic" ? 0xff3b26 : 0xffb648, 1.8);
    head.add(mesh(new THREE.SphereGeometry(0.03, 20, 14), eye, 0, 0, 0.136));
    g.add(arm, head);
    const [want, have] = [new THREE.Quaternion(), new THREE.Quaternion()];
    const [at, m, up] = [new THREE.Vector3(), new THREE.Matrix4(), new THREE.Vector3(0, 1, 0)];
    let ready = false;
    return {
      group: g,
      update(dt, you) {
        head.getWorldPosition(at);
        want.setFromRotationMatrix(m.lookAt(you, at, up)); // +z toward you
        if (ready) have.slerp(want, 1 - Math.exp(-dt * 3.5));
        else have.copy(want);
        ready = true;
        g.getWorldQuaternion(head.quaternion).invert().multiply(have);
      },
    };
  },

  mirror(k) {
    const g = new THREE.Group();
    const [w, h] = [1.05, 2];
    for (const s of [-1, 1]) {
      g.add(mesh(box(0.05, h + 0.1, 0.05), k.metal, (s * (w + 0.05)) / 2, 0, 0.02));
      g.add(mesh(box(w + 0.1, 0.05, 0.05), k.metal, 0, (s * (h + 0.05)) / 2, 0.02));
    }
    const mirror = new THREE.Mesh(new THREE.PlaneGeometry(w, h));
    mirror.position.z = 0.012;
    g.add(mirror);
    return { group: g, mirror };
  },
};

export function makeDecor(what: DecorKind, style: Style): Decor {
  const d = pieces[what](KIT[style], style);
  if (d.solid) {
    // the soft dark patch things leave on a floor
    const under = new THREE.Mesh(
      new THREE.PlaneGeometry(d.solid[0] * 1.5, d.solid[2] * 1.7).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        map: softDot,
        color: 0x000000,
        transparent: true,
        opacity: 0.6,
        depthWrite: false,
      }),
    );
    under.position.y = 0.008;
    d.group.add(under);
  }
  return d;
}
