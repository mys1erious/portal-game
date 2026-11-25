import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";
import { LEVEL, boxMesh, buildLevel } from "./level";
import { EYE, Player, type Input } from "./player";
import {
  PORTAL_H,
  PORTAL_W,
  crossed,
  engaged,
  pairMatrix,
  placePortal,
  extent,
  rimBoxes,
  teleport,
  type Frame,
} from "./portal";

await RAPIER.init();

const STEP = 1 / 120;
const bot = new URLSearchParams(location.search).has("bot"); // tests drive the sim themselves

// --- renderer, scene ----------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x14161a);
scene.add(new THREE.HemisphereLight(0xffffff, 0x9a9da3, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.4);
sun.position.set(4, 10, 3);
scene.add(sun);

// shortcut: near 0.01 keeps the near plane from cutting the portal as you step in; upgrade to a
// thick portal slab (Lague's "protect screen from clipping") if flicker shows at higher speeds.
const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.01, 200);
const portalCam = camera.clone();
portalCam.matrixAutoUpdate = false;
portalCam.matrixWorldAutoUpdate = false;

const world = new RAPIER.World({ x: 0, y: -20, z: 0 }); // the player applies its own, same value
const hosts = buildLevel(scene, world);
const player = new Player(world, LEVEL.spawn);

// --- portals -----------------------------------------------------------------
const portalGeo = new THREE.PlaneGeometry(PORTAL_W, PORTAL_H);
const size = renderer.getDrawingBufferSize(new THREE.Vector2());

type Portal = {
  frame: Frame | null;
  host: number;
  rim: RAPIER.Collider[];
  mesh: THREE.Mesh;
  rt: THREE.WebGLRenderTarget;
  age: number; // seconds since it opened, drives the opening animation
};
const rimHandles = new Set<number>();
const COLORS = [0x2f8cff, 0xff8a1f];
const portals: Portal[] = COLORS.map((color) => {
  const rt = new THREE.WebGLRenderTarget(size.x, size.y);
  const mesh = new THREE.Mesh(
    portalGeo,
    new THREE.ShaderMaterial({
      uniforms: {
        map: { value: rt.texture },
        res: { value: size },
        color: { value: new THREE.Color(color) },
        open: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      // Screen-space lookup: the render target was drawn from a camera matching ours.
      fragmentShader: /* glsl */ `
        uniform sampler2D map; uniform vec2 res; uniform vec3 color; uniform float open;
        varying vec2 vUv;
        void main() {
          float r = length(vUv * 2.0 - 1.0);
          if (r > 1.0) discard;
          // unpaired: solid colour oval (and a solid wall, see passThrough)
          vec3 through = open > 0.5 ? texture2D(map, gl_FragCoord.xy / res).rgb : color * 0.8;
          gl_FragColor = vec4(mix(through, color, smoothstep(0.84, 0.97, r)), 1.0);
          #include <colorspace_fragment>
        }`,
    }),
  );
  mesh.visible = false;
  scene.add(mesh);
  return { frame: null, host: -1, rim: [], mesh, rt, age: 0 };
});

// --- portal gun: the shot flies, the portal opens where it lands (Portal 1 behaviour) ----
// shortcut: 60 m/s is tuned by eye, no source gives Portal 1's number; shots don't pass
// through portals yet (Portal 1's do), add that if a level needs it.
const SHOT_SPEED = 60;
const FIRE_DELAY = 0.2; // Portal 2's portalgun_fire_delay
const OPEN_TIME = 0.2; // shortcut: opening animation length tuned by eye

type Aim = { point: THREE.Vector3; normal: THREE.Vector3; handle: number; view: THREE.Vector3 };
type Shot = {
  i: number;
  from: THREE.Vector3;
  to: THREE.Vector3;
  aim: Aim | null;
  t: number;
  mesh: THREE.Mesh;
};
const shots: Shot[] = [];
let cooldown = 0;
const shotGeo = new THREE.SphereGeometry(0.06, 12, 8);
const shotMats = COLORS.map((color) => new THREE.MeshBasicMaterial({ color }));

/** Where a portal shot fired now would land: the frame, or null on a surface that won't take it. */
function aimPortal(i: number, aim: Aim): Frame | null {
  const host = hosts.get(aim.handle);
  if (!host?.portal) return null;
  return placePortal(
    aim.point,
    aim.normal,
    host.center,
    host.half,
    aim.view,
    portals[1 - i]!.frame,
  );
}

/** Fires a shot; returns whether it will open a portal (re-checked when it lands). */
function firePortal(i: number): boolean {
  if (cooldown > 0) return false;
  cooldown = FIRE_DELAY;
  const ray = new RAPIER.Ray(player.eye, player.forward);
  const hit = world.castRayAndGetNormal(
    ray,
    100,
    true,
    undefined,
    undefined,
    player.collider,
    undefined,
    (c) => !rimHandles.has(c.handle),
  );
  const aim = hit && {
    point: new THREE.Vector3().copy(ray.pointAt(hit.timeOfImpact)),
    normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z),
    handle: hit.collider.handle,
    view: player.forward,
  };
  const look = new THREE.Euler(player.pitch, player.yaw, 0, "YXZ");
  const from = player.eye.add(new THREE.Vector3(0.2, -0.15, -0.3).applyEuler(look)); // the muzzle
  const mesh = new THREE.Mesh(shotGeo, shotMats[i]);
  mesh.position.copy(from);
  scene.add(mesh);
  const to = aim?.point ?? player.eye.addScaledVector(player.forward, 100);
  shots.push({ i, from, to, aim, t: 0, mesh });
  return !!aim && aimPortal(i, aim) !== null;
}

