import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import RAPIER from "@dimforge/rapier3d-compat";
import {
  boxMesh,
  buildLevel,
  inside,
  toMetres,
  vec3,
  type Box,
  type Thing,
  type V3,
} from "./level";
import { LEVELS } from "./levels";
import { EYE, GRAVITY, Player, RADIUS, U, type Input } from "./player";
import { BODY_LAYER, loadBody, type Body } from "./body";
import {
  makeButton,
  makeCube,
  makeDoor,
  makeDropper,
  makeElevator,
  makeEmitter,
  makeGun,
  makePedestal,
  makeRocketTurret,
  makeTurret,
} from "./models";
import { metalPlates, whiteTiles } from "./textures";
import { setVolume, sfx, unlock } from "./sound";
import { markDone, menu } from "./menu";
import { HINT_TEXT, Hints, REPEAT } from "./hints";
import { EyeSmoother } from "./view";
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
const L = toMetres(LEVELS[levelNo - 1]!);
const things = L.things ?? [];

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

const world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 }); // the player applies its own, same value
const hosts = buildLevel(L, scene, world);
const player = new Player(world, vec3(L.spawn));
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
  for (const q of props) q.body.wakeUp(); // a sleeping cube on the new portal must fall in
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
function funnel(pos: THREE.Vector3, vel: THREE.Vector3, steering = false): void {
  if (vel.y > -3 || steering) return; // a player steering keeps control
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
  if (cooldown > 0 || gunLevel === 0 || (i === 1 && gunLevel < 2)) return false; // blue-only device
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
      placed[s.i] = true;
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
  keep: boolean; // the cube you bring all the way (the incinerator wants it)
  caged: boolean; // a turret bolted into a cage: can't be picked up or knocked over
  turret?: { set(s: "idle" | "alert" | "off"): void; alert: number; dead: boolean; tick: number };
};
const DISSOLVE_TIME = 1;
const DROP_H = 1.8; // a dropper hangs this far over its cube's spot
const props: Prop[] = [];
const propOf = new Map<number, Prop>();
function addProp(
  kind: Prop["kind"],
  at: THREE.Vector3,
  { yaw = 0, keep = false, caged = false } = {},
): Prop {
  const m = kind === "cube" ? makeCube(keep ? 0xffb347 : undefined) : makeTurret();
  const mat = "body" in m ? m.body : m.shell;
  const body = world.createRigidBody(
    (caged ? RAPIER.RigidBodyDesc.fixed() : RAPIER.RigidBodyDesc.dynamic())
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
    keep,
    caged,
    ...("set" in m && { turret: { set: m.set, alert: 0, dead: false, tick: 0 } }),
  };
  props.push(p);
  propOf.set(collider.handle, p);
  if (caged) {
    const cage = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(0.7, 1.4, 0.7, 1, 3, 1)),
      new THREE.LineBasicMaterial({ color: 0x2b2f35 }),
    );
    cage.position.set(at.x, at.y + 0.05, at.z);
    scene.add(cage);
  }
  if (p.home && !keep) {
    const dropper = makeDropper();
    dropper.position.copy(at).setY(at.y + DROP_H - 0.3);
    scene.add(dropper);
  }
  return p;
}
for (const t of things)
  if (t.kind === "cube") addProp("cube", vec3(t.p), { keep: !!t.keep });
  else if (t.kind === "turret") addProp("turret", vec3(t.p), { yaw: t.yaw, caged: !!t.caged });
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
  // a held cube squares up to your view (as in Portal), so its face shields you straight on
  if (p.kind === "cube" && best === target)
    p.body.setRotation(
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), player.yaw),
      true,
    );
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
  const ped = hit && pedestals.find((q) => q.handle === hit.collider.handle);
  if (ped) {
    if (ped.left <= 0) sfx.button(true);
    ped.left = ped.t.time;
    ped.tick = 0;
    return;
  }
  const p = hit && propOf.get(hit.collider.handle);
  if (p && p.dissolving === 0 && !p.gone && !p.caged) {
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

// --- turrets: see you inside their cone, fire after a short wake-up; knocked over (a dropped cube,
// a toss, a pellet), they shut down for good. Damage heals after a second out of fire. ---------
// Range 1500 units ("always 1500 in Portal 1", HammerAddons FGD); 120° field of view (editor);
// first shot 0.5 s after spotting and 10 shots/s (HL2 npc_turret_floor.cpp); 9 damage a bullet
// (Portal 2: wiki.portal2.sr, no Portal 1 number found). Health regenerates after 1 s
// (sv_regeneration_wait_time) at 60/s (Portal 2's rate).
const TURRET_RANGE = 1500 * U;
const TURRET_CONE = Math.cos((60 * Math.PI) / 180);
const TURRET_DPS = 90;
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

/** Knocks a turret over toward `dir` (its horizontal part). */
function tip(p: Prop, dir: THREE.Vector3): void {
  if (p.caged) return;
  const away = new THREE.Vector3(dir.x, 0, dir.z).normalize();
  if (away.lengthSq() === 0) away.set(1, 0, 0);
  const axis = new THREE.Vector3(0, 1, 0).cross(away); // spin that tips the top along `away`
  p.body.setAngvel(axis.multiplyScalar(6), true);
  p.body.setLinvel(away.multiplyScalar(1.5), true);
}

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
      tip(p, new THREE.Vector3(-d.x, 0, -d.z));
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
  if (sinceHurt > 1) health = Math.min(100, health + 60 * h);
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

// --- signals: named on/off states, like Source's entity I/O. Buttons, pedestals, triggers,
// catchers, targets and incinerators turn theirs on; doors, movers, launchers and level portals
// act while every id in their `on` list is on. ------------------------------------------------
const signal = new Map<string, boolean>();
const allOn = (ids?: string[]) => !ids || ids.every((id) => signal.get(id) === true);
type Of<K extends Thing["kind"]> = Extract<Thing, { kind: K }>;
const of = <K extends Thing["kind"]>(k: K) => things.filter((t): t is Of<K> => t.kind === k);

// --- movers: platforms, lifts, sliding panels and pistons. Kinematic; they carry whoever stands
// on them and push (or, if `crush`, kill) whoever they run into. A portal on a moving panel
// fizzles. ----------------------------------------------------------------------------------
// 40 units/s unless the level says: the scaffold speed in Valve's wiki tutorial "Creating a
// moving platform"; no source gives Valve's map values. The 1.5 s end pause is our judgement.
// Fixed bodies we move by hand, not kinematic ones: rapier 0.21's character controller can't
// move at all while it touches a kinematic body (stalls at its iteration cap). So whatever
// rests on top (you, cubes) is carried along in stepMovers.
const movers = of("mover").map((d) => {
  const a = vec3(d.a);
  const b = vec3(d.b);
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(a.x, a.y, a.z));
  const half = new THREE.Vector3(...d.s).multiplyScalar(0.5);
  const collider = world.createCollider(RAPIER.ColliderDesc.cuboid(half.x, half.y, half.z), body);
  const host = { center: a.clone(), half, portal: !!d.portal };
  hosts.set(collider.handle, host);
  const mesh = boxMesh({ p: [0, 0, 0], s: d.s }, d.portal ? whiteTiles : metalPlates, true);
  mesh.position.copy(a);
  scene.add(mesh);
  return { d, a, b, body, collider, host, mesh, t: 0, dir: 1, wait: 0, pos: a.clone() };
});

