import * as THREE from "three";

// Original lab props built from primitives: white shells, dark trim, light strips that say state.

const white = new THREE.MeshStandardMaterial({ color: 0xe9ebee, roughness: 0.3 });
const dark = new THREE.MeshStandardMaterial({ color: 0x2b2f35, roughness: 0.5, metalness: 0.5 });
const glow = (color: number) => new THREE.MeshBasicMaterial({ color });

const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  return m;
};

/** 0.5 m weighted cube: `body` is its own material so the grill can darken it. */
export function makeCube(trim = 0x8fd3ff): {
  group: THREE.Group;
  body: THREE.MeshStandardMaterial;
} {
  const body = white.clone();
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(0.46, 0.46, 0.46), body));
  // dark bumpers along the 12 edges
  for (const a of [0, 1, 2])
    for (const s of [-1, 1])
      for (const t of [-1, 1]) {
        const size: [number, number, number] = [0.08, 0.08, 0.08];
        size[a] = 0.5;
        const p = [0, 0, 0];
        p[(a + 1) % 3] = s * 0.23;
        p[(a + 2) % 3] = t * 0.23;
        g.add(mesh(new THREE.BoxGeometry(...size), dark, ...(p as [number, number, number])));
      }
  // a lit square on every face
  const light = glow(trim);
  for (const n of [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ]) {
    const sq = mesh(
      new THREE.PlaneGeometry(0.14, 0.14),
      light,
      ...(n.map((v) => v * 0.232) as [number, number, number]),
    );
    sq.lookAt(sq.position.clone().multiplyScalar(2));
    g.add(sq);
  }
  return { group: g, body };
}

/** Floor button: dark base, a top that sinks and lights up green while pressed. */
export function makeButton(): { group: THREE.Group; set(pressed: boolean): void } {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.75, 0.8, 0.1, 40), dark, 0, 0.05, 0));
  const ringMat = glow(0xe0442f);
  g.add(mesh(new THREE.TorusGeometry(0.66, 0.025, 8, 48), ringMat, 0, 0.1, 0).rotateX(Math.PI / 2));
  const topMat = new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.4 });
  const top = mesh(new THREE.CylinderGeometry(0.58, 0.6, 0.1, 40), topMat, 0, 0.14, 0);
  g.add(top);
  return {
    group: g,
    set(pressed) {
      top.position.y = pressed ? 0.09 : 0.14;
      topMat.color.set(pressed ? 0x2ecc71 : 0xc0392b);
      ringMat.color.set(pressed ? 0x3dff8a : 0xe0442f);
    },
  };
}

/** Sliding door panel sized `s` (thin along one horizontal axis), with a status strip. */
export function makeDoor(s: [number, number, number]): {
  group: THREE.Group;
  set(open: boolean): void;
} {
  const g = new THREE.Group();
  const thinX = s[0] < s[2];
  // drawn 80% as thick as its box: raised into the wall it hides inside it instead of sharing
  // the wall's faces (which flicker, z-fighting)
  const [w, h, d] = [thinX ? s[2] : s[0], s[1], (thinX ? s[0] : s[2]) * 0.8];
  const inner = new THREE.Group();
  inner.add(mesh(new THREE.BoxGeometry(w, h, d * 0.6), white));
  inner.add(mesh(new THREE.BoxGeometry(w, 0.12, d), dark, 0, h / 2 - 0.06, 0));
  inner.add(mesh(new THREE.BoxGeometry(w, 0.12, d), dark, 0, -h / 2 + 0.06, 0));
  inner.add(mesh(new THREE.BoxGeometry(0.1, h, d), dark, -w / 2 + 0.05, 0, 0));
  inner.add(mesh(new THREE.BoxGeometry(0.1, h, d), dark, w / 2 - 0.05, 0, 0));
  const strip = glow(0xe0442f);
  for (const side of [-1, 1])
    inner.add(
      mesh(new THREE.BoxGeometry(w * 0.7, 0.08, 0.02), strip, 0, 0.2, side * (d * 0.3 + 0.011)),
    );
  if (thinX) inner.rotation.y = Math.PI / 2;
  g.add(inner);
  return { group: g, set: (open) => strip.color.set(open ? 0x3dff8a : 0xe0442f) };
}

