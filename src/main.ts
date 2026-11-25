import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import RAPIER from "@dimforge/rapier3d-compat";
import { LEVELS, buildLevel, inside, type Box } from "./level";
import { EYE, Player, type Input } from "./player";
import { BODY_LAYER, loadBody, type Body } from "./body";
import { makeButton, makeCube, makeDoor, makeElevator, makeEmitter, makeGun } from "./models";
import {
  PORTAL_H,
  PORTAL_W,
  crossed,
  engaged,
  pairMatrix,
  placePortal,
  extent,
  fitInOpening,
  rimBoxes,
  teleport,
  type Frame,
} from "./portal";

await RAPIER.init();

const STEP = 1 / 120;
const params = new URLSearchParams(location.search);
const bot = params.has("bot"); // tests drive the sim themselves
const levelNo = THREE.MathUtils.clamp(Number(params.get("level")) || 1, 1, LEVELS.length);
const L = LEVELS[levelNo - 1]!;

// --- renderer, scene ----------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x14161a);
// three's built-in studio room as a reflection source, so glossy tiles and metal have highlights
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment()).texture;
scene.environmentIntensity = 0.6;
scene.add(new THREE.HemisphereLight(0xffffff, 0x9a9da3, 1.5));
const sun = new THREE.DirectionalLight(0xffffff, 1.1);
sun.position.set(4, 10, 3);
scene.add(sun);

// shortcut: near 0.01 keeps the near plane from cutting the portal as you step in; upgrade to a
// thick portal slab (Lague's "protect screen from clipping") if flicker shows at higher speeds.
const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.01, 200);
const portalCam = camera.clone();
portalCam.matrixAutoUpdate = false;
portalCam.layers.enable(BODY_LAYER); // you see your own body only through portals
portalCam.matrixWorldAutoUpdate = false;

const world = new RAPIER.World({ x: 0, y: -20, z: 0 }); // the player applies its own, same value
const hosts = buildLevel(L, scene, world);
const player = new Player(world, L.spawn);
player.yaw = L.yaw;

const vec = (v: RAPIER.Vector) => new THREE.Vector3(v.x, v.y, v.z);
const time = { value: 0 };

// --- effects: sparks for fizzles, pellets, grills ---------------------------------
type Burst = { points: THREE.Points; vel: THREE.Vector3[]; age: number; life: number };
const bursts: Burst[] = [];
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

function burst(at: THREE.Vector3, normal: THREE.Vector3, color: number, n = 60, life = 0.5): void {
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
  bursts.push({ points, vel, age: 0, life });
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
    (b.points.material as THREE.PointsMaterial).opacity = 1 - b.age / b.life;
    if (b.age < b.life) continue;
    bursts.splice(bursts.indexOf(b), 1);
    scene.remove(b.points);
    b.points.geometry.dispose();
    (b.points.material as THREE.Material).dispose();
  }
}

// --- portals -----------------------------------------------------------------
const portalGeo = new THREE.PlaneGeometry(PORTAL_W, PORTAL_H);
const size = renderer.getDrawingBufferSize(new THREE.Vector2());
const COLORS = [0x2f8cff, 0xff8a1f];