function stepMovers(h: number): void {
  for (const m of movers) {
    const { d } = m;
    const prev = m.pos.clone();
    const len = Math.max(1e-6, m.a.distanceTo(m.b));
    const dt = ((d.speed ?? 40 * U) * h) / len;
    if (d.mode === "hold") {
      const goal = allOn(d.on) ? 1 : 0;
      m.t = goal > m.t ? Math.min(goal, m.t + dt) : Math.max(goal, m.t - dt);
    } else if (allOn(d.on)) {
      if (m.wait > 0) m.wait -= h;
      else {
        m.t = THREE.MathUtils.clamp(m.t + m.dir * dt, 0, 1);
        if (m.t === 0 || m.t === 1) {
          m.dir = -m.dir;
          m.wait = d.pause ?? 1.5;
        }
      }
    }
    m.pos.lerpVectors(m.a, m.b, m.t);
    if (m.pos.equals(prev)) continue;
    const delta = m.pos.clone().sub(prev);
    m.body.setTranslation(m.pos, true);
    for (const q of props) {
      const at = vec(q.body.translation());
      if (q.kind !== "cube" || q.gone || held === q) continue;
      if (
        Math.abs(at.x - prev.x) < d.s[0] / 2 &&
        Math.abs(at.z - prev.z) < d.s[2] / 2 &&
        Math.abs(at.y - prev.y - d.s[1] / 2 - 0.25) < 0.15
      )
        q.body.setTranslation(at.add(delta), true);
    }
    m.host.center.copy(m.pos);
    portals.forEach((p, i) => p.host === m.collider.handle && closePortal(i, true));
    const p = player.position;
    const [sx, sy, sz] = d.s;
    const near = (pad: number, padY: number) =>
      Math.abs(p.x - m.pos.x) < sx / 2 + pad &&
      Math.abs(p.y - m.pos.y) < sy / 2 + padY &&
      Math.abs(p.z - m.pos.z) < sz / 2 + pad;
    const onTop =
      Math.abs(p.x - prev.x) < sx / 2 + 0.2 &&
      Math.abs(p.z - prev.z) < sz / 2 + 0.2 &&
      Math.abs(p.y - player.feet - (prev.y + sy / 2)) < 0.15;
    if (onTop) {
      player.position = p.add(delta);
      riding = true;
    } else if (near(RADIUS - 0.05, player.feet - 0.05)) {
      if (d.crush) die();
      else player.position = p.add(delta); // pushed along
    }
  }
}