function stepShots(h: number): void {
  cooldown = Math.max(0, cooldown - h);
  for (const s of shots.slice()) {
    s.t += SHOT_SPEED * h;
    const dist = s.from.distanceTo(s.to);
    s.mesh.position.lerpVectors(s.from, s.to, Math.min(1, s.t / dist));
    if (s.t < dist) continue;
    shots.splice(shots.indexOf(s), 1);
    scene.remove(s.mesh);
    if (!s.aim) continue;
    const frame = aimPortal(s.i, s.aim);
    if (frame) openPortal(s.i, frame, s.aim.handle);
    else burst(s.aim.point, s.aim.normal, COLORS[s.i]!);
  }
}

// Fizzle: a puff of the shot's colour where it hit a surface that won't take a portal.
type Burst = { points: THREE.Points; vel: THREE.Vector3[]; age: number };
const bursts: Burst[] = [];
const BURST_TIME = 0.5;
const dot = (() => {
  // soft round spark; PointsMaterial draws squares without a map
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, "#fff");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
})();
function burst(at: THREE.Vector3, normal: THREE.Vector3, color: number): void {
  const n = 60;
  const pos = new Float32Array(n * 3);
  const vel: THREE.Vector3[] = [];
  for (let k = 0; k < n; k++) {
    at.toArray(pos, k * 3);
    const v = new THREE.Vector3().randomDirection();
    vel.push(v.addScaledVector(normal, 1.2).multiplyScalar(2 + Math.random() * 2));
  }
  const geo = new THREE.BufferGeometry().setAttribute(
    "position",
    new THREE.BufferAttribute(pos, 3),
  );
  const mat = new THREE.PointsMaterial({
    color,
    map: dot,
    size: 0.2,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geo, mat);
  scene.add(points);
  bursts.push({ points, vel, age: 0 });
}
function stepBursts(h: number): void {
  for (const b of bursts.slice()) {
    b.age += h;
    const attr = b.points.geometry.getAttribute("position") as THREE.BufferAttribute;
    b.vel.forEach((v, k) => {
      v.y -= 6 * h;
      attr.setXYZ(k, attr.getX(k) + v.x * h, attr.getY(k) + v.y * h, attr.getZ(k) + v.z * h);
    });
    attr.needsUpdate = true;
    (b.points.material as THREE.PointsMaterial).opacity = 1 - b.age / BURST_TIME;
    if (b.age < BURST_TIME) continue;
    bursts.splice(bursts.indexOf(b), 1);
    scene.remove(b.points);
    b.points.geometry.dispose();
    (b.points.material as THREE.Material).dispose();
  }
}

function openPortal(i: number, frame: Frame, handle: number): void {
  const host = hosts.get(handle)!;
  const p = portals[i]!;
  p.frame = frame;
  p.host = handle;
  p.age = 0;
  for (const c of p.rim) {
    rimHandles.delete(c.handle);
    world.removeCollider(c, false);
  }
  const q = new THREE.Quaternion().setFromRotationMatrix(frame.matrix);
  p.rim = rimBoxes(2 * extent(host.half, frame.normal)).map((b) => {
    const at = b.center.applyMatrix4(frame.matrix);
    const c = world.createCollider(
      RAPIER.ColliderDesc.cuboid(b.half.x, b.half.y, b.half.z)
        .setTranslation(at.x, at.y, at.z)
        .setRotation(q),
    );
    rimHandles.add(c.handle);
    return c;
  });
  p.mesh.matrixAutoUpdate = false;
  p.mesh.visible = true;
}

const pairs = () => {
  const [a, b] = portals;
  return a!.frame && b!.frame
    ? ([
        [a!, b!],
        [b!, a!],
      ] as const)
    : [];
};

/** Host walls a body near a portal mouth must pass through. */
function passThrough(pos: THREE.Vector3): Set<number> {
  const out = new Set<number>();
  for (const [p] of pairs())
    if (engaged(pos.clone().applyMatrix4(p.frame!.inverse))) out.add(p.host);
  return out;
}

/** Teleports if the move prev -> now went in through a portal; returns the pair matrix used. */
function travel(prev: THREE.Vector3, now: THREE.Vector3): THREE.Matrix4 | null {
  for (const [from, to] of pairs()) {
    const a = prev.clone().applyMatrix4(from.frame!.inverse);
    const b = now.clone().applyMatrix4(from.frame!.inverse);
    if (crossed(a, b)) return pairMatrix(from.frame!, to.frame!);
  }
  return null;
}

// --- cube, button, door, exit ---------------------------------------------------
const cubeMesh = boxMesh(
  { p: [0, 0, 0], s: [0.5, 0.5, 0.5] },
  new THREE.MeshStandardMaterial({ color: 0x9aa3ad }),
);
scene.add(cubeMesh);
const cubeBody = world.createRigidBody(
  RAPIER.RigidBodyDesc.dynamic()
    .setTranslation(LEVEL.cube.x, LEVEL.cube.y, LEVEL.cube.z)
    .setCcdEnabled(true),
);
const cube = world.createCollider(
  RAPIER.ColliderDesc.cuboid(0.25, 0.25, 0.25).setActiveHooks(
    RAPIER.ActiveHooks.FILTER_CONTACT_PAIRS,
  ),
  cubeBody,
);
let holding = false;
let cubeIgnore = new Set<number>();
const hooks: RAPIER.PhysicsHooks = {
  filterContactPair: (c1, c2) =>
    (c1 === cube.handle && cubeIgnore.has(c2)) || (c2 === cube.handle && cubeIgnore.has(c1))
      ? null
      : RAPIER.SolverFlags.COMPUTE_IMPULSE,
  filterIntersectionPair: () => true,
};

const buttonMat = new THREE.MeshStandardMaterial({ color: 0xc0392b });
const button = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.1, 32), buttonMat);
button.position.copy(LEVEL.button).setY(0.05);
scene.add(button);

