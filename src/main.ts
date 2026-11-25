import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import RAPIER from "@dimforge/rapier3d-compat";
import { LEVELS, boxMesh, buildLevel, inside, type Box } from "./level";
import { EYE, Player, RADIUS, type Input } from "./player";
import { BODY_LAYER, loadBody, type Body } from "./body";
import {
  makeButton,
  makeCube,
  makeDoor,
  makeDropper,
  makeElevator,
  makeEmitter,
  makeGun,
  makeTurret,
} from "./models";
import { metalPlates } from "./textures";
import { setVolume, sfx, unlock } from "./sound";
import { markDone, menu } from "./menu";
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

/**
 * Portal funnelling (Valve: sv_player_funnel_into_portals / sv_props_funnel_into_portals, on by
 * default): something falling fast onto a floor portal is steered so it reaches the centre
 * instead of catching the rim. shortcut: our own steering rule within 2 m of the centre;
 * Valve's exact rule (height threshold, "gimme" dot) isn't documented in detail.
 */
function funnel(pos: THREE.Vector3, vel: THREE.Vector3): void {
  if (vel.y > -3) return;
  for (const [p] of pairs()) {
    const f = p.frame!;
    if (f.normal.y < 0.7) continue;
    const height = pos.y - f.center.y;
    const off = new THREE.Vector3(f.center.x - pos.x, 0, f.center.z - pos.z);
    if (height < 0.2 || height > 12 || off.length() > 2) continue;
    // only when falling more down than sideways: a fling passing over it is left alone
    if (Math.hypot(vel.x, vel.z) > -vel.y) continue;
    const t = height / -vel.y; // time until it reaches the floor
    vel.x = off.x / t;
    vel.z = off.z / t;
    return;
  }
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
  sfx.fire(i);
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
    if (frame) {
      openPortal(s.i, frame, s.aim.handle);
      sfx.open();
    } else {
      burst(s.aim.point, s.aim.normal, COLORS[s.i]!);
      sfx.bad();
    }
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

// --- props: cubes and turrets. Carried with E (also through portals), destroyed by grills and
// goo; a lost cube drops in again from its dropper, a lost turret is gone. ----------------------
type Prop = {
  kind: "cube" | "turret";
  home: THREE.Vector3 | null; // cubes respawn here
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  group: THREE.Group;
  mat: THREE.MeshStandardMaterial; // darkens as it dissolves
  color: number;
  dissolving: number; // seconds left of the grill's dissolve, 0 when whole
  gone: boolean;
  ignore: Set<number>; // host walls to pass while in a portal mouth
  turret?: { set(s: "idle" | "alert" | "off"): void; alert: number; dead: boolean; tick: number };
};
const DISSOLVE_TIME = 1;
const DROP_H = 1.8; // a dropper hangs this far over its cube's spot
const props: Prop[] = [];
const propOf = new Map<number, Prop>();
function addProp(kind: Prop["kind"], at: THREE.Vector3, yaw = 0): Prop {
  const m = kind === "cube" ? makeCube() : makeTurret();
  const mat = "body" in m ? m.body : m.shell;
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(at.x, at.y, at.z)
      .setRotation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw))
      .setCcdEnabled(true),
  );
  const shape =
    kind === "cube"
      ? RAPIER.ColliderDesc.cuboid(0.25, 0.25, 0.25)
      : RAPIER.ColliderDesc.cuboid(0.17, 0.55, 0.17).setTranslation(0, 0.05, 0).setDensity(0.5); // light: tips easily
  const collider = world.createCollider(
    shape.setActiveHooks(RAPIER.ActiveHooks.FILTER_CONTACT_PAIRS),
    body,
  );
  scene.add(m.group);
  const p: Prop = {
    kind,
    home: kind === "cube" ? at.clone() : null,
    body,
    collider,
    group: m.group,
    mat,
    color: mat.color.getHex(),
    dissolving: 0,
    gone: false,
    ignore: new Set(),
    ...("set" in m && { turret: { set: m.set, alert: 0, dead: false, tick: 0 } }),
  };
  props.push(p);
  propOf.set(collider.handle, p);
  if (p.home) {
    const dropper = makeDropper();
    dropper.position.copy(at).setY(at.y + DROP_H - 0.3);
    scene.add(dropper);
  }
  return p;
}
for (const c of L.cubes ?? []) addProp("cube", c);
for (const t of L.turrets ?? []) addProp("turret", t.p, t.yaw);
const cubes = props.filter((p) => p.kind === "cube");