// --- doors: rise while their signals are on ---------------------------------------------------
const doors = of("door").map((t) => {
  const v = makeDoor(t.box.s);
  v.group.position.set(...t.box.p);
  scene.add(v.group);
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(...t.box.p)); // see movers
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(...(t.box.s.map((s) => s / 2) as [number, number, number])),
    body,
  );
  return { t, v, body, rise: 0, top: t.box.s[1] * 1.03 };
});

function stepDoors(h: number): void {
  for (const d of doors) {
    const was = d.rise;
    d.rise = THREE.MathUtils.clamp(d.rise + (allOn(d.t.on) ? 4 : -4) * h, 0, d.top);
    if ((was === 0 && d.rise > 0) || (was === d.top && d.rise < d.top)) sfx.door();
    if (d.rise !== was)
      d.body.setTranslation({ x: d.t.box.p[0], y: d.t.box.p[1] + d.rise, z: d.t.box.p[2] }, true);
  }
}

// --- floor buttons, pedestal buttons, triggers ------------------------------------------------
const buttons = of("button").map((t) => {
  const b = makeButton();
  b.group.position.set(...t.p);
  scene.add(b.group);
  // the plate is solid at its pressed height, so a cube rests on it instead of in it
  world.createCollider(
    RAPIER.ColliderDesc.cylinder(0.07, 0.78).setTranslation(t.p[0], t.p[1] + 0.07, t.p[2]),
  );
  return { t, at: vec3(t.p), ...b, down: false };
});

// Portal's pedestal button stays on for a set time and ticks while it does (Portal Wiki,
// "Pedestal Button", from Valve's developer commentary).
const pedestals = of("pedestal").map((t) => {
  const v = makePedestal();
  v.group.position.set(...t.p);
  scene.add(v.group);
  const c = world.createCollider(
    RAPIER.ColliderDesc.cuboid(0.15, 0.5, 0.15).setTranslation(t.p[0], t.p[1] + 0.5, t.p[2]),
  );
  return { t, v, handle: c.handle, left: 0, tick: 0 };
});

const triggers = of("trigger");

function stepSwitches(h: number): void {
  const onButton = (at: THREE.Vector3, p: THREE.Vector3, top: number) =>
    Math.hypot(p.x - at.x, p.z - at.z) < 0.7 && p.y > at.y - 0.2 && p.y < at.y + top;
  for (const b of buttons) {
    const down =
      cubes.some(
        (c) => !c.gone && c.dissolving === 0 && onButton(b.at, vec(c.body.translation()), 0.6),
      ) || onButton(b.at, player.position, player.feet + 0.3);
    if (down !== b.down) sfx.button(down);
    b.down = down;
    b.set(down);
    signal.set(b.t.id, down);
  }
  for (const p of pedestals) {
    if (p.left > 0) {
      p.left -= h;
      p.tick -= h;
      if (p.tick <= 0) {
        p.tick = 1;
        sfx.tick();
      }
      if (p.left <= 0) sfx.button(false);
    }
    signal.set(p.t.id, p.left > 0);
    p.v.set(p.left > 0);
  }
  for (const t of triggers) if (inside(t.box, player.position)) signal.set(t.id, true);
}

// --- level portals: the ones the chamber opens itself (Portal's prop_portal placed by the map,
// turned on and moved by inputs). With `every`, it hops through its spots on a timer. ---------
const levelPortals = of("portal").map((t) => ({ t, at: -2 }));

