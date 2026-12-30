import * as THREE from "three";
import {
  type Gun,
  glow,
  lathe,
  lit,
  makeCable as cable,
  makeElevator as elevator,
  mesh,
  timerRing,
} from "./models";
import type { Cable } from "./cables";
import { recoil } from "./fx";

// The Foldaway style's props: the furniture of an old postal service, in cream enamel, dark slate
// and brass. Same shapes and sizes to the physics as models.ts, other clothes. Coral = off,
// mint = on, always with a change of shape as well.

const cream = new THREE.MeshStandardMaterial({ color: 0xe6dcc6, roughness: 0.35 });
const dark = new THREE.MeshStandardMaterial({ color: 0x24302f, roughness: 0.55, metalness: 0.3 });
const brass = new THREE.MeshStandardMaterial({ color: 0xc79a52, roughness: 0.3, metalness: 0.85 });

const OFF = lit(0xff5236, 1.7);
const ON = lit(0x35e6a6, 2.2);

function picture(size: number, draw: (c: CanvasRenderingContext2D) => void): THREE.Texture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  draw(canvas.getContext("2d")!);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A parcel's side: kraft board, tape, a stamp. `special`: the red-taped one you keep. */
const parcelSide = (special: boolean) =>
  picture(256, (c) => {
    c.fillStyle = special ? "#d9b98a" : "#c79f6c";
    c.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 4) {
      c.fillStyle = y % 8 ? "rgba(0,0,0,0.03)" : "rgba(255,255,255,0.04)";
      c.fillRect(0, y, 256, 2);
    }
    c.fillStyle = special ? "#c8402f" : "#efe5cf"; // tape
    c.fillRect(104, 0, 48, 256);
    c.fillStyle = "rgba(0,0,0,0.12)";
    c.fillRect(104, 0, 3, 256);
    c.fillRect(149, 0, 3, 256);
    c.fillStyle = "#f7f1e2"; // stamp
    c.fillRect(176, 28, 48, 58);
    c.fillStyle = special ? "#c8402f" : "#2f6f69";
    c.fillRect(182, 34, 36, 46);
    c.fillStyle = "#f7f1e2"; // on it, the Post's mark: two doors
    c.beginPath();
    c.roundRect(187, 44, 11, 26, 5);
    c.roundRect(202, 44, 11, 26, 5);
    c.fill();
    c.fillStyle = "rgba(40,28,14,0.55)"; // address lines
    for (const [y, w] of [
      [176, 58],
      [190, 66],
      [204, 40],
    ] as const)
      c.fillRect(22, y, w, 5);
  });
const parcelMats = [false, true].map(
  (k) => new THREE.MeshStandardMaterial({ map: parcelSide(k), roughness: 0.75 }),
);

/** A 0.5 m parcel with brass corners. `body` is its own material so customs can darken it. */
export function makeCube(special = false): {
  group: THREE.Group;
  body: THREE.MeshStandardMaterial;
} {
  const body = parcelMats[special ? 1 : 0]!.clone();
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(0.48, 0.48, 0.48), body));
  const cap = new THREE.BoxGeometry(0.1, 0.1, 0.1);
  for (const x of [-1, 1])
    for (const y of [-1, 1])
      for (const z of [-1, 1]) g.add(mesh(cap, brass, x * 0.2, y * 0.2, z * 0.2));
  return { group: g, body };
}

/** Floor scale: a brass-rimmed plate that sinks under weight; its ring says off or on. */
export function makeButton(): { group: THREE.Group; set(pressed: boolean): void } {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.76, 0.82, 0.08, 48), dark, 0, 0.04, 0));
  g.add(mesh(new THREE.TorusGeometry(0.72, 0.018, 8, 64), brass, 0, 0.08, 0).rotateX(Math.PI / 2));
  const ring = new THREE.MeshBasicMaterial({ color: OFF });
  g.add(mesh(new THREE.TorusGeometry(0.64, 0.026, 8, 64), ring, 0, 0.09, 0).rotateX(Math.PI / 2));
  const top = new THREE.Group();
  top.add(mesh(new THREE.CylinderGeometry(0.57, 0.59, 0.1, 48), cream));
  // a parcel outline: this is where one goes
  for (const [w, d, x, z] of [
    [0.4, 0.025, 0, 0.2],
    [0.4, 0.025, 0, -0.2],
    [0.025, 0.4, 0.2, 0],
    [0.025, 0.4, -0.2, 0],
  ] as const)
    top.add(mesh(new THREE.BoxGeometry(w, 0.006, d), ring, x, 0.052, z));
  top.position.y = 0.14;
  g.add(top);
  return {
    group: g,
    set(pressed) {
      top.position.y += ((pressed ? 0.085 : 0.14) - top.position.y) * 0.25;
      ring.color.copy(pressed ? ON : OFF);
    },
  };
}