let held: Prop | null = null;
let heldLag = 0; // seconds the held prop has been out of reach
// rapier.js only runs physics hooks from step() when it is also given an event queue
const events = new RAPIER.EventQueue(false);
const hooks: RAPIER.PhysicsHooks = {
  filterContactPair: (c1, c2) =>
    propOf.get(c1)?.ignore.has(c2) || propOf.get(c2)?.ignore.has(c1)
      ? null
      : RAPIER.SolverFlags.COMPUTE_IMPULSE,
  filterIntersectionPair: () => true,
};

/** Destroys a prop: a cube drops in again from its dropper, a turret is gone for good. */
function lose(p: Prop): void {
  if (held === p) held = null;
  if (p.home) {
    p.body.setTranslation(p.home.clone().setY(p.home.y + DROP_H), true);
    p.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    p.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    p.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    sfx.drop();
    return;
  }
  p.gone = true;
  p.group.visible = false;
  p.body.setEnabled(false);
}

function stepProps(): void {
  for (const p of props) {
    if (p.gone) continue;
    const at = vec(p.body.translation());
    if (p.dissolving > 0) {
      // like Portal: it goes dark, hangs in the air and comes apart
      p.dissolving -= STEP;
      p.body.setLinvel({ x: 0, y: 0.3, z: 0 }, true);
      p.mat.color.setHex(p.color).multiplyScalar(0.1 + 0.9 * (p.dissolving / DISSOLVE_TIME));
      if (Math.random() < 0.3) burst(at, new THREE.Vector3(0, 1, 0), 0xffaa55, 4, 0.4);
      if (p.dissolving <= 0) {
        p.dissolving = 0;
        p.mat.color.setHex(p.color);
        p.body.setGravityScale(1, true);
        lose(p);
      }
      continue;
    }
    if (inGrill(at, 0.3)) {
      p.dissolving = DISSOLVE_TIME;
      if (held === p) held = null;
      p.body.setGravityScale(0, true);
      sfx.fizzle();
      continue;
    }
    if ((L.gooY !== undefined && at.y < L.gooY) || at.y < -60) {
      lose(p);
      continue;
    }
    if (held === p) carry(p, at);
  }
}

/**
 * Pulls the held prop to 1.5 m in front of your eye. That spot may lie past a portal (you hold
 * it through the opening) or the prop may be on the far side of one (you walked through first):
 * of the spot and its images through the pair, it heads for the nearest, and goes through.
 */
function carry(p: Prop, at: THREE.Vector3): void {
  const target = player.eye.addScaledVector(player.forward, 1.5);
  let best = target;
  for (const [from, to] of pairs()) {
    const image = target.clone().applyMatrix4(pairMatrix(from.frame!, to.frame!));
    if (image.distanceTo(at) < best.distanceTo(at)) best = image;
  }
  const pull = best.sub(at);
  // stuck out of reach (behind a wall, or you went through a portal without it) for half a
  // second: let go. A quick turn only swings it.
  heldLag = pull.length() > 3 ? heldLag + STEP : 0;
  if (heldLag > 0.5) held = null;
  p.body.setLinvel(pull.multiplyScalar(12).clampLength(0, 30), true);
  p.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
}