function openAt(i: number, spot: { p: V3; n: V3 }): void {
  const n = vec3(spot.n);
  const from = vec3(spot.p).addScaledVector(n, 0.3);
  const hit = world.castRayAndGetNormal(
    new RAPIER.Ray(from, n.clone().negate()),
    1,
    true,
    RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
  );
  const host = hit && hosts.get(hit.collider.handle);
  if (!hit || !host) throw new Error(`level portal ${i}: no surface at ${spot.p.join(",")}`);
  const point = from.addScaledVector(n, -hit.timeOfImpact);
  // facing straight at the surface; on a floor, the portal's top points along -z
  const view = Math.abs(n.y) > 0.5 ? new THREE.Vector3(0, -n.y, -0.01) : n.clone().negate();
  const frame = placePortal(point, n, host.center, host.half, view, portals[1 - i]!.frame);
  if (!frame) throw new Error(`level portal ${i}: does not fit at ${spot.p.join(",")}`);
  openPortal(i, frame, hit.collider.handle);
  sfx.open();
}

function stepLevelPortals(): void {
  for (const lp of levelPortals) {
    const { t } = lp;
    const want = !allOn(t.on)
      ? -1
      : t.every
        ? Math.floor(time.value / t.every) % t.spots.length
        : t.seq
          ? Math.min(t.spots.length - 1, t.seq.filter((id) => signal.get(id)).length)
          : 0;
    if (want === lp.at) continue;
    lp.at = want;
    if (want < 0) closePortal(t.color, true);
    else openAt(t.color, t.spots[want]!);
  }
}

// --- the portal device on its pedestal: walk up to it to pick it up ---------------------------
let gunLevel: 0 | 1 | 2 = L.gun ?? 2;
const gunPickups = of("gun").map((t) => {
  const stand = makePedestal().group;
  stand.position.set(...t.p);
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(0.15, 0.5, 0.15).setTranslation(t.p[0], t.p[1] + 0.5, t.p[2]),
  );
  const g = makeGun().group;
  g.scale.setScalar(0.8);
  g.position.set(t.p[0], t.p[1] + 1.15, t.p[2]);
  scene.add(stand, g);
  return { t, g, taken: false };
});

function stepGunPickups(): void {
  for (const k of gunPickups) {
    if (k.taken || player.position.distanceTo(vec3(k.t.p).setY(k.t.p[1] + 0.7)) > 1.2) continue;
    k.taken = true;
    k.g.visible = false;
    gunLevel = Math.max(gunLevel, k.t.gives) as 1 | 2;
    sfx.gun();
    // testchmb_a_01 / _07: the colour you just got, 0.5 s (blue) or 1.5 s (orange) after pickup
    const c = k.t.gives - 1;
    hints.add(c ? "orange" : "blue", c ? 1.5 : 0.5, REPEAT, () => placed[c]!);
  }
  for (const k of gunPickups) if (!k.taken) k.g.rotation.y += STEP * 1.5;
}

// --- on-screen key hints (hints.ts): timed ones, and ones you walk into ---------------------
const placed = [false, false]; // has the player placed this colour yet
const keyhint = document.getElementById("keyhint")!;
const hints = new Hints((h) => {
  keyhint.classList.remove("on");
  if (!h) return;
  const [key, text] = HINT_TEXT[h];
  keyhint.innerHTML = `<kbd>${key}</kbd>${text}`;
  void keyhint.offsetWidth; // restart the flash
  keyhint.classList.add("on");
});
const tipZones = (L.tips ?? []).filter((t) => {
  if (t.box) return true;
  hints.add(t.hint, t.after ?? 0);
  return false;
});
const tipsLeft = new Set(tipZones);
let switchTip = 0;
function stepTips(): void {
  hints.step(STEP);
  switchTip = Math.max(0, switchTip - STEP);
  for (const t of tipZones) {
    if (!inside(t.box!, player.position)) continue;
    if (t.hint === "switch") {
      // a trigger_multiple with wait 5: again every 5 s while you stand there
      if (switchTip === 0) {
        hints.add("switch");
        switchTip = 5;
      }
      continue;
    }
    if (!tipsLeft.has(t) || (t.hint === "drop" && !held)) continue;
    tipsLeft.delete(t);
    if (t.hint === "use") hints.add("use", 0, REPEAT, () => !!held);
    else if (t.hint === "drop") hints.add("drop", 0, 0, () => !held);
    else hints.add(t.hint);
  }
}

