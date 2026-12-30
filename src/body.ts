import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Player } from "./player";
import { build, type Robot } from "./robot";

// The player's body: Quaternius' CC0 mannequin (public/models, see LICENSE-quaternius.txt) on
// layer 1, which only portal and mirror cameras see, so you meet yourself through portals but not
// when you look down. robot.ts turns it into a robot. Animations come from the same author, same rig.

export const BODY_LAYER = 1;
const HEIGHT = 72 * 0.01905; // the player's hull, 72 units

export type Body = {
  /** Into a new level, painted for its style; `gun` is what it holds once armed. */
  enter(scene: THREE.Scene, gun: THREE.Object3D, look: Robot): void;
  /** `steps`: how many the player has walked; a foot lands at every whole number. */
  update(dt: number, player: Player, armed: boolean, steps: number): void;
  /** Where the balls of the left and the right foot are. */
  feet(): THREE.Vector3[];
};

// Feet stay where they land because the distance walked, not a clock, moves the legs. The author's
// jog alone is made for 4.5 m/s and floats at our 2.86; a third of it over the walk takes steps of
// 1.04 m, 2.75 a second. Measured from the clips: how far a planted foot travels back in a cycle.
const JOG = 0.33;
/** Metres a step covers. */
export const PACE = { walk: 1.04, sneak: 0.54 };

/** The legs' side of moving: how far the hips turn from where you look, and if you step backward. */
export function gait(player: Player): { speed: number; hips: number; back: boolean } {
  const { x, z } = player.vel;
  const speed = Math.hypot(x, z);
  const off = speed > 0.1 ? Math.atan2(-x, -z) - player.yaw : 0;
  const back = Math.cos(off) < -0.2; // straight sideways still counts as forward
  const hips = off + (back ? Math.PI : 0);
  return { speed, back, hips: Math.atan2(Math.sin(hips), Math.cos(hips)) };
}

export async function loadBody(): Promise<Body> {
  const loader = new GLTFLoader();
  const base = import.meta.env.BASE_URL;
  const [model, anims] = await Promise.all([
    loader.loadAsync(`${base}models/body.glb`),
    loader.loadAsync(`${base}models/anims.glb`),
  ]);
  const root = model.scene;
  const size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
  root.scale.setScalar(HEIGHT / size.y);
  const paint = build(root);
  root.traverse((o) => {
    o.layers.set(BODY_LAYER);
    o.frustumCulled = false; // skinned bounds don't follow the animation
  });

  // the gun in the right hand
  const hand = root.getObjectByName("hand_r")!;
  root.updateMatrixWorld(true);
  const k = 1 / hand.getWorldScale(new THREE.Vector3()).x;
  let held: THREE.Object3D | null = null;
  function hold(gun: THREE.Object3D): void {
    held?.removeFromParent();
    held = gun.clone();
    held.traverse((o) => o.layers.set(BODY_LAYER));
    held.scale.setScalar(0.8 * k);
    // grip (gun-local 0, -0.11, 0.14) into the palm, ~7 cm past the wrist
    held.position.set(0, 0.07 + 0.8 * 0.14, 0.8 * 0.11).multiplyScalar(k);
    held.rotation.set(Math.PI / 2, 0, 0); // barrel along the bone (toward the fingers)
    hand.add(held);
  }

  const mixer = new THREE.AnimationMixer(root);
  /** `lands`: for a walk, the part of its clip at which the left foot touches down. */
  const action = (name: string, lands?: number) => {
    const clip = anims.animations.find((a) => a.name === name);
    if (!clip) throw new Error(`no clip ${name}`);
    const a = mixer.clipAction(clip).play();
    if (lands !== undefined) a.timeScale = 0;
    return { a, lands, weight: 0, goal: 0 };
  };
  const idle = action("Idle_Loop");
  const aim = action("Pistol_Idle_Loop");
  const air = action("Jump_Loop");
  const crouch = action("Crouch_Idle_Loop");
  const walk = action("Walk_Loop", 0.156);
  const jog = action("Jog_Fwd_Loop", 0.925);
  const sneak = action("Crouch_Fwd_Loop", 0.269);
  const all = [idle, aim, air, crouch, walk, jog, sneak];
  idle.weight = 1;

  const waist = root.getObjectByName("spine_01")!;
  const feet = ["ball_l", "ball_r"].map((n) => root.getObjectByName(n)!);
  // the soles: the joints that touch down, and how high each is when the foot is flat (metres)
  const soles = [...feet.map((o) => [o, 0.011] as const), ...["foot_l", "foot_r"].map((n) => [root.getObjectByName(n)!, 0.078] as const)]; // prettier-ignore
  const at = new THREE.Vector3();
  const [UP, parent, turn] = [new THREE.Vector3(0, 1, 0), new THREE.Quaternion(), new THREE.Quaternion()]; // prettier-ignore
  let hips = 0;

  return {
    enter(scene, gun, look) {
      paint(look);
      hold(gun);
      scene.add(root);
    },
    update(dt, player, armed, steps) {
      held!.visible = armed;
      const { speed, hips: want } = gait(player);
      const moving = speed > 0.5;
      for (const x of all) x.goal = 0;
      if (!player.grounded) air.goal = 1;
      else if (player.crouching) (moving ? sneak : crouch).goal = 1;
      else if (moving) [walk.goal, jog.goal] = [1 - JOG, JOG];
      else (armed ? aim : idle).goal = 1;

      let sum = 0;
      for (const x of all) {
        x.weight += THREE.MathUtils.clamp(x.goal - x.weight, -dt / 0.2, dt / 0.2);
        sum += x.weight;
      }
      for (const x of all) {
        x.a.setEffectiveWeight(x.weight / sum);
        if (x.lands !== undefined)
          x.a.time =
            THREE.MathUtils.euclideanModulo(steps / 2 + x.lands, 1) * x.a.getClip().duration;
      }
      mixer.update(dt);

      // the hips face the way you go, the waist turns the chest back to where you look
      hips += ((player.grounded ? want : 0) - hips) * Math.min(1, dt * 14);
      root.position.copy(player.position).setY(player.position.y - player.feet);
      root.rotation.y = player.yaw + Math.PI + hips; // glTF faces +z, yaw 0 looks down -z
      waist.parent!.getWorldQuaternion(parent);
      turn.setFromAxisAngle(UP, -hips).multiply(parent);
      waist.quaternion.premultiply(turn).premultiply(parent.invert());

      // a mix of two clips can push a foot a little into the floor: stand on the lowest one
      if (!player.grounded) return;
      const floor = root.position.y;
      const gap = Math.min(...soles.map(([o, flat]) => o.getWorldPosition(at).y - floor - flat));
      root.position.y -= Math.min(0, gap);
    },
    feet: () => feet.map((f) => f.getWorldPosition(new THREE.Vector3())),
  };
}