type Portal = {
  frame: Frame | null;
  host: number;
  rim: RAPIER.Collider[];
  mesh: THREE.Mesh;
  rts: THREE.WebGLRenderTarget[]; // two, so a recursive view can read one while drawing the other
  age: number; // seconds since it opened, drives the opening animation
};
const rimHandles = new Set<number>();
const portals: Portal[] = COLORS.map((color) => {
  const rts = [0, 1].map(() => new THREE.WebGLRenderTarget(size.x, size.y));
  const mesh = new THREE.Mesh(
    portalGeo,
    new THREE.ShaderMaterial({
      uniforms: {
        map: { value: rts[0]!.texture },
        res: { value: size },
        color: { value: new THREE.Color(color) },
        open: { value: 0 },
        time,
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      // Screen-space lookup: the render target was drawn from a camera matching ours.
      fragmentShader: /* glsl */ `
        uniform sampler2D map; uniform vec2 res; uniform vec3 color; uniform float open, time;
        varying vec2 vUv;
        void main() {
          vec2 q = vUv * 2.0 - 1.0;
          float r = length(q);
          if (r > 1.0) discard;
          // unpaired: solid colour oval (and a solid wall, see passThrough)
          vec3 through = open > 0.5 ? texture2D(map, gl_FragCoord.xy / res).rgb : color * 0.8;
          // a thick glowing rim that ripples, so a portal reads as a portal even as a window
          float wave = 0.03 * sin(atan(q.y, q.x) * 7.0 + time * 4.0);
          float rim = smoothstep(0.78 + wave, 0.9 + wave, r);
          vec3 glow = mix(color * 1.6, vec3(1.0), smoothstep(0.93, 1.0, r) * 0.5);
          gl_FragColor = vec4(mix(through, glow, rim), 1.0);
          #include <colorspace_fragment>
        }`,
    }),
  );
  mesh.visible = false;
  mesh.matrixAutoUpdate = false;
  scene.add(mesh);
  return { frame: null, host: -1, rim: [], mesh, rts, age: 0 };
});

function openPortal(i: number, frame: Frame, handle: number): void {
  const host = hosts.get(handle)!;
  const p = portals[i]!;
  closePortal(i, false);
  p.frame = frame;
  p.host = handle;
  p.age = 0;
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
  p.mesh.visible = true;
}

function closePortal(i: number, fizzle: boolean): void {
  const p = portals[i]!;
  if (fizzle && p.frame) burst(p.frame.center, p.frame.normal, COLORS[i]!, 80, 0.7);
  for (const c of p.rim) {
    rimHandles.delete(c.handle);
    world.removeCollider(c, false);
  }
  p.rim = [];
  p.frame = null;
  p.host = -1;
  p.mesh.visible = false;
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

/**
 * Host walls a body near a portal mouth must pass through: checked where it is and where its
 * velocity takes it this step, so a fast fall doesn't hit the floor around the opening first.
 */
function passThrough(pos: THREE.Vector3, vel?: THREE.Vector3): Set<number> {
  const out = new Set<number>();
  const next = vel && pos.clone().addScaledVector(vel, STEP);
  for (const [p] of pairs())
    for (const at of next ? [pos, next] : [pos])
      if (engaged(at.clone().applyMatrix4(p.frame!.inverse))) out.add(p.host);
  return out;
}

/** Teleports if the move prev -> now went in through a portal; returns the pair matrix used. */
function travel(prev: THREE.Vector3, now: THREE.Vector3): { m: THREE.Matrix4; to: Frame } | null {
  for (const [from, to] of pairs()) {
    const a = prev.clone().applyMatrix4(from.frame!.inverse);
    const b = now.clone().applyMatrix4(from.frame!.inverse);
    if (crossed(a, b)) return { m: pairMatrix(from.frame!, to.frame!), to: to.frame! };
  }
  return null;
}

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
let lastFired = -1;
const shotGeo = new THREE.SphereGeometry(0.06, 12, 8);
const shotMats = COLORS.map((color) => new THREE.MeshBasicMaterial({ color }));

/** What the gun points at now (grills stop it: portals cannot be shot through them). */
function aimNow(): Aim | null {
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
  return (
    hit && {
      point: new THREE.Vector3().copy(ray.pointAt(hit.timeOfImpact)),
      normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z),
      handle: hit.collider.handle,
      view: player.forward,
    }
  );
}

/** Where portal `i` would open for this aim, or null on a surface that won't take it. */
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
  lastFired = i;
  kick = 1;
  const aim = aimNow();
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

// --- emancipation grills: fizzle your portals, destroy objects, stop portal shots --------
const grillHandles = new Set<number>();
const grillMat = new THREE.ShaderMaterial({
  uniforms: { time },
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  blending: THREE.AdditiveBlending,
  vertexShader: /* glsl */ `
    varying vec2 vUv; varying vec3 vPos;
    void main() { vUv = uv; vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform float time; varying vec2 vUv;
    void main() {
      float lines = 0.5 + 0.5 * sin(vUv.y * 90.0 + time * 6.0);
      float shimmer = 0.5 + 0.5 * sin(vUv.x * 30.0 - time * 3.0 + vUv.y * 10.0);
      float edge = smoothstep(0.0, 0.05, vUv.x) * smoothstep(1.0, 0.95, vUv.x);
      gl_FragColor = vec4(vec3(0.35, 0.75, 1.0) * (0.15 + 0.25 * lines * shimmer) * edge, 1.0);
    }`,
});
for (const g of L.grills ?? []) {
  const c = world.createCollider(
    RAPIER.ColliderDesc.cuboid(g.s[0] / 2, g.s[1] / 2, g.s[2] / 2)
      .setTranslation(...g.p)
      .setSensor(true),
  );
  grillHandles.add(c.handle);
  // a plane across the thin axis
  const thinX = g.s[0] < g.s[2];
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(thinX ? g.s[2] : g.s[0], g.s[1]), grillMat);
  plane.position.set(...g.p);
  if (thinX) plane.rotation.y = Math.PI / 2;
  scene.add(plane);
}