// --- incinerators: anything that falls in burns; the kept cube burning turns the signal on ----
const incinerators = of("incinerator").map((t) => {
  const glowBox = boxMesh(
    { p: t.box.p, s: [t.box.s[0], 0.05, t.box.s[2]] },
    new THREE.MeshBasicMaterial({ color: 0xff6a1a }),
  );
  glowBox.position.y = t.box.p[1] - t.box.s[1] / 2 + 0.03;
  scene.add(glowBox);
  return t;
});

function stepIncinerators(): void {
  for (const t of incinerators) {
    for (const p of props) {
      if (p.gone || !inside(t.box, vec(p.body.translation()))) continue;
      if (p.keep) signal.set(t.id, true);
      p.home = null; // burnt for good
      sfx.burn();
      burst(vec(p.body.translation()), new THREE.Vector3(0, 1, 0), 0xff6a1a, 80, 0.8);
      lose(p);
    }
    if (inside(t.box, player.position)) die();
  }
}

// --- rocket turrets: track you, lock on, fire a rocket that flies through portals and
// explodes. A rocket that hits glass (a target) breaks it. -----------------------------------
// Lock-on 1.5 s, cooldown 4 s, speed 450 units/s, lifetime 20 s: HammerAddons' npc_rocket_turret
// FGD (Portal 2 Community Edition matched the lock-on to Portal 1). A direct hit is deadly
// (Combine OverWiki); the blast radius and turn rate are our judgement.
const ROCKET_TURN = 1.2; // rad/s
const ROCKET_LOCK = 1.5;
const ROCKET_COOL = 4;
const ROCKET_SPEED = 450 * U;
const ROCKET_LIFE = 20;
const ROCKET_BLAST = 1.5; // m
const ROCKET_DAMAGE = 100;
const rocketTurrets = of("rocket").map((t) => {
  const v = makeRocketTurret();
  v.group.position.set(...t.p);
  scene.add(v.group);
  const at = vec3(t.p);
  const aim = vec3(L.spawn).sub(at).normalize();
  return { v, at, aim, lock: 0, cool: 1, tick: 0 };
});
const rocketGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.4, 10).rotateX(Math.PI / 2);
const rocketMat = new THREE.MeshBasicMaterial({ color: 0xffd36b });
const rockets: { pos: THREE.Vector3; dir: THREE.Vector3; life: number; mesh: THREE.Mesh }[] = [];

const targets = of("target").map((t) => {
  const mesh = boxMesh(
    t.box,
    new THREE.MeshStandardMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.35 }),
  );
  scene.add(mesh);
  const c = world.createCollider(
    RAPIER.ColliderDesc.cuboid(
      ...(t.box.s.map((s) => s / 2) as [number, number, number]),
    ).setTranslation(...t.box.p),
  );
  return { t, mesh, c, broken: false };
});

function explode(at: THREE.Vector3): void {
  sfx.boom();
  burst(at, new THREE.Vector3(0, 1, 0), 0xffa040, 120, 0.8);
  const d = player.position.distanceTo(at);
  if (d < ROCKET_BLAST) {
    health -= ROCKET_DAMAGE * (1 - d / ROCKET_BLAST);
    sinceHurt = 0;
  }
}