const doorMesh = boxMesh(LEVEL.door, new THREE.MeshStandardMaterial({ color: 0x7a5c3a }));
scene.add(doorMesh);
const doorBody = world.createRigidBody(
  RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(...LEVEL.door.p),
);
world.createCollider(
  RAPIER.ColliderDesc.cuboid(...(LEVEL.door.s.map((s) => s / 2) as [number, number, number])),
  doorBody,
);
let doorY = LEVEL.door.p[1];

const exitMark = new THREE.Mesh(
  new THREE.PlaneGeometry(1.6, 2.4),
  new THREE.MeshBasicMaterial({ color: 0x3ddc84 }),
);
exitMark.position.set(-14.49, 1.4, 0);
exitMark.rotation.y = Math.PI / 2;
scene.add(exitMark);
let complete = false;

function use(): void {
  if (holding) {
    holding = false;
    return;
  }
  const ray = new RAPIER.Ray(player.eye, player.forward);
  const hit = world.castRay(ray, 2.5, true, undefined, undefined, player.collider);
  holding = hit?.collider.handle === cube.handle;
}

const vec = (v: RAPIER.Vector) => new THREE.Vector3(v.x, v.y, v.z);

// --- simulation step ---------------------------------------------------------------
const input: Input = { forward: 0, right: 0, jump: false };

