import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";

/** Axis-aligned box: center, full size, and whether portals stick to it. */
export type Box = { p: [number, number, number]; s: [number, number, number]; portal?: boolean };

const box = (
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  portal = false,
): Box => ({
  p: [x, y, z],
  s: [sx, sy, sz],
  portal,
});

// Level 1, "Ledge": the cube sits on a 4 m ledge you cannot jump to. Portal up, bring it
// down to the button, the door opens, walk out. Room is 16 x 16 x 8, light panels take portals,
// grey ones (some walls, half the floor, ceiling, ledge) don't.
const floor: Box[] = [];
for (const x of [-6, -2, 2, 6])
  for (const z of [-6, -2, 2, 6])
    floor.push(box(x, -0.25, z, 4, 0.5, 4, !(x === 6 && z === -6) && (x + z) % 8 !== 0));

export const LEVEL = {
  spawn: new THREE.Vector3(0, 1, 5),
  cube: new THREE.Vector3(7.2, 4.4, -5), // front corner of the ledge, clear of where you land
  button: new THREE.Vector3(-4, 0, -2),
  door: box(-8.25, 1.5, 0, 0.5, 3, 2),
  exitX: -12.5,
  boxes: [
    ...floor,
    box(0, 8.25, 0, 17, 0.5, 17), // ceiling
    // north wall (z = -8)
    box(-6, 4, -8.25, 4, 8, 0.5, true),
    box(-2, 4, -8.25, 4, 8, 0.5, true),
    box(2, 4, -8.25, 4, 8, 0.5),
    box(6, 2, -8.25, 4, 4, 0.5),
    box(6, 6, -8.25, 4, 4, 0.5, true), // above the ledge
    // south wall (z = 8)
    box(-6, 4, 8.25, 4, 8, 0.5, true),
    box(-2, 4, 8.25, 4, 8, 0.5, true),
    box(2, 4, 8.25, 4, 8, 0.5, true),
    box(6, 4, 8.25, 4, 8, 0.5),
    // east wall (x = 8)
    box(8.25, 4, -6.25, 0.5, 8, 4.5),
    box(8.25, 4, -2, 0.5, 8, 4, true),
    box(8.25, 4, 2, 0.5, 8, 4),
    box(8.25, 4, 6.25, 0.5, 8, 4.5, true),
    // west wall (x = -8) with the door opening at z = -1..1, y = 0..3
    box(-8.25, 4, -4.75, 0.5, 8, 7.5, true),
    box(-8.25, 4, 4.75, 0.5, 8, 7.5, true),
    box(-8.25, 5.5, 0, 0.5, 5, 2),
    box(6, 2, -6, 4, 4, 4), // the ledge
    // exit corridor
    box(-11.5, -0.25, 0, 6, 0.5, 3),
    box(-11.5, 3.25, 0, 6, 0.5, 3),
    box(-11.5, 1.5, 1.25, 6, 3, 0.5),
    box(-11.5, 1.5, -1.25, 6, 3, 0.5),
    box(-14.75, 1.5, 0, 0.5, 3, 3),
  ],
};

export type Host = { center: THREE.Vector3; half: THREE.Vector3; portal: boolean };

const grey = new THREE.MeshStandardMaterial({ color: 0x5d636b, roughness: 0.9 });
const light = new THREE.MeshStandardMaterial({ color: 0xe6e9ed, roughness: 0.7 });
const edges = new THREE.LineBasicMaterial({ color: 0x24272c });

export function boxMesh(b: Box, material: THREE.Material): THREE.Mesh {
  const geo = new THREE.BoxGeometry(...b.s);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(...b.p);
  mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), edges));
  return mesh;
}

/** Builds meshes and fixed colliders; returns collider handle -> box, for the portal gun. */
export function buildLevel(scene: THREE.Scene, world: RAPIER.World): Map<number, Host> {
  const hosts = new Map<number, Host>();
  for (const b of LEVEL.boxes) {
    scene.add(boxMesh(b, b.portal ? light : grey));
    const half = new THREE.Vector3(...b.s).multiplyScalar(0.5);
    const c = world.createCollider(
      RAPIER.ColliderDesc.cuboid(half.x, half.y, half.z).setTranslation(...b.p),
    );
    hosts.set(c.handle, { center: new THREE.Vector3(...b.p), half, portal: !!b.portal });
  }
  return hosts;
}