/** Pellet launcher or catcher: a dark housing with a lit ring around its mouth, facing +y. */
export function makeEmitter(color: number): { group: THREE.Group; ring: THREE.MeshBasicMaterial } {
  const g = new THREE.Group();
  const ring = glow(color);
  g.add(mesh(new THREE.CylinderGeometry(0.55, 0.6, 0.3, 32), dark, 0, -0.1, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.42, 0.5, 0.12, 32), white, 0, 0.1, 0));
  g.add(mesh(new THREE.TorusGeometry(0.3, 0.05, 10, 40), ring, 0, 0.17, 0).rotateX(Math.PI / 2));
  g.add(mesh(new THREE.CircleGeometry(0.25, 32), dark, 0, 0.165, 0).rotateX(-Math.PI / 2));
  return { group: g, ring };
}

/** Lathe around the gun's axis: profile is [radius, distance forward], placed from `z` on. */
function lathe(profile: [number, number][], mat: THREE.Material, z: number, segments = 32) {
  const geo = new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    segments,
  ).rotateX(-Math.PI / 2); // lathe's +y becomes forward (-z)
  return mesh(geo, mat, 0, 0, z);
}

/**
 * The portal gun in your hands, drawn in its own pass after the world. Our own design: a white
 * shell, a glass chamber with a coil that glows in the colour fired last (Portal's gun also
 * shows that colour), and a flared emitter with four fins and a lit muzzle ring.
 */
export function makeGun(): { group: THREE.Group; setColor(c: number): void } {
  const g = new THREE.Group();
  const lit = glow(0x2f8cff);
  const glass = new THREE.MeshStandardMaterial({
    color: 0xdff1ff,
    transparent: true,
    opacity: 0.25,
    roughness: 0.05,
    depthWrite: false,
  });
  // rear shell: rounded back, swelling, then tapering into the chamber
  g.add(
    lathe(
      [
        [0, 0],
        [0.045, 0.004],
        [0.075, 0.03],
        [0.092, 0.08],
        [0.095, 0.15],
        [0.088, 0.22],
        [0.068, 0.26],
        [0.06, 0.27],
      ],
      white,
      0.27,
      48,
    ),
  );
  g.add(
    lathe(
      [
        [0.096, 0.15],
        [0.096, 0.158],
      ],
      dark,
      0.27,
      48,
    ),
  ); // seam band
  // glass chamber with a glowing coil inside
  g.add(
    lathe(
      [
        [0.058, 0],
        [0.058, 0.12],
      ],
      glass,
      0,
      32,
    ),
  );
  const helix = new THREE.CatmullRomCurve3(
    Array.from({ length: 65 }, (_, i) => {
      const a = (i / 64) * Math.PI * 2 * 5;
      return new THREE.Vector3(Math.cos(a) * 0.032, Math.sin(a) * 0.032, -(i / 64) * 0.11);
    }),
  );
  g.add(mesh(new THREE.TubeGeometry(helix, 200, 0.006, 6), lit, 0, 0, -0.005));
  g.add(
    mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.12, 8).rotateX(Math.PI / 2), lit, 0, 0, -0.06),
  );
  // dark collar flaring into the emitter
  g.add(
    lathe(
      [
        [0.064, 0],
        [0.068, 0.015],
        [0.052, 0.04],
        [0.05, 0.08],
        [0.07, 0.13],
        [0.088, 0.15],
        [0.084, 0.155],
        [0.062, 0.15],
        [0.04, 0.12],
      ],
      dark,
      -0.12,
      40,
    ),
  );
  g.add(mesh(new THREE.TorusGeometry(0.075, 0.007, 8, 40), lit, 0, 0, -0.272));
  for (let k = 0; k < 4; k++) {
    const fin = new THREE.Group();
    fin.add(mesh(new THREE.BoxGeometry(0.008, 0.035, 0.11), white, 0, 0.075, -0.2).rotateX(-0.25));
    fin.rotation.z = Math.PI / 4 + (k * Math.PI) / 2;
    g.add(fin);
  }
  // grip, trigger and a top rail
  g.add(mesh(new THREE.BoxGeometry(0.04, 0.11, 0.05), dark, 0, -0.11, 0.14).rotateX(0.35));
  g.add(mesh(new THREE.BoxGeometry(0.012, 0.035, 0.02), dark, 0, -0.085, 0.085));
  g.add(mesh(new THREE.BoxGeometry(0.024, 0.016, 0.14), dark, 0, 0.09, 0.13));
  return {
    group: g,
    setColor: (c) => lit.color.set(c),
  };
}

