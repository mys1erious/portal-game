import { Matrix3, Matrix4, Vector3 } from "three";

// Portal's prop_portal default: HalfWidth 32, HalfHeight 54 units (Valve wiki, Prop_portal),
// at 16 units = 1 ft.
export const PORTAL_W = 64 * 0.01905;
export const PORTAL_H = 108 * 0.01905;
export const MARGIN = 0.08; // keep the rim off the panel edge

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

/**
 * Moves `pos` (world) so a body of half-height `halfY` and radius `r` fits inside the opening
 * of `to`. A body coming out low or to one side would otherwise overlap the solid rim and
 * stop dead. shortcut: our own rule; how Portal fits bodies to portals is not documented.
 */
export function fitInOpening(to: Frame, pos: Vector3, halfY: number, r: number): void {
  const local = pos.clone().applyMatrix4(to.inverse);
  const reach = (axis: Vector3) => Math.abs(axis.y) * halfY + (1 - Math.abs(axis.y)) * r;
  const room = (size: number, axis: Vector3) => Math.max(0, size / 2 - reach(axis) - 0.02);
  const u = room(PORTAL_W, to.right);
  const v = room(PORTAL_H, to.up);
  local.x = Math.min(u, Math.max(-u, local.x));
  local.y = Math.min(v, Math.max(-v, local.y));
  pos.copy(local.applyMatrix4(to.matrix));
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
  const clampU = (u: number) => Math.min(limU, Math.max(-limU, u));
  const clampV = (v: number) => Math.min(limV, Math.max(-limV, v));
  const u = clampU(d.dot(right));
  const v = clampV(d.dot(up));
  const at = (u: number, v: number) =>
    face.clone().addScaledVector(right, u).addScaledVector(up, v);

  if (!other || !overlaps(at(u, v), right, up, n, other)) return makeFrame(at(u, v), right, up, n);
  // Like Portal: bump to the nearest side of the other portal that still fits on the panel.
  const o = other.center.clone().sub(face);
  const ou = o.dot(right);
  const ov = o.dot(up);
  const gapU = PORTAL_W / 2 + reach(other, right) + 1e-3;
  const gapV = PORTAL_H / 2 + reach(other, up) + 1e-3;
  const best = [
    [clampU(ou - gapU), v],
    [clampU(ou + gapU), v],
    [u, clampV(ov - gapV)],
    [u, clampV(ov + gapV)],
  ]
    .filter(([a, b]) => !overlaps(at(a!, b!), right, up, n, other))
    .sort((p, q) => Math.hypot(p[0]! - u, p[1]! - v) - Math.hypot(q[0]! - u, q[1]! - v))[0];
  return best ? makeFrame(at(best[0]!, best[1]!), right, up, n) : null;
}

/** How far portal `o` reaches along a unit axis in its plane. */
const reach = (o: Frame, axis: Vector3) =>
  (Math.abs(o.right.dot(axis)) * PORTAL_W) / 2 + (Math.abs(o.up.dot(axis)) * PORTAL_H) / 2;

function overlaps(center: Vector3, right: Vector3, up: Vector3, n: Vector3, o: Frame): boolean {
  const d = o.center.clone().sub(center);
  if (o.normal.dot(n) < 0.99 || Math.abs(d.dot(n)) > 1e-3) return false;
  return (
    Math.abs(d.dot(right)) < PORTAL_W / 2 + reach(o, right) &&
    Math.abs(d.dot(up)) < PORTAL_H / 2 + reach(o, up)
  );
}
