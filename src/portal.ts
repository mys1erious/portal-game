import { Matrix3, Matrix4, Vector3 } from "three";

export const PORTAL_W = 1.2;
export const PORTAL_H = 2;
const MARGIN = 0.08; // keep the rim off the panel edge

/** A portal's place on a surface: right/up span it, normal points out of the wall. */
export type Frame = {
  center: Vector3;
  right: Vector3;
  up: Vector3;
  normal: Vector3;
  matrix: Matrix4;
  inverse: Matrix4;
};

export function makeFrame(center: Vector3, right: Vector3, up: Vector3, normal: Vector3): Frame {
  const matrix = new Matrix4().makeBasis(right, up, normal).setPosition(center);
  return { center, right, up, normal, matrix, inverse: matrix.clone().invert() };
}

const FLIP = new Matrix4().makeRotationY(Math.PI);

/** Maps world space at the mouth of `from` to the matching place at the mouth of `to`. */
export function pairMatrix(from: Frame, to: Frame, out = new Matrix4()): Matrix4 {
  return out.multiplyMatrices(to.matrix, FLIP).multiply(from.inverse);
}

/** Moves a point and its velocity through the portal pair given by `pairMatrix`. */
export function teleport(m: Matrix4, pos: Vector3, vel: Vector3): void {
  pos.applyMatrix4(m);
  vel.applyMatrix3(new Matrix3().setFromMatrix4(m));
}

export function inAperture(local: Vector3): boolean {
  return (local.x / (PORTAL_W / 2)) ** 2 + (local.y / (PORTAL_H / 2)) ** 2 < 1;
}

/** A body this close to the mouth must not collide with the wall the portal is on. */
export function engaged(local: Vector3): boolean {
  return inAperture(local) && local.z > -0.5 && local.z < 0.9;
}

/** Did a body moving from `prev` to `now` (both portal-local) go in through the opening? */
export function crossed(prev: Vector3, now: Vector3): boolean {
  if (!(prev.z > 0 && now.z <= 0)) return false;
  const t = prev.z / (prev.z - now.z);
  return inAperture(new Vector3().lerpVectors(prev, now, t));
}

function snapAxis(v: Vector3): Vector3 {
  const a = [Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)];
  const i = a.indexOf(Math.max(...a));
  const out = new Vector3();
  out.setComponent(i, Math.sign(v.getComponent(i)) || 1);
  return out;
}

const RIM = 1; // how far the solid frame reaches past the opening

/**
 * Four boxes (portal-local center and half size) framing the opening, `depth` deep into the
 * wall. They stay solid while the wall itself is skipped, so only the hole lets bodies through.
 */
export function rimBoxes(depth: number): { center: Vector3; half: Vector3 }[] {
  const w = PORTAL_W / 2;
  const h = PORTAL_H / 2;
  const z = -depth / 2;
  return [
    { center: new Vector3(0, h + RIM / 2, z), half: new Vector3(w + RIM, RIM / 2, depth / 2) },
    { center: new Vector3(0, -h - RIM / 2, z), half: new Vector3(w + RIM, RIM / 2, depth / 2) },
    { center: new Vector3(-w - RIM / 2, 0, z), half: new Vector3(RIM / 2, h, depth / 2) },
    { center: new Vector3(w + RIM / 2, 0, z), half: new Vector3(RIM / 2, h, depth / 2) },
  ];
}

/** Half-extent of an axis-aligned box along a unit axis. */
export const extent = (half: Vector3, axis: Vector3) =>
  Math.abs(axis.x) * half.x + Math.abs(axis.y) * half.y + Math.abs(axis.z) * half.z;

/**
 * Fits a portal on the hit face of an axis-aligned box, or returns null if it does not fit
 * or would overlap `other`. Floor and ceiling portals point their top away from the viewer.
 */
export function placePortal(
  hit: Vector3,
  hitNormal: Vector3,
  boxCenter: Vector3,
  boxHalf: Vector3,
  view: Vector3,
  other: Frame | null,
): Frame | null {
  const n = snapAxis(hitNormal);
  const flat = new Vector3(view.x, 0, view.z);
  const up =
    Math.abs(n.y) > 0.5
      ? flat.lengthSq() > 1e-8
        ? snapAxis(flat)
        : new Vector3(0, 0, -1)
      : new Vector3(0, 1, 0);
  const right = new Vector3().crossVectors(up, n);

  const limU = extent(boxHalf, right) - PORTAL_W / 2 - MARGIN;
  const limV = extent(boxHalf, up) - PORTAL_H / 2 - MARGIN;
  if (limU < 0 || limV < 0) return null;

  const face = boxCenter.clone().addScaledVector(n, extent(boxHalf, n));
  const d = hit.clone().sub(face);
  const u = Math.min(limU, Math.max(-limU, d.dot(right)));
  const v = Math.min(limV, Math.max(-limV, d.dot(up)));
  const center = face.addScaledVector(right, u).addScaledVector(up, v);

  if (other && overlaps(center, right, up, n, other)) return null;
  return makeFrame(center, right, up, n);
}

function overlaps(center: Vector3, right: Vector3, up: Vector3, n: Vector3, o: Frame): boolean {
  const d = o.center.clone().sub(center);
  if (o.normal.dot(n) < 0.99 || Math.abs(d.dot(n)) > 1e-3) return false;
  const reach = (axis: Vector3) =>
    (Math.abs(o.right.dot(axis)) * PORTAL_W) / 2 + (Math.abs(o.up.dot(axis)) * PORTAL_H) / 2;
  return (
    Math.abs(d.dot(right)) < PORTAL_W / 2 + reach(right) &&
    Math.abs(d.dot(up)) < PORTAL_H / 2 + reach(up)
  );
}