function stepRockets(h: number): void {
  for (const r of rocketTurrets) {
    const to = player.eye.sub(r.at);
    const dist = to.length();
    to.divideScalar(dist);
    const hit = solidRay(r.at.clone().addScaledVector(to, 0.6), to, dist, player.collider);
    const sees = !hit || hit.timeOfImpact >= dist - 1;
    if (sees) {
      // turn toward you at a limited rate
      const angle = r.aim.angleTo(to);
      const k = Math.min(1, (ROCKET_TURN * h) / Math.max(angle, 1e-6));
      r.aim.lerp(to, k).normalize();
      r.lock = angle < 0.05 ? r.lock + h : Math.max(0, r.lock - h);
    } else r.lock = Math.max(0, r.lock - h);
    r.cool -= h;
    r.tick -= h;
    if (r.lock > 0 && r.tick <= 0) {
      r.tick = 0.25;
      sfx.lock();
    }
    r.v.set(r.cool > ROCKET_COOL - 0.5 ? "fire" : r.lock > 0 ? "locking" : "idle");
    r.v.head.lookAt(r.at.clone().add(r.aim));
    if (r.lock >= ROCKET_LOCK && r.cool <= 0) {
      r.lock = 0;
      r.cool = ROCKET_COOL;
      sfx.rocket();
      const mesh = new THREE.Mesh(rocketGeo, rocketMat);
      scene.add(mesh);
      rockets.push({
        pos: r.at.clone().addScaledVector(r.aim, 0.7),
        dir: r.aim.clone(),
        life: ROCKET_LIFE,
        mesh,
      });
    }
  }
  for (const m of rockets.slice()) {
    m.life -= h;
    const skip = passThrough(m.pos);
    const reach = ROCKET_SPEED * h;
    const hit = world.castRay(
      new RAPIER.Ray(m.pos, m.dir),
      reach + 0.2,
      true,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      undefined,
      undefined,
      undefined,
      (c) => !skip.has(c.handle),
    );
    const c = player.position;
    const half = player.feet - RADIUS;
    const y = THREE.MathUtils.clamp(m.pos.y, c.y - half, c.y + half);
    const touchesYou = m.pos.distanceTo(new THREE.Vector3(c.x, y, c.z)) < RADIUS + 0.15;
    if (hit || touchesYou || m.life <= 0) {
      if (hit) m.pos.addScaledVector(m.dir, hit.timeOfImpact);
      const glass = hit && targets.find((g) => g.c.handle === hit.collider.handle);
      if (glass && !glass.broken) {
        glass.broken = true;
        signal.set(glass.t.id, true);
        world.removeCollider(glass.c, false);
        glass.mesh.visible = false;
        sfx.glass();
      }
      explode(m.pos);
      rockets.splice(rockets.indexOf(m), 1);
      scene.remove(m.mesh);
      continue;
    }
    const prev = m.pos.clone();
    m.pos.addScaledVector(m.dir, reach);
    const t = travel(prev, m.pos);
    if (t) teleport(t.m, m.pos, m.dir);
    m.mesh.position.copy(m.pos);
    m.mesh.lookAt(m.pos.clone().add(m.dir));
  }
}

// --- energy pellets: each launcher keeps one pellet in flight. It bounces, kills on touch,
// knocks turrets over, lives a few seconds unless it goes through a portal (which renews it),
// and turns a catcher on for good when it reaches one. ----------------------------------------
// Valve's Portal.fgd: BallLifetime 12 s, MinLifeAfterPortal 6 s. Radius 12 units (the editor
// clamp's max, used in Valve's launcher tutorial). Speed 200 units/s: no source gives Valve's
// map values; the editor default is 150 and Valve's wiki tutorial uses 200 (200-400 workable).
const PELLET_SPEED = 200 * U;
const PELLET_LIFE = 12;
const PELLET_RENEW = 6;
const PELLET_R = 12 * U;
const catchers = of("catcher").map((t) => {
  const v = makeEmitter(0xff7a1a);
  const dir = vec3(t.dir);
  v.group.position.set(...t.p);
  v.group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  scene.add(v.group);
  // the drawn disc: 1.2 m across, standing 0.17 m off its surface
  const c = world.createCollider(
    RAPIER.ColliderDesc.cuboid(0.45, 0.17, 0.45)
      .setTranslation(...t.p)
      .setRotation(v.group.quaternion),
  );
  return { t, v, handle: c.handle };
});

type Pellet = { pos: THREE.Vector3; dir: THREE.Vector3; life: number; mesh: THREE.Mesh };
const launchers = of("launcher").map((t) => {
  const housing = makeEmitter(0xffd36b).group;
  const dir = vec3(t.dir);
  housing.position.set(...t.p).addScaledVector(dir, -0.05);
  housing.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  scene.add(housing);
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(PELLET_R, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xfff2a8 }),
  );
  mesh.add(new THREE.PointLight(0xffd36b, 3, 4));
  mesh.visible = false;
  scene.add(mesh);
  return { t, at: vec3(t.p), dir, mesh, pellet: null as Pellet | null, relaunch: 0.5, done: false };
});