/**
 * Exit elevator: a lit disc with a glass tube, open on local +z. `close(k)` swings a glass
 * door across the gap, k from 0 (open) to 1 (shut).
 */
export function makeElevator(r: number): { group: THREE.Group; close(k: number): void } {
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
  g.add(
    mesh(new THREE.TorusGeometry(r - 0.12, 0.03, 8, 48), glow(0x8fd3ff), 0, 0.13, 0).rotateX(
      Math.PI / 2,
    ),
  );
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
 * Sentry of our own design: three dark legs, a white drum with a dark visor and a red lens,
 * facing local +z. 1.1 m tall and narrow, so a dropped cube or a toss tips it over. `set`
 * shows its state: lens bright while it sees you, dark once it is knocked over.
 */
export function makeTurret(): {
  group: THREE.Group;
  shell: THREE.MeshStandardMaterial;
  set: (state: "idle" | "alert" | "off") => void;
} {
  const g = new THREE.Group();
  const shell = white.clone();
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + Math.PI / 6;
    const leg = mesh(new THREE.CylinderGeometry(0.025, 0.02, 0.62, 8), dark);
    leg.position.set(Math.sin(a) * 0.12, -0.27, Math.cos(a) * 0.12);
    leg.rotation.set(Math.cos(a) * 0.35, 0, -Math.sin(a) * 0.35);
    g.add(leg);
  }
  g.add(mesh(new THREE.CylinderGeometry(0.17, 0.19, 0.5, 24), shell, 0, 0.22, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.06, 24), dark, 0, 0.5, 0));
  g.add(mesh(new THREE.BoxGeometry(0.22, 0.09, 0.06), dark, 0, 0.3, 0.17)); // visor
  const lens = glow(0xff2a1a);
  g.add(mesh(new THREE.CircleGeometry(0.03, 16), lens, 0, 0.3, 0.201));
  g.add(mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.2, 6), dark, 0.08, 0.62, 0)); // antenna
  return {
    group: g,
    shell,
    set: (s) => lens.color.set(s === "alert" ? 0xff2a1a : s === "idle" ? 0x8a1a10 : 0x1a1a1a),
  };
}

/** Cube dropper: a white tube with a lit ring that hangs over where its cube drops in. */
export function makeDropper(): THREE.Group {
  const g = new THREE.Group();
  const tube = white.clone();
  tube.side = THREE.DoubleSide;
  g.add(mesh(new THREE.CylinderGeometry(0.45, 0.45, 1, 24, 1, true), tube, 0, 0.5, 0));
  g.add(mesh(new THREE.TorusGeometry(0.46, 0.04, 8, 32), dark, 0, 0, 0).rotateX(Math.PI / 2));
  g.add(
    mesh(new THREE.TorusGeometry(0.4, 0.015, 8, 32), glow(0x8fd3ff), 0, 0.03, 0).rotateX(
      Math.PI / 2,
    ),
  );
  return g;
}

/** Pedestal button of our own design: a slim dark post with a round red cap, 1 m tall. */
export function makePedestal(): { group: THREE.Group; set(on: boolean): void } {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.06, 24), dark, 0, 0.03, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.86, 16), white, 0, 0.46, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.13, 0.11, 0.08, 24), dark, 0, 0.92, 0));
  const cap = new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.4 });
  g.add(mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.05, 24), cap, 0, 0.98, 0));
  return { group: g, set: (on) => void cap.color.set(on ? 0x2ecc71 : 0xc0392b) };
}

/**
 * Rocket turret of our own design: a dark ceiling or floor mount with a white launch tube on a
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
  head.add(mesh(new THREE.BoxGeometry(0.34, 0.3, 0.5), white));
  const tube = mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.7, 16), dark, 0, 0, 0.25);
  tube.rotation.x = Math.PI / 2;
  head.add(tube);
  const eye = glow(0x8a1a10);
  head.add(mesh(new THREE.CircleGeometry(0.06, 16), eye, 0.12, 0.06, 0.251));
  g.add(head);
  return {
    group: g,
    head,
    set: (st) => eye.color.set(st === "fire" ? 0xffffff : st === "locking" ? 0xff2a1a : 0x8a1a10),
  };
}