function use(): void {
  if (held) {
    held = null;
    sfx.drop();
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
  const p = hit && propOf.get(hit.collider.handle);
  if (p && p.dissolving === 0 && !p.gone) {
    held = p;
    sfx.pickup();
  }
}

/** Moves props that went in through a portal this step. */
function travelProps(before: THREE.Vector3[]): void {
  props.forEach((p, k) => {
    if (p.gone) return;
    const t = travel(before[k]!, vec(p.body.translation()));
    if (!t) return;
    const pos = vec(p.body.translation());
    const vel = vec(p.body.linvel());
    teleport(t.m, pos, vel);
    fitInOpening(t.to, pos, p.kind === "cube" ? 0.36 : 0.6, p.kind === "cube" ? 0.36 : 0.25);
    const q = new THREE.Quaternion()
      .setFromRotationMatrix(t.m)
      .multiply(new THREE.Quaternion().copy(p.body.rotation()));
    p.body.setTranslation(pos, true);
    p.body.setLinvel(vel, true);
    p.body.setRotation(q, true);
  });
}

// --- turrets: see you inside a 50° cone, wake for half a second, then fire; knocked over (a
// dropped cube, a toss), they shut down for good. Damage heals after a second out of fire. ----
// shortcut: range, cone, delay and damage are tuned by eye; Portal's numbers aren't published.
const TURRET_RANGE = 20;
const TURRET_CONE = Math.cos((50 * Math.PI) / 180);
const TURRET_DPS = 70;
let health = 100;
let sinceHurt = 10;
const lineGeo = () =>
  new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
const laserMat = new THREE.LineBasicMaterial({ color: 0xff2a1a, transparent: true, opacity: 0.7 });
const tracerMat = new THREE.LineBasicMaterial({ color: 0xffe0a0 });
const lasers = new Map(
  props
    .filter((p) => p.turret)
    .map((p) => {
      const laser = new THREE.Line(lineGeo(), laserMat);
      const tracer = new THREE.Line(lineGeo(), tracerMat);
      laser.frustumCulled = tracer.frustumCulled = false;
      tracer.visible = false;
      scene.add(laser, tracer);
      return [p, { laser, tracer }] as const;
    }),
);

const turretEye = (p: Prop) => {
  const q = new THREE.Quaternion().copy(p.body.rotation());
  return {
    eye: vec(p.body.translation()).add(new THREE.Vector3(0, 0.3, 0.22).applyQuaternion(q)),
    fwd: new THREE.Vector3(0, 0, 1).applyQuaternion(q),
    up: new THREE.Vector3(0, 1, 0).applyQuaternion(q),
  };
};
const solidRay = (from: THREE.Vector3, dir: THREE.Vector3, max: number, skip: RAPIER.Collider) =>
  world.castRay(
    new RAPIER.Ray(from, dir),
    max,
    true,
    RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
    undefined,
    skip,
  );

function stepTurrets(h: number): void {
  sinceHurt += h;
  for (const p of props) {
    const t = p.turret;
    if (!t || p.gone || t.dead) continue;
    const { eye, fwd, up } = turretEye(p);
    // A cube falling onto it tips it over, away from where it hit. shortcut: an assist so a
    // dropped cube reliably topples it (as in Portal); pure physics often bounced off the top.
    const at = vec(p.body.translation());
    for (const c of cubes) {
      const d = vec(c.body.translation()).sub(at);
      if (c === held || c.body.linvel().y > -3 || d.y < 0.3 || d.y > 1.2) continue;
      if (Math.hypot(d.x, d.z) > 0.45) continue;
      const away = new THREE.Vector3(-d.x, 0, -d.z).normalize();
      if (away.lengthSq() === 0) away.set(1, 0, 0);
      const axis = new THREE.Vector3(0, 1, 0).cross(away); // spin that tips the top along `away`
      p.body.setAngvel(axis.multiplyScalar(6), true);
      p.body.setLinvel(away.multiplyScalar(1.5), true);
    }
    if (up.y < 0.5) {
      t.dead = true; // tipped over: shuts down
      t.set("off");
      sfx.turretOff();
      continue;
    }
    const d = player.position.sub(eye);
    const dist = d.length();
    d.divideScalar(dist);
    const blocked = solidRay(eye, d, dist, p.collider);
    const sees =
      held !== p &&
      p.dissolving === 0 &&
      dist < TURRET_RANGE &&
      d.dot(fwd) > TURRET_CONE &&
      (!blocked || blocked.timeOfImpact >= dist - 0.4);
    t.alert = sees ? t.alert + h : Math.max(0, t.alert - h);
    t.set(t.alert > 0 ? "alert" : "idle");
    t.tick -= h;
    if (sees && t.alert > 0.5) {
      health -= TURRET_DPS * h;
      sinceHurt = 0;
      if (t.tick <= 0) {
        t.tick = 0.08;
        sfx.turretShot();
      }
    }
  }
  if (sinceHurt > 1) health = Math.min(100, health + 50 * h);
  if (health <= 0) die();
}

/** Laser sights and muzzle tracers, drawn each frame. */
function drawTurrets(): void {
  for (const [p, { laser, tracer }] of lasers) {
    const t = p.turret!;
    laser.visible = !p.gone && !t.dead;
    tracer.visible = laser.visible && t.alert > 0.5 && t.tick > 0.04;
    if (!laser.visible) continue;
    const { eye, fwd } = turretEye(p);
    const hit = solidRay(eye, fwd, 40, p.collider);
    const end = eye.clone().addScaledVector(fwd, hit ? hit.timeOfImpact : 40);
    laser.geometry.attributes.position!.setXYZ(0, eye.x, eye.y, eye.z);
    laser.geometry.attributes.position!.setXYZ(1, end.x, end.y, end.z);
    laser.geometry.attributes.position!.needsUpdate = true;
    if (tracer.visible) {
      const at = player.position.add(new THREE.Vector3().randomDirection().multiplyScalar(0.3));
      tracer.geometry.attributes.position!.setXYZ(0, eye.x, eye.y, eye.z);
      tracer.geometry.attributes.position!.setXYZ(1, at.x, at.y, at.z);
      tracer.geometry.attributes.position!.needsUpdate = true;
    }
  }
}

// --- moving platforms: kinematic, carry whoever stands on them ---------------------------------
// shortcut: 2 m/s with a 1.5 s pause at each end, tuned by eye.
const PLATFORM_SPEED = 2;
const platforms = (L.platforms ?? []).map((d) => {
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(d.a.x, d.a.y, d.a.z),
  );
  world.createCollider(RAPIER.ColliderDesc.cuboid(d.s[0] / 2, d.s[1] / 2, d.s[2] / 2), body);
  const mesh = boxMesh({ p: [0, 0, 0], s: d.s }, metalPlates, true);
  scene.add(mesh);
  return { d, body, mesh, t: 0, dir: 1, wait: 0, pos: d.a.clone() };
});

