import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Player } from "./player";

// The player's body: Quaternius' CC0 mannequin (public/models, see LICENSE-quaternius.txt) on
// layer 1, which only portal cameras see, so you meet yourself through portals but not when
// you look down. Animations come from the same author's library, same rig.

export const BODY_LAYER = 1;
const HEIGHT = 72 * 0.01905; // the player's hull, 72 units

export type Body = { update(dt: number, player: Player): void };

export async function loadBody(scene: THREE.Scene, gun: THREE.Object3D): Promise<Body> {
  const loader = new GLTFLoader();
  const base = import.meta.env.BASE_URL;
  const [model, anims] = await Promise.all([
    loader.loadAsync(`${base}models/body.glb`),
    loader.loadAsync(`${base}models/anims.glb`),
  ]);
  const root = model.scene;
  const size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
  root.scale.setScalar(HEIGHT / size.y);
  root.traverse((o) => {
    o.layers.set(BODY_LAYER);
    o.frustumCulled = false; // skinned bounds don't follow the animation
    // lab colours: pale grey suit, dark joints
    if (o instanceof THREE.Mesh)
      for (const m of [o.material].flat() as THREE.MeshStandardMaterial[])
        m.color.set(m.name === "M_Joints" ? 0x2b2f35 : 0xd9dde2);
  });
  scene.add(root);

  // the gun in the right hand
  const hand = root.getObjectByName("hand_r")!;
  root.updateMatrixWorld(true);
  const held = gun.clone();
  held.traverse((o) => o.layers.set(BODY_LAYER));
  const k = 1 / hand.getWorldScale(new THREE.Vector3()).x;
  held.scale.setScalar(0.8 * k);
  // grip (gun-local 0, -0.11, 0.14) into the palm, ~7 cm past the wrist
  held.position.set(0, 0.07 + 0.8 * 0.14, 0.8 * 0.11).multiplyScalar(k);
  held.rotation.set(Math.PI / 2, 0, 0); // barrel along the bone (toward the fingers)
  hand.add(held);

  const mixer = new THREE.AnimationMixer(root);
  const action = (name: string) => {
    const clip = anims.animations.find((a) => a.name === name);
    if (!clip) throw new Error(`no clip ${name}`);
    return mixer.clipAction(clip);
  };
  const idle = action("Pistol_Idle_Loop");
  const run = action("Jog_Fwd_Loop");
  const air = action("Jump_Loop");
  const crouch = action("Crouch_Idle_Loop");
  const sneak = action("Crouch_Fwd_Loop");
  let current = idle;
  current.play();

  return {
    update(dt, player) {
      const speed = Math.hypot(player.vel.x, player.vel.z);
      const next = !player.grounded
        ? air
        : player.crouching
          ? speed > 0.3
            ? sneak
            : crouch
          : speed > 0.5
            ? run
            : idle;
      if (next !== current) {
        next.reset().play();
        current.crossFadeTo(next, 0.2, false);
        current = next;
      }
      run.timeScale = Math.max(0.5, speed / 4); // shortcut: jog clip speed guessed, not measured
      mixer.update(dt);
      root.position.copy(player.position).setY(player.position.y - player.feet);
      root.rotation.y = player.yaw + Math.PI; // glTF faces +z, yaw 0 looks down -z
    },
  };
}