/** In a grill, with some thickness so a fast body cannot skip over it. */
const inGrill = (p: THREE.Vector3, pad: number) =>
  (L.grills ?? []).some((g) =>
    inside({ p: g.p, s: [g.s[0] + 2 * pad, g.s[1], g.s[2] + 2 * pad] } as Box, p),
  );
let playerInGrill = false;

// --- goo: touch it and you die ---------------------------------------------------------
if (L.gooY !== undefined) {
  const goo = new THREE.Mesh(
    new THREE.PlaneGeometry(200, 200),
    new THREE.MeshStandardMaterial({
      color: 0x3a4a10,
      emissive: 0x1a2405,
      roughness: 0.12,
      metalness: 0.3,
    }),
  );
  goo.rotation.x = -Math.PI / 2;
  goo.position.y = L.gooY;
  scene.add(goo);
}

// --- cube ----------------------------------------------------------------------------------
const { group: cubeMesh, body: cubeMat } = makeCube();
const CUBE_COLOR = cubeMat.color.getHex();
const cubeBody = world.createRigidBody(
  RAPIER.RigidBodyDesc.dynamic()
    .setTranslation(...(L.cube ?? new THREE.Vector3(0, -100, 0)).toArray())
    .setCcdEnabled(true)
    .setEnabled(!!L.cube),
);
const cube = world.createCollider(
  RAPIER.ColliderDesc.cuboid(0.25, 0.25, 0.25).setActiveHooks(
    RAPIER.ActiveHooks.FILTER_CONTACT_PAIRS,
  ),
  cubeBody,
);
cubeMesh.visible = !!L.cube;
scene.add(cubeMesh);
let holding = false;
let dissolving = 0; // seconds left of the grill's dissolve, 0 when whole
const DISSOLVE_TIME = 1;
let cubeIgnore = new Set<number>();
const hooks: RAPIER.PhysicsHooks = {
  filterContactPair: (c1, c2) =>
    (c1 === cube.handle && cubeIgnore.has(c2)) || (c2 === cube.handle && cubeIgnore.has(c1))
      ? null
      : RAPIER.SolverFlags.COMPUTE_IMPULSE,
  filterIntersectionPair: () => true,
};