function step(): void {
  stepShots(STEP);
  stepBursts(STEP);
  for (const p of portals) p.age += STEP;
  const cubePrev = vec(cubeBody.translation());
  if (holding) {
    const target = player.eye.addScaledVector(player.forward, 1.5);
    const pull = target.sub(cubePrev);
    if (pull.length() > 3) holding = false; // left it behind (e.g. went through a portal)
    else {
      cubeBody.setLinvel(pull.multiplyScalar(12).clampLength(0, 15), true);
      cubeBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
    }
  }

  const prev = player.position;
  const walls = passThrough(prev);
  player.step(STEP, input, (c) => !walls.has(c.handle) && !(holding && c.handle === cube.handle));
  const m = travel(prev, player.position);
  if (m) {
    const pos = player.position;
    const f = player.forward;
    teleport(m, pos, player.vel);
    player.position = pos;
    player.look(f.applyMatrix3(new THREE.Matrix3().setFromMatrix4(m))); // roll dropped: stay upright
    player.grounded = false;
  }

  // door follows the button: the cube or the player standing on it
  const onButton = (p: THREE.Vector3, h: number) =>
    Math.hypot(p.x - LEVEL.button.x, p.z - LEVEL.button.z) < 0.7 && p.y < h;
  const pressed = onButton(vec(cubeBody.translation()), 0.6) || onButton(player.position, 1.2);
  buttonMat.color.set(pressed ? 0x2ecc71 : 0xc0392b);
  doorY = THREE.MathUtils.clamp(doorY + (pressed ? 4 : -4) * STEP, LEVEL.door.p[1], 4.6);
  doorBody.setNextKinematicTranslation({ x: LEVEL.door.p[0], y: doorY, z: LEVEL.door.p[2] });

  cubeIgnore = passThrough(cubePrev);
  world.step(undefined, hooks);

  const cm = travel(cubePrev, vec(cubeBody.translation()));
  if (cm) {
    const pos = vec(cubeBody.translation());
    const vel = vec(cubeBody.linvel());
    teleport(cm, pos, vel);
    const q = new THREE.Quaternion()
      .setFromRotationMatrix(cm)
      .multiply(new THREE.Quaternion().copy(cubeBody.rotation()));
    cubeBody.setTranslation(pos, true);
    cubeBody.setLinvel(vel, true);
    cubeBody.setRotation(q, true);
  }

  if (!complete && player.position.x < LEVEL.exitX) {
    complete = true;
    showMessage("Level complete<br><small>R to play again</small>");
  }
}

// --- rendering -------------------------------------------------------------------
const clip = new THREE.Plane();