/** Moves the platforms one step; you ride along if you stand on top. */
function stepPlatforms(h: number): void {
  for (const pl of platforms) {
    if (pl.d.on === "caught" && !caught) continue;
    const prev = pl.pos.clone();
    if (pl.wait > 0) pl.wait -= h;
    else {
      const len = pl.d.a.distanceTo(pl.d.b);
      pl.t = THREE.MathUtils.clamp(pl.t + (pl.dir * PLATFORM_SPEED * h) / len, 0, 1);
      if (pl.t === 0 || pl.t === 1) {
        pl.dir = -pl.dir;
        pl.wait = 1.5;
      }
    }
    pl.pos.lerpVectors(pl.d.a, pl.d.b, pl.t);
    pl.body.setNextKinematicTranslation(pl.pos);
    const p = player.position;
    const [sx, sy, sz] = pl.d.s;
    const top = prev.y + sy / 2;
    if (
      Math.abs(p.x - prev.x) < sx / 2 + 0.2 &&
      Math.abs(p.z - prev.z) < sz / 2 + 0.2 &&
      Math.abs(p.y - player.feet - top) < 0.15
    )
      player.position = p.add(pl.pos.clone().sub(prev));
  }
}

// --- button, door, catcher, exit ---------------------------------------------------------
const buttons = (L.buttons ?? []).map((at) => {
  const b = makeButton();
  b.group.position.copy(at);
  scene.add(b.group);
  return { at, ...b, down: false };
});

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
  catcher.group.position.set(c.p[0] + Math.sign(c.p[0]) * (c.s[0] / 2 - 0.1), c.p[1], c.p[2]);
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
      sfx.catch();
      catcher.ring.color.set(0x3dff8a);
      burst(pellet.pos, pellet.dir.clone().negate(), 0xfff2a8, 60, 0.6);
      pellet = null;
      return;
    }
    pellet.pos.addScaledVector(pellet.dir, Math.max(0, hit.timeOfImpact - PELLET_R));
    pellet.dir.reflect(vec(hit.normal)).normalize();
    sfx.bounce();
  } else {
    const prev = pellet.pos.clone();
    pellet.pos.addScaledVector(pellet.dir, reach);
    const t = travel(prev, pellet.pos);
    if (t) {
      teleport(t.m, pellet.pos, pellet.dir);
      pellet.life = PELLET_LIFE; // going through a portal renews it
    }
  }
  // touching the capsule (a vertical segment, radius 0.3) kills; crouching ducks under it
  const c = player.position;
  const half = player.feet - RADIUS;
  const y = THREE.MathUtils.clamp(pellet.pos.y, c.y - half, c.y + half);
  if (pellet.pos.distanceTo(new THREE.Vector3(c.x, y, c.z)) < PELLET_R + RADIUS) {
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
const hurt = document.getElementById("hurt")!;
const fade = document.getElementById("fade")!;
function die(): void {
  deaths++;
  held = null;
  health = 100;
  sfx.death();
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
  stepProps();
  stepTurrets(STEP);
  stepPlatforms(STEP);

  const prev = player.position;
  const walls = passThrough(prev, player.vel);
  funnel(player.position, player.vel);
  const fall = player.vel.y;
  const wasGrounded = player.grounded;
  player.step(
    STEP,
    complete ? still : input,
    (c) =>
      !walls.has(c.handle) &&
      !grillHandles.has(c.handle) &&
      !(held && c.handle === held.collider.handle),
    world,
  );
  if (player.grounded && !wasGrounded && fall < -6) sfx.land();
  const t = travel(prev, player.position);
  if (t) {
    const pos = player.position;
    const f = player.forward;
    teleport(t.m, pos, player.vel);
    fitInOpening(t.to, pos, player.feet, 0.3);
    sfx.enter();
    player.position = pos;
    player.look(f.applyMatrix3(new THREE.Matrix3().setFromMatrix4(t.m))); // roll dropped: stay upright
    player.grounded = false;
  }
  if (L.gooY !== undefined && player.position.y - player.feet < L.gooY) die();

  // walking through a grill fizzles both your portals
  const nowInGrill = inGrill(player.position, 0.4);
  if (nowInGrill && !playerInGrill) for (const i of [0, 1]) closePortal(i, true);
  playerInGrill = nowInGrill;

  // Buttons: held down by a cube or by you. The door is open while every button is down, or
  // for good once a pellet is caught (unless the catcher drives a platform instead).
  const onButton = (at: THREE.Vector3, p: THREE.Vector3, h: number) =>
    Math.hypot(p.x - at.x, p.z - at.z) < 0.7 && p.y > at.y - 0.2 && p.y < at.y + h;
  for (const b of buttons) {
    const down =
      cubes.some(
        (c) => !c.gone && c.dissolving === 0 && onButton(b.at, vec(c.body.translation()), 0.6),
      ) || onButton(b.at, player.position, 1.2);
    if (down !== b.down) sfx.button(down);
    b.down = down;
    b.set(down);
  }
  const needsCatch = !!L.catcher && !platforms.some((pl) => pl.d.on === "caught");
  const open =
    (buttons.length > 0 || needsCatch) && buttons.every((b) => b.down) && (!needsCatch || caught);
  if (L.door && doorBody) {
    const was = doorRise;
    doorRise = THREE.MathUtils.clamp(doorRise + (open ? 4 : -4) * STEP, 0, 3.1);
    if ((was === 0 && doorRise > 0) || (was === 3.1 && doorRise < 3.1)) sfx.door();
    doorBody.setNextKinematicTranslation({
      x: L.door.p[0],
      y: L.door.p[1] + doorRise,
      z: L.door.p[2],
    });
  }

  const before = props.map((p) => vec(p.body.translation()));
  for (const p of props) {
    if (held !== p && !p.gone) {
      const v = vec(p.body.linvel());
      funnel(before[props.indexOf(p)]!, v);
      p.body.setLinvel(v, true);
    }
    p.ignore = passThrough(before[props.indexOf(p)]!, vec(p.body.linvel()));
  }
  world.step(events, hooks);
  events.clear();
  travelProps(before);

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
    sfx.elevator();
  }
  if (complete) {
    elevT += STEP;
    elevator.close(Math.min(1, elevT / ELEV_CLOSE));
    if (elevT >= ELEV_LEAVE && elevT - STEP < ELEV_LEAVE) {
      markDone(levelNo);
      if (levelNo < LEVELS.length) goTo(levelNo + 1);
      else {
        if (document.pointerLockElement) document.exitPointerLock();
        screen.show("end", `All ${LEVELS.length} chambers done. Thanks for playing.`);
      }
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
  for (const p of props) {
    p.group.position.copy(p.body.translation());
    p.group.quaternion.copy(p.body.rotation());
    p.group.scale.setScalar(p.dissolving > 0 ? 0.4 + 0.6 * (p.dissolving / DISSOLVE_TIME) : 1);
  }
  for (const pl of platforms) pl.mesh.position.copy(pl.pos);
  drawTurrets();
  hurt.style.opacity = String(((100 - Math.max(0, health)) / 100) * 0.7);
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
const goTo = (n: number) => {
  location.search = bot ? `?bot&level=${n}` : `?level=${n}`;
};
let sens = 1;
const screen = menu({
  levels: LEVELS,
  current: levelNo,
  onPlay: () => {
    unlock();
    void canvas.requestPointerLock();
  },
  onSettings: (st) => {
    sens = st.sens;
    camera.fov = st.fov;
    camera.updateProjectionMatrix();
    setVolume(st.volume);
  },
});
if (!bot) screen.show("start");
hud.hidden = bot;

const keys = new Set<string>();
const syncInput = () => {
  input.forward = (keys.has("KeyW") ? 1 : 0) - (keys.has("KeyS") ? 1 : 0);
  input.right = (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0);
  input.jump = keys.has("Space");
  input.crouch = keys.has("ControlLeft") || keys.has("ControlRight") || keys.has("KeyC");
};
addEventListener("keydown", (e) => {
  unlock();
  keys.add(e.code);
  if (e.code === "KeyE" && !e.repeat) use();
  if (e.code === "KeyR") location.reload();
  const digit = /^Digit(\d)$/.exec(e.code);
  const n = digit && (Number(digit[1]) || 10); // 0 is level 10
  if (n && n <= LEVELS.length) goTo(n);
  syncInput();
});
addEventListener("keyup", (e) => {
  keys.delete(e.code);
  syncInput();
});

const canvas = renderer.domElement;
const locked = () => document.pointerLockElement === canvas;
canvas.addEventListener("click", () => {
  unlock();
  if (!locked() && !complete) void canvas.requestPointerLock();
});
document.addEventListener("pointerlockchange", () => {
  hud.hidden = locked() || bot;
  if (!locked() && !bot && !(complete && levelNo === LEVELS.length)) screen.show("pause");
});
canvas.addEventListener("mousedown", (e) => {
  if (locked() && (e.button === 0 || e.button === 2)) firePortal(e.button === 0 ? 0 : 1);
});
canvas.addEventListener("contextmenu", (e) => e.preventDefault());
addEventListener("mousemove", (e) => {
  if (!locked()) return;
  player.yaw -= e.movementX * 0.0022 * sens;
  player.pitch = THREE.MathUtils.clamp(player.pitch - e.movementY * 0.0022 * sens, -1.55, 1.55);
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
  if (!bot && !locked() && !complete) acc = 0; // paused while the menu is open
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
    placeCube(x: number, y: number, z: number, i = 0) {
      cubes[i]!.body.setTranslation({ x, y, z }, true);
      cubes[i]!.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    },
    /** Puts prop `i` (cubes first, then turrets) at a spot, e.g. to drop it on a turret. */
    placeProp(i: number, x: number, y: number, z: number) {
      props[i]!.body.setTranslation({ x, y, z }, true);
      props[i]!.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    },
    state: () => ({
      level: levelNo,
      yaw: player.yaw,
      pos: player.position.toArray(),
      vel: player.vel.toArray(),
      eye: player.eye.toArray(),
      cube: cubes[0] ? vec(cubes[0].body.translation()).toArray() : [0, 0, 0],
      cubes: cubes.map((c) => vec(c.body.translation()).toArray()),
      turrets: props.filter((p) => p.turret).map((p) => !p.gone && !p.turret!.dead),
      health,
      crouching: player.crouching,
      buttons: buttons.map((b) => b.down),
      platforms: platforms.map((pl) => pl.pos.toArray()),
      grounded: player.grounded,
      aim: aimNow()?.point.toArray() ?? null,
      holding: !!held,
      dissolving: cubes.some((c) => c.dissolving > 0),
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