function stepCube(): void {
  if (!L.cube) return;
  const at = vec(cubeBody.translation());
  if (dissolving > 0) {
    // like Portal: it goes dark, hangs in the air and comes apart; a new one drops in
    dissolving -= STEP;
    cubeBody.setLinvel({ x: 0, y: 0.3, z: 0 }, true);
    cubeMat.color.setScalar(0.1 + 0.5 * (dissolving / DISSOLVE_TIME));
    if (Math.random() < 0.3) burst(at, new THREE.Vector3(0, 1, 0), 0xffaa55, 4, 0.4);
    if (dissolving <= 0) {
      dissolving = 0;
      cubeMat.color.set(CUBE_COLOR);
      cubeBody.setGravityScale(1, true);
      cubeBody.setTranslation(L.cube, true);
      cubeBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
    }
    return;
  }
  if (inGrill(at, 0.3)) {
    dissolving = DISSOLVE_TIME;
    holding = false;
    cubeBody.setGravityScale(0, true);
    return;
  }
  if (holding) {
    const target = player.eye.addScaledVector(player.forward, 1.5);
    const pull = target.sub(at);
    if (pull.length() > 3) holding = false; // left it behind (e.g. went through a portal)
    else {
      cubeBody.setLinvel(pull.multiplyScalar(12).clampLength(0, 15), true);
      cubeBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
    }
  }
}

function use(): void {
  if (holding) {
    holding = false;
    return;
  }
  const ray = new RAPIER.Ray(player.eye, player.forward);
  const hit = world.castRay(
    ray,
    2.5,
    true,
    undefined,
    undefined,
    player.collider,
    undefined,
    (c) => !grillHandles.has(c.handle),
  );
  holding = hit?.collider.handle === cube.handle && dissolving === 0;
}

// --- button, door, catcher, exit ---------------------------------------------------------
const button = makeButton();
if (L.button) {
  button.group.position.copy(L.button);
  scene.add(button.group);
}

const door = L.door && makeDoor(L.door.s);
const doorMesh = door && door.group;
if (doorMesh) {
  doorMesh.position.set(...L.door!.p);
  scene.add(doorMesh);
}
const doorBody =
  L.door &&
  world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(...L.door.p));
if (L.door && doorBody)
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(...(L.door.s.map((s) => s / 2) as [number, number, number])),
    doorBody,
  );
let doorRise = 0; // metres the door has risen
let caught = false; // a pellet reached the catcher

const catcher = makeEmitter(0xff7a1a);
const catcherHandle = (() => {
  if (!L.catcher) return -1;
  // shortcut: the catcher faces the room centre along x; place it by its box
  const c = L.catcher;
  catcher.group.position.set(c.p[0] + c.s[0] / 2 - 0.1, c.p[1], c.p[2]);
  catcher.group.rotation.z = (Math.PI / 2) * Math.sign(c.p[0]);
  scene.add(catcher.group);
  const h = L.catcher.s.map((s) => s / 2) as [number, number, number];
  return world.createCollider(RAPIER.ColliderDesc.cuboid(...h).setTranslation(...L.catcher.p))
    .handle;
})();

// Like Portal's chamberlock: an elevator at the end; step in, it shuts, the next level loads.
const ELEV_R = Math.min(L.exit.s[0], L.exit.s[2]) / 2 - 0.1;
const exitAt = new THREE.Vector3(L.exit.p[0], L.exit.p[1] - L.exit.s[1] / 2, L.exit.p[2]);
const elevator = makeElevator(ELEV_R);
elevator.group.position.copy(exitAt);
const toSpawn = L.spawn.clone().sub(exitAt); // the open side faces the way you came
elevator.group.rotation.y =
  Math.abs(toSpawn.x) > Math.abs(toSpawn.z)
    ? (Math.sign(toSpawn.x) * Math.PI) / 2
    : toSpawn.z > 0
      ? 0
      : Math.PI;
scene.add(elevator.group);
let complete = false;
let elevT = -1; // seconds since you stepped in, -1 before
const ELEV_CLOSE = 0.6;
const ELEV_LEAVE = 2; // then the next level loads
const still: Input = { forward: 0, right: 0, jump: false };

// --- energy pellet: bounces, kills on touch, lives a few seconds unless it goes through a
// portal, opens the door when it reaches the catcher --------------------------------------
// shortcut: speed and lifetime tuned by eye; Portal's numbers aren't published.
const PELLET_SPEED = 8;
const PELLET_LIFE = 6;
const PELLET_R = 0.15;
const pelletMesh = new THREE.Mesh(
  new THREE.SphereGeometry(PELLET_R, 16, 12),
  new THREE.MeshBasicMaterial({ color: 0xfff2a8 }),
);
pelletMesh.add(new THREE.PointLight(0xffd36b, 3, 4));
pelletMesh.visible = false;
scene.add(pelletMesh);
let pellet: { pos: THREE.Vector3; dir: THREE.Vector3; life: number } | null = null;
let relaunch = 0.5;
if (L.launcher) {
  const housing = makeEmitter(0xffd36b).group;
  housing.position.copy(L.launcher.p).addScaledVector(L.launcher.dir, -0.05);
  housing.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), L.launcher.dir);
  scene.add(housing);
}

