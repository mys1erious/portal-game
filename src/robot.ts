import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

// You are a test robot. The mannequin of body.ts gives the limbs and their joints; its human head
// and trunk are swapped here for a robot's: one round eye, an egg of a chest and sprung heels.

export type Robot = {
  shell: number;
  joints: number;
  metal: number;
  eye: number;
  cap: boolean; // the courier's
};

const v2 = (points: [number, number][]) => points.map(([r, y]) => new THREE.Vector2(r, y));

/** Rebuilds the mannequin under `root`; the function it returns paints it for a style. */
export function build(root: THREE.Object3D): (r: Robot) => void {
  const doll: THREE.SkinnedMesh[] = [];
  root.traverse((o) => o instanceof THREE.SkinnedMesh && doll.push(o));
  const { skeleton } = doll[0]!;
  const boneNo = (name: string) => skeleton.bones.findIndex((b) => b.name === name);

  const shell = new THREE.MeshPhysicalMaterial({
    roughness: 0.3,
    clearcoat: 0.8,
    clearcoatRoughness: 0.15,
  });
  const joints = new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.35 });
  const metal = new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.8 });
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x07090b,
    roughness: 0.06,
    clearcoat: 1,
  });
  const light = new THREE.MeshBasicMaterial();

  // the mannequin keeps its limbs; head, neck, chest and belly go
  const gone = /^(Head|neck_01|spine_0[123]|clavicle_[lr])$/;
  for (const m of doll) {
    const g = m.geometry;
    const [si, sw] = [g.getAttribute("skinIndex"), g.getAttribute("skinWeight")];
    const lost = (i: number) => {
      let best = 0;
      for (let k = 1; k < 4; k++) if (sw.getComponent(i, k) > sw.getComponent(i, best)) best = k;
      return gone.test(skeleton.bones[si.getComponent(i, best)]!.name);
    };
    const index = [...g.index!.array];
    const kept: number[] = [];
    for (let t = 0; t < index.length; t += 3) {
      const tri = index.slice(t, t + 3);
      if (!tri.some(lost)) kept.push(...tri);
    }
    g.setIndex(kept);
    m.material = (m.material as THREE.Material).name === "M_Joints" ? joints : shell;
  }

  /** A group that moves with a bone; what is in it is placed as in the rest pose (a T, facing +z). */
  const ride = (name: string) => {
    const g = new THREE.Group();
    g.matrixAutoUpdate = false;
    g.matrix.copy(skeleton.boneInverses[boneNo(name)]!);
    skeleton.bones[boneNo(name)]!.add(g);
    return g;
  };
  const add = (
    to: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x = 0,
    y = 0,
    z = 0,
  ) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    to.add(m);
    return m;
  };
  const ring = (r: number, tube: number) => new THREE.TorusGeometry(r, tube, 12, 56);
  const disc = (r: number, deep: number, r2 = r) =>
    new THREE.CylinderGeometry(r2, r, deep, 48).rotateX(Math.PI / 2);

  // --- chest: an egg, split by a dark seam, with a round lamp ---------------------------------------
  const chest = ride("spine_03");
  const egg = new THREE.LatheGeometry(
    v2([
      [0, -0.2],
      [0.05, -0.197],
      [0.095, -0.175],
      [0.13, -0.125],
      [0.15, -0.05],
      [0.156, 0.02],
      [0.146, 0.08],
      [0.118, 0.128],
      [0.075, 0.156],
      [0.045, 0.163],
      [0, 0.165],
    ]),
    64,
  );
  const body = add(chest, egg, shell, 0, 1.34, -0.012);
  body.scale.set(1.04, 1.02, 0.86);
  const seam = add(chest, ring(0.157, 0.0055).rotateX(Math.PI / 2), joints, 0, 1.36, -0.012);
  seam.scale.set(1.045, 1, 0.865);
  add(chest, disc(0.05, 0.03), joints, 0, 1.385, 0.112);
  add(chest, ring(0.047, 0.006), metal, 0, 1.385, 0.128);
  add(chest, disc(0.036, 0.008), light, 0, 1.385, 0.127);
  // a pack on its back
  add(chest, new RoundedBoxGeometry(0.17, 0.2, 0.08, 4, 0.03), joints, 0, 1.36, -0.155);
  for (const x of [-0.045, 0.045])
    add(chest, new THREE.CapsuleGeometry(0.018, 0.11, 6, 16), metal, x, 1.36, -0.195);
  for (const s of [-1, 1]) {
    const socket = new THREE.CylinderGeometry(0.052, 0.045, 0.05, 32).rotateZ(Math.PI / 2);
    add(chest, socket, joints, s * 0.158, 1.432, -0.05);
    // the cap of the shoulder turns with the arm
    const arm = ride(`upperarm_${s > 0 ? "l" : "r"}`);
    add(arm, new THREE.SphereGeometry(0.06, 40, 28), shell, s * 0.196, 1.428, -0.058);
    add(arm, ring(0.061, 0.005).rotateY(Math.PI / 2), joints, s * 0.196, 1.428, -0.058);
  }

  // --- waist: a flexible stack of rings between chest and hips -----------------------------------------
  for (const [bone, y0, n] of [
    ["spine_01", 1.03, 4],
    ["spine_02", 1.118, 3],
  ] as const) {
    const part = ride(bone);
    for (let i = 0; i < n; i++)
      add(
        part,
        ring(0.066 - i * 0.002, 0.014).rotateX(Math.PI / 2),
        joints,
        0,
        y0 + i * 0.022,
        -0.014,
      );
    add(part, new THREE.CylinderGeometry(0.055, 0.055, 0.11, 24), metal, 0, y0 + 0.03, -0.014);
  }

  // a belt over the cut edge of the hips
  const hips = add(
    ride("pelvis"),
    ring(0.128, 0.026).rotateX(Math.PI / 2),
    joints,
    0,
    1.012,
    -0.012,
  );
  hips.scale.set(1.12, 1.15, 0.86);

  // --- head: a rounded shell with a dark face and one eye --------------------------------------------------
  const neck = ride("neck_01");
  add(neck, new THREE.CylinderGeometry(0.03, 0.036, 0.14, 24), metal, 0, 1.53, -0.008);
  for (let i = 0; i < 4; i++)
    add(neck, ring(0.036, 0.008).rotateX(Math.PI / 2), joints, 0, 1.505 + i * 0.02, -0.008);
  const head = ride("Head");
  const skull = add(head, new THREE.SphereGeometry(0.118, 56, 40), shell, 0, 1.69, 0);
  skull.scale.set(0.96, 0.92, 1.06);
  // the face: a dark plate let into the shell, and the eye standing out of it
  const plate = add(head, new THREE.SphereGeometry(0.1, 48, 32), glass, 0, 1.69, 0.048);
  plate.scale.set(0.98, 0.86, 0.82);
  add(head, disc(0.056, 0.03, 0.05), joints, 0, 1.692, 0.125);
  add(head, ring(0.049, 0.0075), metal, 0, 1.692, 0.14);
  const eye = add(head, new THREE.SphereGeometry(0.04, 32, 24), light, 0, 1.692, 0.126);
  eye.scale.z = 0.55;
  add(head, new THREE.SphereGeometry(0.013, 20, 14), glass, 0, 1.692, 0.145).scale.z = 0.5;
  for (const s of [-1, 1]) {
    const ear = new THREE.CylinderGeometry(0.034, 0.038, 0.026, 32).rotateZ(Math.PI / 2);
    add(head, ear, joints, s * 0.112, 1.69, -0.008);
    add(head, new THREE.CylinderGeometry(0.0022, 0.0034, 0.13, 8), metal, s * 0.12, 1.765, -0.02);
    add(head, new THREE.SphereGeometry(0.0065, 12, 10), light, s * 0.12, 1.832, -0.02);
  }

  // --- heels: bowed springs, so a long fall costs nothing ----------------------------------------------------
  for (const s of ["l", "r"] as const) {
    const x = s === "l" ? 0.089 : -0.089;
    const bow = new THREE.CatmullRomCurve3([
      new THREE.Vector3(x, 0.32, -0.05),
      new THREE.Vector3(x, 0.24, -0.115),
      new THREE.Vector3(x, 0.12, -0.14),
      new THREE.Vector3(x, 0.02, -0.105),
    ]);
    const leg = ride(`calf_${s}`);
    add(leg, new THREE.TubeGeometry(bow, 28, 0.009, 10), metal);
    add(leg, new RoundedBoxGeometry(0.05, 0.05, 0.03, 3, 0.01), joints, x, 0.32, -0.052);
    add(leg, new RoundedBoxGeometry(0.05, 0.016, 0.05, 3, 0.006), joints, x, 0.014, -0.1);
  }

  // --- the courier's cap -------------------------------------------------------------------------------------------
  const cap = new THREE.Group();
  head.add(cap);
  const cloth = new THREE.MeshStandardMaterial({ color: 0x2f5f5a, roughness: 0.85 });
  const crown = v2([
    [0.1, 0],
    [0.103, 0.034],
    [0.126, 0.058],
    [0.118, 0.073],
    [0.05, 0.081],
    [0, 0.082],
  ]);
  add(cap, new THREE.LatheGeometry(crown, 48), cloth, 0, 1.752, -0.004).scale.z = 1.08;
  const band = new THREE.CylinderGeometry(0.1045, 0.103, 0.018, 48, 1, true);
  add(cap, band, metal, 0, 1.766, -0.004).scale.z = 1.08;
  const peak = new THREE.CylinderGeometry(0.1, 0.106, 0.006, 40, 1, false, -1.1, 2.2);
  const brim = add(cap, peak, glass, 0, 1.754, 0.036);
  brim.rotation.x = 0.2;
  brim.scale.z = 1.1;
  add(cap, new THREE.SphereGeometry(0.013, 20, 14), metal, 0, 1.79, 0.127).scale.z = 0.4;

  return (r) => {
    shell.color.set(r.shell);
    joints.color.set(r.joints);
    metal.color.set(r.metal);
    light.color.set(r.eye).multiplyScalar(2);
    cap.visible = r.cap;
  };
}
