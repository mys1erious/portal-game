import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";

// Source engine movement in Hammer units (Valve: 16 units = 1 ft), converted to metres.
// Values from Source SDK 2013 (gamerules.cpp hulls, movevars_shared.cpp cvars, gamemovement.h
// jump height). Walk speed 150: Portal's hl2_walkspeed (gamerconfig.eu cvar dump); HL2's player
// code forces walking without the HEV suit, and Portal has none (wiki.sourceruns.org). Air
// acceleration 15 with a 60-unit wish cap: what speedrunners' TAS tools use for Portal
// (wiki.sourceruns.org, Source Pause Tool).
export const U = 0.01905;
const SPEED = 150 * U;
const ACCEL = 10; // sv_accelerate
const FRICTION = 4; // sv_friction
const STOP_SPEED = 100 * U; // sv_stopspeed
const AIR_ACCEL = 15; // Portal's effective sv_airaccelerate
const AIR_CAP = 60 * U; // Portal's air wish-speed cap
export const GRAVITY = 600 * U; // sv_gravity
const JUMP = Math.sqrt(2 * GRAVITY * 21 * U); // GAMEMOVEMENT_JUMP_HEIGHT 21
const MAX_VEL = 3500 * U; // sv_maxvelocity, per axis
const STEP_H = 18 * U; // sv_stepsize
export const RADIUS = 16 * U; // the 32 x 32 hull, as a capsule
const HALF_HEIGHT = 36 * U - RADIUS; // 72 units tall
const CROUCH_HALF = 18 * U - RADIUS; // 36 units tall
const CROUCH_SPEED = 1 / 3; // Source's duck speed multiplier
export const EYE = (64 - 36) * U; // eye 64 units up, above the capsule centre
const CROUCH_EYE = (28 - 18) * U;
const GRACE = 0.1; // s

export type Input = { forward: number; right: number; jump: boolean; crouch?: boolean };

/** Capsule moved by Rapier's character controller; we own gravity, jump and momentum. */
export class Player {
  readonly collider: RAPIER.Collider;
  readonly vel = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  grounded = false;
  private jumpHeld = false; // Source: no pogo, release to jump again
  // Two kindnesses no one notices: a jump pressed just before landing still counts, and so does
  // one pressed just after walking off an edge.
  private wantJump = 0;
  private sinceGround = 1;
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
    this.kcc.enableAutostep(STEP_H, 0.2, false);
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

  /** In the air for good (a jump, a door, a respawn): no late jump from here. */
  leaveGround(): void {
    this.grounded = false;
    this.sinceGround = GRACE;
    this.wantJump = 0;
  }

  /** Source Accelerate(): add speed along `dir` up to `cap`, at most `most` this step. */
  private accelerate(dir: THREE.Vector3, wishspeed: number, cap: number, most: number): void {
    if (wishspeed === 0) return;
    const add = cap - (this.vel.x * dir.x + this.vel.z * dir.z);
    const a = Math.min(most, add);
    if (a <= 0) return;
    this.vel.x += dir.x * a;
    this.vel.z += dir.z * a;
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

    const wishspeed = wish.length() * SPEED;
    const dir = wishspeed > 0 ? wish.clone().normalize() : wish;
    this.wantJump = input.jump && !this.jumpHeld ? GRACE : this.wantJump - h;
    this.jumpHeld = input.jump;
    this.sinceGround = this.grounded ? 0 : this.sinceGround + h;
    if (this.wantJump > 0 && this.sinceGround < GRACE) {
      this.vel.y = JUMP; // Source allows a jump while crouched too
      this.leaveGround();
    }
    if (this.grounded) {
      // Source Friction(): speed drops by max(speed, stopspeed) * friction * dt
      const speed = Math.hypot(this.vel.x, this.vel.z);
      if (speed > 0) {
        const k = Math.max(0, speed - Math.max(speed, STOP_SPEED) * FRICTION * h) / speed;
        this.vel.x *= k;
        this.vel.z *= k;
      }
      this.accelerate(dir, wishspeed, wishspeed, ACCEL * wishspeed * h);
    } else {
      // Source AirAccelerate: only the speed along the wish direction is capped (1.14 m/s), so
      // holding forward adds little, but sideways and backward input steers and brakes hard.
      this.accelerate(dir, wishspeed, Math.min(wishspeed, AIR_CAP), AIR_ACCEL * wishspeed * h);
    }
    this.vel.y -= GRAVITY * h;
    this.vel.clampScalar(-MAX_VEL, MAX_VEL);

    const want = this.vel.clone().multiplyScalar(h);
    this.kcc.computeColliderMovement(this.collider, want, undefined, undefined, solid);
    const m = { ...this.kcc.computedMovement() };
    // shortcut: Rapier drops a step's horizontal move on flat ground when the floor normal
    // rounds short of unit length (dimforge/rapier#1019, fix in PR #1058, unreleased). When the
    // floor was all we touched and the move came back short, redo it without the downward part.
    // Remove once rapier3d-compat ships that fix.
    const flat = Math.hypot(want.x, want.z);
    if (this.grounded && flat > 1e-6 && Math.hypot(m.x, m.z) < 0.9 * flat && this.onlyFloor()) {
      const across = new THREE.Vector3(want.x, 0, want.z);
      this.kcc.computeColliderMovement(this.collider, across, undefined, undefined, solid);
      const again = this.kcc.computedMovement();
      m.x = again.x;
      m.z = again.z;
      this.kcc.computeColliderMovement(this.collider, want, undefined, undefined, solid); // for collisions/grounded below
    }
    this.position = this.position.add(new THREE.Vector3(m.x, m.y, m.z));
    this.grounded = this.kcc.computedGrounded();
    // Source ClipVelocity: drop the part of the velocity going into whatever we touched (walls
    // stop you, ceilings end the jump), keep the rest. Deriving velocity from the computed move
    // instead loses momentum on frames where the controller resolves a tiny overlap.
    for (let i = 0; i < this.kcc.numComputedCollisions(); i++) {
      const n = this.kcc.computedCollision(i)?.normal1; // out of us, toward the obstacle
      if (!n) continue;
      const d = this.vel.x * n.x + this.vel.y * n.y + this.vel.z * n.z;
      if (d > 0) this.vel.sub(new THREE.Vector3(n.x, n.y, n.z).multiplyScalar(d));
    }
    if (this.grounded && this.vel.y < 0) this.vel.y = 0;
  }

  /** Every contact of the last computed move was a floor under us (its normal1 points up). */
  private onlyFloor(): boolean {
    const n = this.kcc.numComputedCollisions();
    for (let i = 0; i < n; i++)
      if ((this.kcc.computedCollision(i)?.normal1.y ?? 0) < 0.99) return false;
    return n > 0;
  }
}