function stepPellet(h: number): void {
  if (!L.launcher || caught) return;
  if (!pellet) {
    relaunch -= h;
    if (relaunch > 0) return;
    const pos = L.launcher.p.clone().addScaledVector(L.launcher.dir, 0.5);
    pellet = { pos, dir: L.launcher.dir.clone(), life: PELLET_LIFE };
  }
  pellet.life -= h;
  if (pellet.life <= 0) return popPellet(1.5);

  const skip = passThrough(pellet.pos);
  const reach = PELLET_SPEED * h;
  const ray = new RAPIER.Ray(pellet.pos, pellet.dir);
  const hit = world.castRayAndGetNormal(
    ray,
    reach + PELLET_R,
    true,
    undefined,
    undefined,
    player.collider,
    undefined,
    (c) => !skip.has(c.handle) && !grillHandles.has(c.handle),
  );
  if (hit) {
    if (hit.collider.handle === catcherHandle) {
      caught = true;
      catcher.ring.color.set(0x3dff8a);
      burst(pellet.pos, pellet.dir.clone().negate(), 0xfff2a8, 60, 0.6);
      pellet = null;
      return;
    }
    pellet.pos.addScaledVector(pellet.dir, Math.max(0, hit.timeOfImpact - PELLET_R));
    pellet.dir.reflect(vec(hit.normal)).normalize();
  } else {
    const prev = pellet.pos.clone();
    pellet.pos.addScaledVector(pellet.dir, reach);
    const t = travel(prev, pellet.pos);
    if (t) {
      teleport(t.m, pellet.pos, pellet.dir);
      pellet.life = PELLET_LIFE; // going through a portal renews it
    }
  }
  // touching the capsule (a segment 0.5 above and below its center, radius 0.3) kills
  const c = player.position;
  const y = THREE.MathUtils.clamp(pellet.pos.y, c.y - 0.5, c.y + 0.5);
  if (pellet.pos.distanceTo(new THREE.Vector3(c.x, y, c.z)) < PELLET_R + 0.3) {
    popPellet(1);
    die();
  }
}

function popPellet(wait: number): void {
  if (!pellet) return;
  burst(pellet.pos, new THREE.Vector3(0, 1, 0), 0xfff2a8, 50, 0.5);
  pellet = null;
  relaunch = wait;
}

// --- death ----------------------------------------------------------------------------
let deaths = 0;
const flash = document.getElementById("flash")!;
const fade = document.getElementById("fade")!;
function die(): void {
  deaths++;
  holding = false;
  player.position = L.spawn.clone();
  player.vel.set(0, 0, 0);
  player.yaw = L.yaw;
  player.pitch = 0;
  flash.classList.remove("on");
  void flash.offsetWidth; // restart the CSS animation
  flash.classList.add("on");
}

// --- simulation step ---------------------------------------------------------------
const input: Input = { forward: 0, right: 0, jump: false };