/**
 * Sliding door panel sized `s` (thin along one horizontal axis). One lamp per switch it waits
 * for, so a half-open puzzle says how much is left; the bars turn into ticks as they come on.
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
  inner.add(mesh(new THREE.BoxGeometry(w, h, d * 0.6), cream));
  for (const y of [-1, 1])
    inner.add(mesh(new THREE.BoxGeometry(w, 0.1, d), dark, 0, y * (h / 2 - 0.05), 0));
  for (const x of [-1, 1])
    inner.add(mesh(new THREE.BoxGeometry(0.08, h, d), dark, x * (w / 2 - 0.04), 0, 0));
  inner.add(mesh(new THREE.BoxGeometry(0.02, h, d * 0.64), dark)); // the two leaves meet here
  for (const y of [-0.62, 0.95])
    inner.add(mesh(new THREE.BoxGeometry(w * 0.86, 0.02, d * 0.66), brass, 0, y * (h / 3), 0));
  const icons = Array.from({ length: lamps }, (_, k) => {
    const mat = new THREE.MeshBasicMaterial({ color: OFF });
    const faces = [-1, 1].map((side) => {
      const face = new THREE.Group();
      face.position.set((k - (lamps - 1) / 2) * 0.46, h * 0.12, side * (d * 0.3 + 0.02));
      if (side < 0) face.rotation.y = Math.PI;
      face.add(mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.03, 32).rotateX(Math.PI / 2), dark));
      face.add(mesh(new THREE.TorusGeometry(0.16, 0.012, 8, 40), mat, 0, 0, 0.016));
      const bar = mesh(new THREE.BoxGeometry(0.16, 0.034, 0.01), mat, 0, 0, 0.022);
      const tick = new THREE.Group();
      tick.add(mesh(new THREE.BoxGeometry(0.075, 0.032, 0.01), mat, -0.045, -0.022, 0.022));
      tick.children[0]!.rotation.z = -Math.PI / 4;
      tick.add(mesh(new THREE.BoxGeometry(0.15, 0.032, 0.01), mat, 0.03, 0.006, 0.022));
      tick.children[1]!.rotation.z = Math.PI / 4;
      face.add(bar, tick);
      inner.add(face);
      return { bar, tick };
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
          f.bar.visible = !on[k];
          f.tick.visible = !!on[k];
        }
      }),
  };
}

/**
 * Spark launcher or catcher, facing +y. The launcher has a pointed brass nozzle; the catcher is
 * an open bowl whose ring says off or on, so the two never look alike.
 */
export function makeEmitter(launcher: boolean): { group: THREE.Group; set(on: boolean): void } {
  const g = new THREE.Group();
  const ring = launcher ? glow(0xffc56b) : new THREE.MeshBasicMaterial({ color: OFF });
  g.add(mesh(new THREE.CylinderGeometry(0.55, 0.6, 0.3, 40), dark, 0, -0.1, 0));
  if (launcher) {
    g.add(mesh(new THREE.CylinderGeometry(0.2, 0.46, 0.2, 40), brass, 0, 0.13, 0));
    g.add(mesh(new THREE.TorusGeometry(0.2, 0.03, 10, 40), ring, 0, 0.23, 0).rotateX(Math.PI / 2));
  } else {
    g.add(
      mesh(new THREE.TorusGeometry(0.46, 0.07, 12, 48), cream, 0, 0.08, 0).rotateX(Math.PI / 2),
    );
    g.add(mesh(new THREE.TorusGeometry(0.34, 0.04, 10, 48), ring, 0, 0.1, 0).rotateX(Math.PI / 2));
    g.add(mesh(new THREE.TorusGeometry(0.17, 0.02, 10, 40), ring, 0, 0.07, 0).rotateX(Math.PI / 2));
  }
  return { group: g, set: (on) => void ring.color.copy(on ? ON : OFF) };
}