function render(): void {
  camera.position.copy(player.eye);
  camera.rotation.set(player.pitch, player.yaw, 0, "YXZ");
  camera.updateMatrixWorld();
  cubeMesh.position.copy(cubeBody.translation());
  cubeMesh.quaternion.copy(cubeBody.rotation());
  doorMesh.position.y = doorY;

  const open = pairs().length > 0;
  for (const p of portals)
    (p.mesh.material as THREE.ShaderMaterial).uniforms.open!.value = open ? 1 : 0;

  // What you see through `from` is the room in front of `to`, from a camera moved through the pair.
  for (const p of portals) p.mesh.visible = false; // no recursion yet: a portal never samples itself
  for (const [from, to] of pairs()) {
    portalCam.matrixWorld.multiplyMatrices(pairMatrix(from.frame!, to.frame!), camera.matrixWorld);
    portalCam.matrixWorldInverse.copy(portalCam.matrixWorld).invert();
    portalCam.projectionMatrix.copy(camera.projectionMatrix);
    portalCam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    // drop everything behind the exit portal (its wall, the room behind it)
    clip.setFromNormalAndCoplanarPoint(to.frame!.normal, to.frame!.center);
    renderer.clippingPlanes = [clip];
    renderer.setRenderTarget(from.rt);
    renderer.render(scene, portalCam);
  }
  renderer.clippingPlanes = [];
  renderer.setRenderTarget(null);
  for (const p of portals) {
    p.mesh.visible = p.frame !== null;
    if (!p.frame) continue;
    // opens from a dot to full size, ease-out
    const k = 1 - (1 - Math.min(1, p.age / OPEN_TIME)) ** 3;
    p.mesh.matrix
      .copy(p.frame.matrix)
      .multiply(new THREE.Matrix4().makeTranslation(0, 0, 0.005))
      .multiply(new THREE.Matrix4().makeScale(Math.max(k, 1e-3), Math.max(k, 1e-3), 1));
  }
  renderer.render(scene, camera);
}

// --- input, loop --------------------------------------------------------------------
const hud = document.getElementById("hud")!;
const msg = document.getElementById("msg")!;
hud.hidden = bot;
function showMessage(html: string): void {
  msg.innerHTML = html;
  hud.hidden = false;
}

const keys = new Set<string>();
const syncInput = () => {
  input.forward = (keys.has("KeyW") ? 1 : 0) - (keys.has("KeyS") ? 1 : 0);
  input.right = (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0);
  input.jump = keys.has("Space");
};
addEventListener("keydown", (e) => {
  keys.add(e.code);
  if (e.code === "KeyE" && !e.repeat) use();
  if (e.code === "KeyR") location.reload();
  syncInput();
});
addEventListener("keyup", (e) => {
  keys.delete(e.code);
  syncInput();
});

const canvas = renderer.domElement;
const locked = () => document.pointerLockElement === canvas;
canvas.addEventListener("click", () => {
  if (!locked() && !complete) void canvas.requestPointerLock();
});
document.addEventListener("pointerlockchange", () => {
  hud.hidden = locked();
});
canvas.addEventListener("mousedown", (e) => {
  if (locked() && (e.button === 0 || e.button === 2)) firePortal(e.button === 0 ? 0 : 1);
});
canvas.addEventListener("contextmenu", (e) => e.preventDefault());
addEventListener("mousemove", (e) => {
  if (!locked()) return;
  player.yaw -= e.movementX * 0.0022;
  player.pitch = THREE.MathUtils.clamp(player.pitch - e.movementY * 0.0022, -1.55, 1.55);
});

addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  renderer.getDrawingBufferSize(size);
  for (const p of portals) p.rt.setSize(size.x, size.y);
});

let last = performance.now();
let acc = 0;
renderer.setAnimationLoop((now) => {
  acc += Math.min((now - last) / 1000, 0.1);
  last = now;
  if (!bot) for (; acc >= STEP; acc -= STEP) step();
  render();
});

// Debug hook for the e2e bot: drives the same step() the game runs, without real time.
Object.assign(window, {
  game: {
    sim(steps: number, next: Partial<Input> = {}) {
      Object.assign(input, { forward: 0, right: 0, jump: false }, next);
      for (let i = 0; i < steps; i++) step();
    },
    view(yaw: number, pitch: number) {
      player.yaw = yaw;
      player.pitch = pitch;
    },
    /** Puts the eye at (x, y, z): for comparing a portal's view with the real one. */
    placeEye(x: number, y: number, z: number) {
      player.position = new THREE.Vector3(x, y - EYE, z);
    },
    fire: firePortal,
    use,
    state: () => ({
      yaw: player.yaw,
      pos: player.position.toArray(),
      eye: player.eye.toArray(),
      cube: vec(cubeBody.translation()).toArray(),
      holding,
      doorOpen: doorY > 4,
      complete,
      portals: portals.map((p) => p.frame?.center.toArray() ?? null),
      shots: shots.length,
      bursts: bursts.length,
    }),
  },
});