function step(): void {
  time.value += STEP;
  stepShots(STEP);
  stepBursts(STEP);
  for (const p of portals) p.age += STEP;
  stepCube();

  const prev = player.position;
  const walls = passThrough(prev, player.vel);
  player.step(
    STEP,
    complete ? still : input,
    (c) =>
      !walls.has(c.handle) && !grillHandles.has(c.handle) && !(holding && c.handle === cube.handle),
  );
  const t = travel(prev, player.position);
  if (t) {
    const pos = player.position;
    const f = player.forward;
    teleport(t.m, pos, player.vel);
    fitInOpening(t.to, pos, 0.8, 0.3);
    player.position = pos;
    player.look(f.applyMatrix3(new THREE.Matrix3().setFromMatrix4(t.m))); // roll dropped: stay upright
    player.grounded = false;
  }
  if (L.gooY !== undefined && player.position.y - 0.8 < L.gooY) die();

  // walking through a grill fizzles both your portals
  const nowInGrill = inGrill(player.position, 0.4);
  if (nowInGrill && !playerInGrill) for (const i of [0, 1]) closePortal(i, true);
  playerInGrill = nowInGrill;

  // the door follows the button (cube or player on it) or opens for good once a pellet is caught
  const onButton = (p: THREE.Vector3, h: number) =>
    !!L.button && Math.hypot(p.x - L.button.x, p.z - L.button.z) < 0.7 && p.y < L.button.y + h;
  const pressed =
    (dissolving === 0 && onButton(vec(cubeBody.translation()), 0.6)) ||
    onButton(player.position, 1.2);
  button.set(pressed);
  if (L.door && doorBody) {
    doorRise = THREE.MathUtils.clamp(doorRise + (pressed || caught ? 4 : -4) * STEP, 0, 3.1);
    doorBody.setNextKinematicTranslation({
      x: L.door.p[0],
      y: L.door.p[1] + doorRise,
      z: L.door.p[2],
    });
  }

  const cubePrev = vec(cubeBody.translation());
  cubeIgnore = passThrough(cubePrev, vec(cubeBody.linvel()));
  world.step(undefined, hooks);

  const ct = travel(cubePrev, vec(cubeBody.translation()));
  if (ct) {
    const pos = vec(cubeBody.translation());
    const vel = vec(cubeBody.linvel());
    teleport(ct.m, pos, vel);
    fitInOpening(ct.to, pos, 0.36, 0.36); // the cube's corner reach
    const q = new THREE.Quaternion()
      .setFromRotationMatrix(ct.m)
      .multiply(new THREE.Quaternion().copy(cubeBody.rotation()));
    cubeBody.setTranslation(pos, true);
    cubeBody.setLinvel(vel, true);
    cubeBody.setRotation(q, true);
  }

  stepPellet(STEP);
  body?.update(STEP, player);

  const pos = player.position;
  if (
    !complete &&
    Math.hypot(pos.x - exitAt.x, pos.z - exitAt.z) < ELEV_R - 0.25 &&
    inside(L.exit, pos)
  ) {
    complete = true;
    elevT = 0;
  }
  if (complete) {
    elevT += STEP;
    elevator.close(Math.min(1, elevT / ELEV_CLOSE));
    if (elevT >= ELEV_LEAVE && elevT - STEP < ELEV_LEAVE) {
      if (levelNo < LEVELS.length) goTo(levelNo + 1);
      else
        showMessage(
          `All ${LEVELS.length} levels complete<br><small>R play again · 1-${LEVELS.length} pick a level</small>`,
        );
    }
  }
}

// --- rendering -------------------------------------------------------------------
const clip = new THREE.Plane();
// shortcut: Portal's own recursion depth isn't documented for Portal 1; 4 views deep is plenty
// for facing portals and each level costs a full scene render.
const MAX_DEPTH = 4;
const frustum = new THREE.Frustum();
const portalBox = new THREE.Box3();
const viewProj = new THREE.Matrix4();

/** Can a camera with world matrix `cam` (and our projection) see the front of portal `p`? */
function sees(cam: THREE.Matrix4, p: Portal): boolean {
  const f = p.frame!;
  const eye = new THREE.Vector3().setFromMatrixPosition(cam);
  if (eye.sub(f.center).dot(f.normal) < -0.05) return false;
  viewProj.copy(cam).invert().premultiply(camera.projectionMatrix);
  frustum.setFromProjectionMatrix(viewProj);
  const w = f.right.clone().multiplyScalar(PORTAL_W / 2);
  const h = f.up.clone().multiplyScalar(PORTAL_H / 2);
  portalBox.setFromPoints([
    f.center.clone().add(w).add(h),
    f.center.clone().add(w).sub(h),
    f.center.clone().sub(w).add(h),
    f.center.clone().sub(w).sub(h),
  ]);
  return frustum.intersectsBox(portalBox);
}