/** Dashes while off, a solid line of running light while on. */
export const makeCable = (c: Cable) => cable(c, [OFF, ON], false);

/**
 * The folder: the device that folds two places together. A cream body with a brass hinge, and
 * two arms, violet and gold, that close toward each other. `setColor` lights the core in the
 * colour fired last; the gold arm stays dark until the device can open the second door.
 */
export function makeGun(): Gun {
  const g = new THREE.Group();
  const core = glow(0x8f6bff);
  // body: rounded back, swelling, tapering to the hinge
  g.add(
    lathe(
      [
        [0, 0],
        [0.05, 0.004],
        [0.078, 0.03],
        [0.09, 0.09],
        [0.088, 0.18],
        [0.07, 0.25],
        [0.055, 0.28],
      ],
      cream,
      0.28,
      48,
    ),
  );
  for (const z of [0.2, 0.1])
    g.add(mesh(new THREE.TorusGeometry(0.0905, 0.004, 8, 56), brass, 0, 0, z));
  // the hinge: a glowing drum between two brass caps, across the barrel
  g.add(
    mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.1, 32).rotateZ(Math.PI / 2), core, 0, 0, -0.03),
  );
  for (const x of [-1, 1])
    g.add(
      mesh(
        new THREE.CylinderGeometry(0.056, 0.056, 0.018, 32).rotateZ(Math.PI / 2),
        brass,
        x * 0.058,
        0,
        -0.03,
      ),
    );
  // two flat arms, like a letter half folded
  const leaves: THREE.Group[] = [];
  const arms = [0x8f6bff, 0xffb627].map((hex, k) => {
    const edge = glow(hex, 1.6);
    const arm = new THREE.Group();
    const s = k ? 1 : -1;
    arm.add(mesh(new THREE.BoxGeometry(0.014, 0.1, 0.2), dark, 0, 0, -0.1));
    arm.add(mesh(new THREE.BoxGeometry(0.006, 0.074, 0.15), cream, s * 0.009, 0, -0.1));
    arm.add(mesh(new THREE.BoxGeometry(0.018, 0.108, 0.008), edge, 0, 0, -0.204));
    arm.add(mesh(new THREE.BoxGeometry(0.018, 0.006, 0.2), edge, 0, 0.053, -0.1));
    arm.position.set(s * 0.05, 0, -0.05);
    arm.rotation.y = s * 0.16;
    g.add(arm);
    leaves.push(arm);
    return edge;
  });
  // grip, trigger, sight
  g.add(mesh(new THREE.BoxGeometry(0.04, 0.12, 0.05), dark, 0, -0.115, 0.14).rotateX(0.35));
  g.add(mesh(new THREE.BoxGeometry(0.012, 0.035, 0.02), brass, 0, -0.088, 0.085));
  g.add(mesh(new THREE.BoxGeometry(0.02, 0.014, 0.12), dark, 0, 0.09, 0.15));
  let color = 0;
  return {
    group: g,
    fire(t) {
      const open = recoil(t);
      leaves.forEach((leaf, k) => (leaf.rotation.y = (k ? 1 : -1) * (0.16 + open * 0.5)));
      core.color.copy(lit(color, 2.4 + 3 * Math.exp(-(((t - 0.3) / 0.13) ** 2))));
    },
    setColor(c, both) {
      color = c;
      arms[1]!.color.copy(both ? lit(0xffb627, 1.6) : lit(0x3a3428, 1));
    },
  };
}

export const makeElevator = (r: number) => elevator(r, brass, [0x35e6a6, 0xffe2b0]);

/**
 * A franking machine on three legs: a squat drum with a brass stamp arm and one round lens,
 * facing local +z. It stamps whatever moves. 1.1 m tall and narrow, so a dropped parcel or a
 * push tips it over. `set` shows its state: the lens is bright while it sees you, dark for good
 * once it is over.
 */
