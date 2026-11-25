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
export function makeCube(): { group: THREE.Group; body: THREE.MeshStandardMaterial } {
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
  const light = glow(0x8fd3ff);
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
  const [w, h, d] = [thinX ? s[2] : s[0], s[1], thinX ? s[0] : s[2]];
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

/**
 * The portal gun in your hands, drawn in its own pass after the world. Like Portal's, a light
 * on it shows the colour fired last. `kick` pushes it back when firing.
 */
export function makeGun(): { group: THREE.Group; setColor(c: number): void } {
  const g = new THREE.Group();
  const body = mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.42, 24), white).rotateX(Math.PI / 2);
  g.add(body);
  g.add(mesh(new THREE.SphereGeometry(0.095, 24, 16), white, 0, 0, 0.21));
  g.add(mesh(new THREE.BoxGeometry(0.06, 0.16, 0.08), dark, 0, -0.12, 0.12).rotateX(0.3)); // grip
  // glass core along the top, lit in the last colour
  const core = glow(0x2f8cff);
  g.add(
    mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.24, 12), core, 0, 0.082, 0).rotateX(
      Math.PI / 2,
    ),
  );
  // dark front collar and three prongs
  g.add(
    mesh(new THREE.CylinderGeometry(0.085, 0.075, 0.06, 24), dark, 0, 0, -0.23).rotateX(
      Math.PI / 2,
    ),
  );
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + Math.PI / 2;
    const prong = mesh(
      new THREE.BoxGeometry(0.025, 0.025, 0.16),
      dark,
      Math.cos(a) * 0.07,
      Math.sin(a) * 0.07,
      -0.3,
    );
    prong.lookAt(new THREE.Vector3(Math.cos(a) * 0.03, Math.sin(a) * 0.03, -0.42));
    g.add(prong);
  }
  g.add(mesh(new THREE.SphereGeometry(0.025, 12, 8), core, 0, 0, -0.32));
  return { group: g, setColor: (c) => core.color.set(c) };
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