// The gun is drawn last over a cleared depth buffer (the usual FPS viewmodel pass), so it never
// sinks into walls and never shows up in portal views.
const gunScene = new THREE.Scene();
gunScene.environment = scene.environment;
gunScene.add(new THREE.HemisphereLight(0xffffff, 0x9a9da3, 1.5));
gunScene.add(sun.clone());
const gunCam = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.01, 10);
const gun = makeGun();
gun.group.scale.setScalar(0.55);
gunScene.add(gun.group);
let kick = 0; // recoil, eases back to 0
let body: Body | null = null;
loadBody(scene, gun.group).then(
  (b) => (body = b),
  (e: unknown) => console.error("body failed to load", e),
);
let bob = 0; // walk cycle phase
const reticle = document.getElementById("reticle")!;

function render(): void {
  camera.position.copy(player.eye);
  camera.rotation.set(player.pitch, player.yaw, 0, "YXZ");
  camera.updateMatrixWorld();
  cubeMesh.position.copy(cubeBody.translation());
  cubeMesh.quaternion.copy(cubeBody.rotation());
  cubeMesh.scale.setScalar(dissolving > 0 ? 0.4 + 0.6 * (dissolving / DISSOLVE_TIME) : 1);
  if (doorMesh) doorMesh.position.y = L.door!.p[1] + doorRise;
  door?.set(doorRise > 0.05);
  pelletMesh.visible = !!pellet;
  if (pellet) pelletMesh.position.copy(pellet.pos);

  // Portal 1's reticle: a half fills when that colour would open where you aim; the small
  // oval marks the colour fired last.
  const aim = aimNow();
  for (const i of [0, 1]) reticle.classList.toggle(`can${i}`, !!aim && aimPortal(i, aim) !== null);
  reticle.dataset.last = String(lastFired);

  for (const p of portals) {
    p.mesh.visible = p.frame !== null;
    if (!p.frame) continue;
    // opens from a dot to full size, ease-out
    const k = Math.max(1e-3, 1 - (1 - Math.min(1, p.age / OPEN_TIME)) ** 3);
    p.mesh.matrix
      .copy(p.frame.matrix)
      .multiply(new THREE.Matrix4().makeTranslation(0, 0, 0.005))
      .multiply(new THREE.Matrix4().makeScale(k, k, 1));
    p.mesh.matrixWorld.copy(p.mesh.matrix);
  }

  // What you see through `from` is the room in front of `to`, from a camera moved through the
  // pair. When that room shows `from` again (portals facing each other), draw it recursively:
  // deepest view first, each level sampling the one below (Ilett's recursive portal method).
  portalCam.projectionMatrix.copy(camera.projectionMatrix);
  portalCam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
  for (const [from, to] of pairs()) {
    if (!sees(camera.matrixWorld, from)) continue;
    const m = pairMatrix(from.frame!, to.frame!);
    const cams = [m.clone().multiply(camera.matrixWorld)];
    // `from` can only show up again if it sits in the room in front of `to`
    const facing = from.frame!.center.clone().sub(to.frame!.center).dot(to.frame!.normal) > 0;
    while (facing && cams.length < MAX_DEPTH && sees(cams.at(-1)!, from))
      cams.push(m.clone().multiply(cams.at(-1)!));
    // drop everything behind the exit portal (its wall, the room behind it)
    clip.setFromNormalAndCoplanarPoint(to.frame!.normal, to.frame!.center);
    renderer.clippingPlanes = [clip];
    to.mesh.visible = false;
    const u = (from.mesh.material as THREE.ShaderMaterial).uniforms;
    for (let i = cams.length - 1; i >= 0; i--) {
      u.open!.value = i === cams.length - 1 ? 0 : 1; // the deepest one shows its colour
      portalCam.matrixWorld.copy(cams[i]!);
      portalCam.matrixWorldInverse.copy(cams[i]!).invert();
      const rt = from.rts[i % 2]!;
      renderer.setRenderTarget(rt);
      renderer.render(scene, portalCam);
      u.map!.value = rt.texture;
    }
    to.mesh.visible = true;
  }
  renderer.clippingPlanes = [];
  renderer.setRenderTarget(null);
  const open = pairs().length > 0;
  for (const p of portals)
    (p.mesh.material as THREE.ShaderMaterial).uniforms.open!.value = open ? 1 : 0;
  // after the doors shut: a rumble, then fade to black
  const leave = THREE.MathUtils.clamp(
    (elevT - ELEV_CLOSE - 0.2) / (ELEV_LEAVE - ELEV_CLOSE - 0.2),
    0,
    1,
  );
  fade.style.opacity = String(leave);
  if (leave > 0) {
    camera.position.y += Math.sin(time.value * 60) * 0.01 - leave * 0.3;
    camera.updateMatrixWorld();
  }
  renderer.render(scene, camera);

  if (lastFired >= 0) gun.setColor(COLORS[lastFired]!);
  const speed = Math.hypot(player.vel.x, player.vel.z);
  if (player.grounded) bob += speed * 0.016;
  const sway = player.grounded ? Math.min(speed / 5, 1) * 0.012 : 0;
  kick = Math.max(0, kick - 0.016 * 6 * kick - 0.002);
  gun.group.position.set(
    0.2 + Math.cos(bob) * sway,
    -0.17 - Math.abs(Math.sin(bob)) * sway,
    -0.42 + kick * 0.06,
  );
  gun.group.rotation.set(0.04 + kick * 0.25, 0.06, 0);
  renderer.autoClear = false;
  renderer.clearDepth();
  renderer.render(gunScene, gunCam);
  renderer.autoClear = true;
}

