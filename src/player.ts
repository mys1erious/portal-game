import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";

const SPEED = 5;
const AIR_ACCEL = 12;
const GRAVITY = 20;
const JUMP = 7;
const HALF_HEIGHT = 0.5;
const RADIUS = 0.3;
export const EYE = 0.6; // above the capsule center

export type Input = { forward: number; right: number; jump: boolean };

/** Capsule moved by Rapier's character controller; we own gravity, jump and momentum. */
export class Player {
  readonly collider: RAPIER.Collider;
  readonly vel = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  grounded = false;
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
    return this.position.add(new THREE.Vector3(0, EYE, 0));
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

  step(h: number, input: Input, solid: (c: RAPIER.Collider) => boolean): void {
    const wish = new THREE.Vector3(
      -Math.sin(this.yaw) * input.forward + Math.cos(this.yaw) * input.right,
      0,
      -Math.cos(this.yaw) * input.forward - Math.sin(this.yaw) * input.right,
    );
    if (wish.lengthSq() > 1) wish.normalize();

    if (this.grounded) {
      this.vel.x = wish.x * SPEED;
      this.vel.z = wish.z * SPEED;
      if (input.jump) this.vel.y = JUMP;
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