function stepPellets(h: number): void {
  for (const l of launchers) {
    if (l.done || !allOn(l.t.on)) continue;
    if (!l.pellet) {
      l.relaunch -= h;
      if (l.relaunch > 0) continue;
      l.pellet = {
        pos: l.at.clone().addScaledVector(l.dir, 0.5),
        dir: l.dir.clone(),
        life: PELLET_LIFE,
        mesh: l.mesh,
      };
    }
    const pl = l.pellet;
    pl.life -= h;
    if (pl.life <= 0) {
      popPellet(l, 1.5);
      continue;
    }
    const skip = passThrough(pl.pos);
    const reach = PELLET_SPEED * h;
    const hit = world.castRayAndGetNormal(
      new RAPIER.Ray(pl.pos, pl.dir),
      reach + PELLET_R,
      true,
      undefined,
      undefined,
      player.collider,
      undefined,
      (c) => !skip.has(c.handle) && !grillHandles.has(c.handle),
    );
    if (hit) {
      const catcher = catchers.find((c) => c.handle === hit.collider.handle);
      if (catcher) {
        signal.set(catcher.t.id, true);
        sfx.catch();
        catcher.v.ring.color.set(0x3dff8a);
        burst(pl.pos, pl.dir.clone().negate(), 0xfff2a8, 60, 0.6);
        l.pellet = null;
        l.done = true; // the launcher stops once its catcher is fed
        continue;
      }
      const turret = propOf.get(hit.collider.handle);
      if (turret?.turret && !turret.turret.dead) tip(turret, pl.dir); // Portal Wiki: knocks it over
      pl.pos.addScaledVector(pl.dir, Math.max(0, hit.timeOfImpact - PELLET_R));
      pl.dir.reflect(vec(hit.normal)).normalize();
      sfx.bounce();
    } else {
      const prev = pl.pos.clone();
      pl.pos.addScaledVector(pl.dir, reach);
      const t = travel(prev, pl.pos);
      if (t) {
        teleport(t.m, pl.pos, pl.dir);
        pl.life = Math.max(pl.life, PELLET_RENEW); // minlifeafterportal
      }
    }
    // touching the capsule (a vertical segment) kills; crouching ducks under it
    const c = player.position;
    const half = player.feet - RADIUS;
    const y = THREE.MathUtils.clamp(pl.pos.y, c.y - half, c.y + half);
    if (pl.pos.distanceTo(new THREE.Vector3(c.x, y, c.z)) < PELLET_R + RADIUS) {
      popPellet(l, 1);
      die();
    }
  }
}

function popPellet(l: (typeof launchers)[number], wait: number): void {
  if (!l.pellet) return;
  burst(l.pellet.pos, new THREE.Vector3(0, 1, 0), 0xfff2a8, 50, 0.5);
  l.pellet = null;
  l.relaunch = wait;
}

// Like Portal's chamberlock: an elevator at the end; step in, it shuts, the next level loads.
const ELEV_R = Math.min(L.exit.s[0], L.exit.s[2]) / 2 - 0.1;
const exitAt = new THREE.Vector3(L.exit.p[0], L.exit.p[1] - L.exit.s[1] / 2, L.exit.p[2]);
const elevator = makeElevator(ELEV_R);
elevator.group.position.copy(exitAt);
const toSpawn = vec3(L.spawn).sub(exitAt); // the open side faces the way you came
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
  player.position = vec3(L.spawn);
  snapView();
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
  remember();
  time.value += STEP;
  stepShots(STEP);
  stepBursts(STEP);
  for (const p of portals) p.age += STEP;
  stepProps();
  stepTurrets(STEP);
  stepSwitches(STEP);
  stepMovers(STEP);
  stepDoors(STEP);
  stepRockets(STEP);
  stepGunPickups();
  stepTips();

  const prev = player.position;
  const walls = passThrough(prev, player.vel);
  funnel(player.position, player.vel, input.forward !== 0 || input.right !== 0);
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
    snapView();
    player.look(f.applyMatrix3(new THREE.Matrix3().setFromMatrix4(t.m))); // roll dropped: stay upright
    player.grounded = false;
  }
  // goo kills on touch, unless you're going into a portal mouth (feet dip before you teleport)
  const inMouth = passThrough(player.position).size > 0;
  if (L.gooY !== undefined && !inMouth && player.position.y - player.feet < L.gooY) die();

  // walking through a grill fizzles both your portals
  const nowInGrill = inGrill(player.position, 0.4);
  // (only yours: a portal the chamber placed stays, it would never reopen)
  if (nowInGrill && !playerInGrill)
    for (const i of [0, 1]) if (!levelPortals.some((lp) => lp.t.color === i)) closePortal(i, true);
  playerInGrill = nowInGrill;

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
  stepLevelPortals(); // after world.step: rapier's ray queries only see colliders once stepped
  travelProps(before);

  stepIncinerators();
  stepPellets(STEP);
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