export function makeTurret(): {
  group: THREE.Group;
  shell: THREE.MeshStandardMaterial;
  set: (state: "idle" | "alert" | "off") => void;
} {
  const g = new THREE.Group();
  const shell = cream.clone();
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + Math.PI / 6;
    const leg = mesh(new THREE.CylinderGeometry(0.022, 0.03, 0.62, 8), dark);
    leg.position.set(Math.sin(a) * 0.12, -0.27, Math.cos(a) * 0.12);
    leg.rotation.set(Math.cos(a) * 0.35, 0, -Math.sin(a) * 0.35);
    g.add(leg);
  }
  g.add(
    mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.3, 32).rotateZ(Math.PI / 2), shell, 0, 0.26, 0),
  );
  for (const x of [-1, 1])
    g.add(
      mesh(
        new THREE.CylinderGeometry(0.17, 0.17, 0.03, 32).rotateZ(Math.PI / 2),
        brass,
        x * 0.16,
        0.26,
        0,
      ),
    );
  g.add(
    mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.05, 32).rotateX(Math.PI / 2), dark, 0, 0.3, 0.19),
  );
  const lens = glow(0xff5236);
  g.add(mesh(new THREE.CircleGeometry(0.06, 24), lens, 0, 0.3, 0.217));
  g.add(mesh(new THREE.BoxGeometry(0.06, 0.04, 0.24), brass, 0, 0.5, 0.05)); // the stamp arm
  g.add(mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.07, 20), dark, 0, 0.47, 0.17));
  return {
    group: g,
    shell,
    set: (s) => void lens.color.copy(lit(0xff5236, s === "alert" ? 5 : s === "idle" ? 1 : 0.05)),
  };
}

/** Cube dropper: a cream chute with a brass lip that hangs over where its cube drops in. */
export function makeDropper(): THREE.Group {
  const g = new THREE.Group();
  const tube = cream.clone();
  tube.side = THREE.DoubleSide;
  g.add(mesh(new THREE.CylinderGeometry(0.45, 0.45, 1, 24, 1, true), tube, 0, 0.5, 0));
  g.add(mesh(new THREE.TorusGeometry(0.46, 0.04, 8, 32), brass, 0, 0, 0).rotateX(Math.PI / 2));
  g.add(
    mesh(new THREE.TorusGeometry(0.4, 0.015, 8, 32), glow(0xffe2b0), 0, 0.03, 0).rotateX(
      Math.PI / 2,
    ),
  );
  return g;
}

/**
 * A desk bell on a post, 1 m tall. Ringing it runs its timer: the ring around the bell empties
 * as the time runs out. `bare`: just the post, as a stand.
 */
export function makePedestal(bare = false): {
  group: THREE.Group;
  set(on: boolean, left?: number): void;
  press(): void;
} {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.06, 32), dark, 0, 0.03, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.05, 0.075, 0.86, 20), cream, 0, 0.46, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.16, 0.13, 0.06, 32), dark, 0, 0.91, 0));
  const dome = new THREE.SphereGeometry(0.1, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2);
  const bell = mesh(dome, brass, 0, 0.94, 0);
  const knob = mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.05, 16), dark, 0, 1.05, 0);
  const { ring, mat, show } = timerRing(0.14, 0.012, 0.945);
  if (!bare) g.add(bell, knob, ring);
  return {
    group: g,
    press: () => void (knob.position.y = 1.02),
    set(on, left = 0) {
      mat.color.copy(on ? ON : OFF);
      show(on ? left : 1);
      knob.position.y += (1.05 - knob.position.y) * 0.1;
    },
  };
}

/**
 * The airmail cannon: a dark ceiling or floor mount with a cream launch tube on a
 * yoke and a lock-on laser. `aim` turns the tube (world direction); `set` shows lock state.
 */
export function makeRocketTurret(): {
  group: THREE.Group;
  head: THREE.Group;
  set: (state: "idle" | "locking" | "fire") => void;
} {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.35, 0.45, 0.3, 24), dark, 0, -0.45, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.5, 12), dark, 0, -0.2, 0));
  const head = new THREE.Group();
  head.add(mesh(new THREE.BoxGeometry(0.34, 0.3, 0.5), cream));
  head.add(mesh(new THREE.TorusGeometry(0.12, 0.02, 8, 32), brass, 0, 0, 0.6));
  const tube = mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.7, 16), dark, 0, 0, 0.25);
  tube.rotation.x = Math.PI / 2;
  head.add(tube);
  const eye = glow(0x8a1a10);
  head.add(mesh(new THREE.CircleGeometry(0.06, 16), eye, 0.12, 0.06, 0.251));
  g.add(head);
  return {
    group: g,
    head,
    set: (st) => void eye.color.copy(lit(0xff5236, st === "fire" ? 8 : st === "locking" ? 4 : 0.8)),
  };
}
