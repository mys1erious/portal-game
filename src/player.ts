import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";

const SPEED = 5;
const AIR_ACCEL = 12;
const GRAVITY = 20;
const JUMP = 7;
const HALF_HEIGHT = 0.5; // standing: 1.6 m tall
const CROUCH_HALF = 0.1; // crouched: 0.8 m, under pellets and through low gaps
const CROUCH_SPEED = 1 / 3; // Source's duck speed multiplier (Portal runs on Source)
export const RADIUS = 0.3;
export const EYE = 0.6; // above the capsule center, standing
const CROUCH_EYE = 0.2;

export type Input = { forward: number; right: number; jump: boolean; crouch?: boolean };

/** Capsule moved by Rapier's character controller; we own gravity, jump and momentum. */
export class Player {
  readonly collider: RAPIER.Collider;
  readonly vel = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  grounded = false;
  crouching = false;
  private readonly kcc: RAPIER.KinematicCharacterController;

  constructor(world: RAPIER.World, spawn: THREE.Vector3) {
    // Sensor: dynamic bodies (the cube) don't collide with us; the controller still treats them as solid.
    this.collider = world.createCollider(
      RAPIER.ColliderDesc.capsule(HALF_HEIGHT, RADIUS)
        .setTranslation(spawn.x, spawn.y, spawn.z)
        .setSensor(true),
    );
    this.kcc = world.createCharacterController(0.01);
    this.kcc.enableAutostep(0.3, 0.2, false);
    this.kcc.enableSnapToGround(0.3);
  }

  get position(): THREE.Vector3 {
    const t = this.collider.translation();
    return new THREE.Vector3(t.x, t.y, t.z);
  }

  set position(p: THREE.Vector3) {
    this.collider.setTranslation(p);
  }

  get eye(): THREE.Vector3 {
    return this.position.add(new THREE.Vector3(0, this.crouching ? CROUCH_EYE : EYE, 0));
  }

  /** Distance from the capsule center to the feet. */
  get feet(): number {
    return (this.crouching ? CROUCH_HALF : HALF_HEIGHT) + RADIUS;
  }

  /** Crouches or stands up; standing waits until there is headroom. */
  private setCrouch(want: boolean, world: RAPIER.World, solid: (c: RAPIER.Collider) => boolean) {
    if (want === this.crouching) return;
    // on the ground the feet stay put; in the air the legs tuck up (as in Source)
    const shift = (HALF_HEIGHT - CROUCH_HALF) * (want ? -1 : 1) * (this.grounded ? 1 : -1);
    const at = this.position.add(new THREE.Vector3(0, shift, 0));
    if (!want) {
      const stand = new RAPIER.Capsule(HALF_HEIGHT, RADIUS);
      const rot = { x: 0, y: 0, z: 0, w: 1 };
      const filter = (c: RAPIER.Collider) => c.handle !== this.collider.handle && solid(c);
      if (
        world.intersectionWithShape(
          at,
          rot,
          stand,
          undefined,
          undefined,
          this.collider,
          undefined,
          filter,
        )
      )
        return;
    }
    this.crouching = want;
    this.collider.setHalfHeight(want ? CROUCH_HALF : HALF_HEIGHT);
    this.position = at;
  }

  get forward(): THREE.Vector3 {
    const c = Math.cos(this.pitch);
    return new THREE.Vector3(
      -Math.sin(this.yaw) * c,
      Math.sin(this.pitch),
      -Math.cos(this.yaw) * c,
    );
  }

  look(f: THREE.Vector3): void {
    this.yaw = Math.atan2(-f.x, -f.z);
    this.pitch = Math.asin(THREE.MathUtils.clamp(f.y, -1, 1));
  }

  step(
    h: number,
    input: Input,
    solid: (c: RAPIER.Collider) => boolean,
    world?: RAPIER.World,
  ): void {
    if (world) this.setCrouch(!!input.crouch, world, solid);
    const wish = new THREE.Vector3(
      -Math.sin(this.yaw) * input.forward + Math.cos(this.yaw) * input.right,
      0,
      -Math.cos(this.yaw) * input.forward - Math.sin(this.yaw) * input.right,
    );
    if (wish.lengthSq() > 1) wish.normalize();
    if (this.crouching) wish.multiplyScalar(CROUCH_SPEED);

    if (this.grounded) {
      this.vel.x = wish.x * SPEED;
      this.vel.z = wish.z * SPEED;
      if (input.jump && !this.crouching) this.vel.y = JUMP;
    } else {
      // Air control steers but never brakes speed you got from a portal fling.
      const before = Math.hypot(this.vel.x, this.vel.z);
      this.vel.x += wish.x * AIR_ACCEL * h;
      this.vel.z += wish.z * AIR_ACCEL * h;
      const after = Math.hypot(this.vel.x, this.vel.z);
      const cap = Math.max(SPEED, before);
      if (after > cap) {
        this.vel.x *= cap / after;
        this.vel.z *= cap / after;
      }
    }
    this.vel.y -= GRAVITY * h;

    const want = this.vel.clone().multiplyScalar(h);
    this.kcc.computeColliderMovement(this.collider, want, undefined, undefined, solid);
    const m = this.kcc.computedMovement();
    this.position = this.position.add(new THREE.Vector3(m.x, m.y, m.z));
    this.grounded = this.kcc.computedGrounded();
    // Keep what the world allowed: walls stop you, ceilings end the jump.
    this.vel.set(m.x / h, m.y / h, m.z / h);
    if (this.grounded && this.vel.y < 0) this.vel.y = 0;
  }
}