// --- input, HUD, loop --------------------------------------------------------------------
const hud = document.getElementById("hud")!;
const msg = document.getElementById("msg")!;
const goTo = (n: number) => {
  location.search = bot ? `?bot&level=${n}` : `?level=${n}`;
};
msg.innerHTML =
  `<b>${levelNo}. ${L.name}</b> · ${L.hint}<br>Click to play<br>` +
  `<small>WASD move · Space jump · Left/Right click portals · E pick up · R restart</small><br>` +
  `<small>Levels: ${LEVELS.map((l, i) => `<a href="?level=${i + 1}">${i + 1} ${l.name}</a>`).join(" · ")}</small>`;
hud.hidden = bot;
function showMessage(html: string): void {
  msg.innerHTML = html;
  hud.hidden = false;
  if (document.pointerLockElement) document.exitPointerLock();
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
  const digit = /^Digit(\d)$/.exec(e.code);
  if (digit && Number(digit[1]) >= 1 && Number(digit[1]) <= LEVELS.length) goTo(Number(digit[1]));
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
  hud.hidden = locked() || (bot && !complete);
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
  gunCam.aspect = camera.aspect;
  gunCam.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  renderer.getDrawingBufferSize(size);
  for (const p of portals) for (const rt of p.rts) rt.setSize(size.x, size.y);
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
    placeCube(x: number, y: number, z: number) {
      cubeBody.setTranslation({ x, y, z }, true);
      cubeBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
    },
    state: () => ({
      level: levelNo,
      yaw: player.yaw,
      pos: player.position.toArray(),
      vel: player.vel.toArray(),
      eye: player.eye.toArray(),
      cube: vec(cubeBody.translation()).toArray(),
      grounded: player.grounded,
      aim: aimNow()?.point.toArray() ?? null,
      holding,
      dissolving: dissolving > 0,
      doorOpen: doorRise > 2.5,
      complete,
      body: !!body,
      deaths,
      caught,
      pellet: pellet?.pos.toArray() ?? null,
      portals: portals.map((p) => p.frame?.center.toArray() ?? null),
      shots: shots.length,
      bursts: bursts.length,
      reticle: [0, 1].map((i) => reticle.classList.contains(`can${i}`)),
    }),
  },
});