// --- drawing between physics steps (fixed-timestep interpolation: Godot "Physics interpolation",
// Fiedler "Fix Your Timestep"): each step keeps the previous state, each frame draws a blend of it
// and the current one, `alpha` of the way through the step. Teleports skip the blend.
const was = {
  player: new THREE.Vector3(),
  props: [] as { p: THREE.Vector3; q: THREE.Quaternion }[],
  movers: [] as THREE.Vector3[],
  doors: [] as number[],
};
let riding = false; // stood on a moving platform this step (no stair smoothing then)
const eyeSmooth = new EyeSmoother();
function remember(): void {
  was.player.copy(player.position);
  was.props = props.map((p) => ({ p: vec(p.body.translation()), q: quat(p.body.rotation()) }));
  was.movers = movers.map((m) => m.pos.clone());
  was.doors = doors.map((d) => d.rise);
  riding = false;
}
function snapView(): void {
  was.player.copy(player.position);
  eyeSmooth.snap();
}
const quat = (r: { x: number; y: number; z: number; w: number }) =>
  new THREE.Quaternion(r.x, r.y, r.z, r.w);

function render(alpha = 1, dt = 0): void {
  const pos = was.player.clone().lerp(player.position, alpha);
  pos.y += player.eye.y - player.position.y; // eye height, standing or crouched
  pos.y = eyeSmooth.update(pos.y, dt, {
    crouching: player.crouching,
    grounded: player.grounded,
    still: !riding,
  });
  camera.position.copy(pos);
  camera.rotation.set(player.pitch, player.yaw, 0, "YXZ");
  camera.updateMatrixWorld();
  props.forEach((p, i) => {
    const now = vec(p.body.translation());
    const w = was.props[i];
    // a prop that jumped (portal, dropper) is drawn where it is
    const blend = w && w.p.distanceTo(now) < 1 ? alpha : 1;
    p.group.position.copy(w && blend < 1 ? w.p.clone().lerp(now, blend) : now);
    p.group.quaternion.copy(
      w && blend < 1 ? w.q.clone().slerp(quat(p.body.rotation()), blend) : p.body.rotation(),
    );
    p.group.scale.setScalar(p.dissolving > 0 ? 0.4 + 0.6 * (p.dissolving / DISSOLVE_TIME) : 1);
  });
  movers.forEach((m, i) =>
    m.mesh.position.copy(was.movers[i] ? was.movers[i].clone().lerp(m.pos, alpha) : m.pos),
  );
  drawTurrets();
  hurt.style.opacity = String(((100 - Math.max(0, health)) / 100) * 0.7);
  doors.forEach((d, i) => {
    d.v.group.position.y =
      d.t.box.p[1] + THREE.MathUtils.lerp(was.doors[i] ?? d.rise, d.rise, alpha);
    d.v.set(d.rise > 0.05);
  });
  for (const l of launchers) {
    l.mesh.visible = !!l.pellet;
    if (l.pellet) l.mesh.position.copy(l.pellet.pos);
  }
  gun.group.visible = gunLevel > 0;

  // Portal 1's reticle: a half fills when that colour would open where you aim; the small
  // oval marks the colour fired last.
  const aim = aimNow();
  for (const i of [0, 1])
    reticle.classList.toggle(`can${i}`, gunLevel > i && !!aim && aimPortal(i, aim) !== null);
  reticle.hidden = gunLevel === 0;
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
let drawn = last;
let acc = 0;
renderer.setAnimationLoop((now) => {
  acc += Math.min((now - last) / 1000, 0.1);
  last = now;
  if (!bot && !locked() && !complete) acc = 0; // paused while the menu is open
  const dt = Math.min((now - drawn) / 1000, 0.1);
  drawn = now;
  if (!bot) for (; acc >= STEP; acc -= STEP) step();
  render(bot ? 1 : acc / STEP, dt);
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
    cam: () => camera.position.toArray(), // where the frame was drawn from
    placeEye(x: number, y: number, z: number) {
      player.position = new THREE.Vector3(x, y - EYE, z);
      snapView();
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
      signals: Object.fromEntries(signal),
      movers: movers.map((m) => m.pos.toArray()),
      doors: doors.map((d) => d.rise >= d.top * 0.8),
      gun: gunLevel,
      hint: hints.current,
      rockets: rockets.length,
      grounded: player.grounded,
      aim: aimNow()?.point.toArray() ?? null,
      holding: !!held,
      dissolving: cubes.some((c) => c.dissolving > 0),
      doorOpen: doors.length > 0 && doors.every((d) => d.rise >= d.top * 0.8),
      complete,
      body: !!body,
      deaths,
      caught: catchers.some((c) => signal.get(c.t.id)),
      pellets: launchers.map((l) => l.pellet?.pos.toArray() ?? null),
      portals: portals.map((p) => p.frame?.center.toArray() ?? null),
      shots: shots.length,
      bursts: bursts.length,
      reticle: [0, 1].map((i) => reticle.classList.contains(`can${i}`)),
    }),
  },
});
