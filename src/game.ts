import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";
import { cables } from "./cables";
import { makeDecor } from "./decor";
import { boxMesh, buildLevel } from "./build";
import { inside, toMetres, vec3, type Box, type Thing, type V3 } from "./level";
import { LEVELS } from "./levels";
import { EYE, GRAVITY, Player, RADIUS, U, type Input } from "./player";
import { BODY_LAYER, PACE, gait, loadBody, type Body } from "./body";
import { time } from "./models";
import { REACH, STYLES } from "./style";
import type { Style } from "./settings";
import { makeFire } from "./fire";
import { ball, makeFx, recoil } from "./fx";
import { makePool } from "./pool";
import { softDot } from "./textures";
import { listen, sfx } from "./sound";
import { Hints, REPEAT, type Hint } from "./hints";
import { EyeSmoother, spline } from "./view";
import {
  makeFrame,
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

// One level being played: physics, puzzle logic and drawing. main.ts owns the page around it
// (input, menus, voice) and swaps one game for the next without a page load.

export const STEP = 1 / 120;

/** What the page wants to hear about. */
export type Events = {
  hint(h: Hint | null): void; // key hint to show
  signal(id: string): void; // a switch, catcher... came on for the first time
  died(): void;
  portal(i: number): void; // the player opened a door
  flung(): void; // out of a door at high speed
  leaving(): void; // stepped into the lift
  done(): void; // the lift has left
};

/** Settings that change how the world is drawn; main.ts keeps them up to date. */
export const look = {
  fov: 75,
  motion: true, // view bob, landing dip, speed zoom
  depth: 4, // how many doors-in-doors are drawn
  colors: [0x2f8cff, 0xff8a1f] as [number, number],
  style: "classic" as Style, // read when a level is made
};

export type Game = ReturnType<typeof createGame>;

const vec = (v: RAPIER.Vector) => new THREE.Vector3(v.x, v.y, v.z);

// --- shared between levels: they never change, so the next level reuses them ----------------
const gunScene = new THREE.Scene();
const gunCam = new THREE.PerspectiveCamera(60, 1, 0.01, 10);
const flare = ball(0xffffff, 0.5); // the flash at the muzzle
gunScene.add(flare);
/** The device in your hands, one per style. */
const guns = new Map<Style, ReturnType<(typeof STYLES)[Style]["props"]["makeGun"]>>();
function gunOf(style: Style) {
  let gun = guns.get(style);
  if (!gun) {
    guns.set(style, (gun = STYLES[style].props.makeGun()));
    gun.group.scale.setScalar(0.55);
    gunScene.add(gun.group);
  }
  for (const [s, g] of guns) g.group.visible = s === style;
  return gun;
}
const portalGeo = new THREE.PlaneGeometry(PORTAL_W * REACH, PORTAL_H * REACH);
const size = new THREE.Vector2(1, 1);
const portalTargets = [0, 1].map(() =>
  [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 })),
);
/** The room as the deadly pool mirrors it: half the size is plenty, the ripples break it up. */
const poolTarget = new THREE.WebGLRenderTarget(1, 1, {
  type: THREE.HalfFloatType,
  minFilter: THREE.LinearMipmapLinearFilter, // it is read blurred
  generateMipmaps: true,
});
const camera = new THREE.PerspectiveCamera(75, 1, 0.01, 200);
camera.matrixAutoUpdate = false;
const portalCam = camera.clone();
portalCam.layers.enable(BODY_LAYER); // you see your own body only through doors
portalCam.matrixWorldAutoUpdate = false;
const bodyReady = loadBody();

/** The field of view (degrees, up and down) that shows `deg` across: for a phone held upright. */
const toFit = (deg: number) =>
  2 *
  Math.atan(Math.tan((deg / 2) * THREE.MathUtils.DEG2RAD) * (size.y / size.x)) *
  THREE.MathUtils.RAD2DEG;

/** Fits every target to the drawing size; `samples` 0 or 4 (edge smoothing). */
export function resize(w: number, h: number, samples: number): void {
  size.set(w, h);
  camera.aspect = gunCam.aspect = w / h;
  gunCam.fov = Math.max(60, toFit(58));
  gunCam.updateProjectionMatrix();
  for (const rt of portalTargets.flat()) {
    if (rt.samples !== samples) {
      rt.dispose();
      rt.samples = samples;
    }
    rt.setSize(w, h);
  }
  poolTarget.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
}

export function createGame(
  levelNo: number,
  {
    environment,
    lightMap,
    on,
  }: { environment: THREE.Texture; lightMap: THREE.Texture; on: Events },
) {
  const L = toMetres(LEVELS[levelNo - 1]!);
  const { style } = look;
  const kit = STYLES[style];
  const { props: make } = kit;
  const gun = gunOf(style);
  const things = L.things ?? [];
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(kit.background);
  scene.environment = environment;
  scene.environmentIntensity = 0.75;
  gunScene.environment = environment;
  gunScene.environmentIntensity = 0.8;
  time.value = 0;

  const world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 }); // the player applies its own, same value
  const hosts = buildLevel(L, scene, world, lightMap, style);
  const player = new Player(world, vec3(L.spawn));
  player.yaw = L.yaw;
  player.pitch = 0;

  // A fixed set of lamps that are always there, dark when unused: the number of lights is
  // compiled into every shader, so lights that come and go would stall the frame.
  const glow = [0, 1, 2].map(() => {
    const l = new THREE.PointLight(0xffffff, 0, 5, 1.6);
    scene.add(l);
    return l;
  });

  const fx = makeFx(scene);

  // --- portals ------------------------------------------------------------------------------------
  type Portal = {
    frame: Frame | null;
    host: number;
    rim: RAPIER.Collider[];
    mesh: THREE.Mesh;
    ghost: THREE.Mesh; // its outline, faint through walls, so you never lose a door
    rts: THREE.WebGLRenderTarget[]; // two, so a recursive view can read one while drawing the other
    age: number; // seconds since it opened, drives the opening animation
  };
  const rimHandles = new Set<number>();
  const portals: Portal[] = look.colors.map((color, i) => {
    const rts = portalTargets[i]!;
    const uniforms = {
      map: { value: rts[0]!.texture },
      res: { value: size },
      color: { value: new THREE.Color(color) },
      open: { value: 0 },
      age: { value: 0 },
      grown: { value: new THREE.Vector2(1, 1) },
      ghost: { value: 0 },
      time,
    };
    const material = (ghost: boolean) =>
      new THREE.ShaderMaterial({
        uniforms: { ...uniforms, ghost: { value: ghost ? 1 : 0 } },
        transparent: true,
        depthTest: !ghost,
        depthWrite: !ghost,
        vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        // Screen-space lookup: the render target was drawn from a camera matching ours.
        fragmentShader: /* glsl */ `
        uniform sampler2D map; uniform vec2 res; uniform vec3 color; uniform vec2 grown; uniform float open, time, ghost, age;
        varying vec2 vUv;
        ${kit.portal}
        void main() {
          gl_FragColor = look((vUv * 2.0 - 1.0) * ${REACH.toFixed(2)});
          if (gl_FragColor.a < 0.02) discard;
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      });
    const mesh = new THREE.Mesh(portalGeo, material(false));
    const ghost = new THREE.Mesh(portalGeo, material(true));
    mesh.renderOrder = 1; // after the walls, before glass and sparks
    ghost.renderOrder = 5;
    for (const m of [mesh, ghost]) {
      m.visible = false;
      m.matrixAutoUpdate = false;
      scene.add(m);
    }
    return { frame: null, host: -1, rim: [], mesh, ghost, rts, age: 0 };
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
    if (fizzle && p.frame) {
      fx.sparks(p.frame.center, p.frame.normal, look.colors[i]!, 140, 0.8);
      fx.flash(p.frame.center, look.colors[i]!, 2.6, 0.35);
      sfx.fizzle(p.frame.center);
    }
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

  type Aim = { point: THREE.Vector3; normal: THREE.Vector3; handle: number; view: THREE.Vector3 };
  type Shot = {
    i: number;
    from: THREE.Vector3;
    to: THREE.Vector3;
    aim: Aim | null;
    t: number;
    ball: ReturnType<typeof fx.shot>;
  };
  const shots: Shot[] = [];
  let cooldown = 0;
  let lastFired = -1;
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
    sinceShot = 0;
    const aim = aimNow();
    const turn = new THREE.Euler(player.pitch, player.yaw, 0, "YXZ");
    const from = player.eye.add(new THREE.Vector3(0.2, -0.15, -0.3).applyEuler(turn)); // the muzzle
    const to = aim?.point ?? player.eye.addScaledVector(player.forward, 100);
    shots.push({ i, from, to, aim, t: 0, ball: fx.shot(from, look.colors[i]!) });
    return !!aim && aimPortal(i, aim) !== null;
  }

  function stepShots(h: number): void {
    cooldown = Math.max(0, cooldown - h);
    for (const s of shots.slice()) {
      s.t += SHOT_SPEED * h;
      const dist = s.from.distanceTo(s.to);
      s.ball.move(s.from.clone().lerp(s.to, Math.min(1, s.t / dist)));
      if (s.t < dist) continue;
      shots.splice(shots.indexOf(s), 1);
      s.ball.land();
      if (!s.aim) continue;
      const frame = aimPortal(s.i, s.aim);
      if (frame) {
        openPortal(s.i, frame, s.aim.handle);
        fx.splash(frame.center, frame.normal, look.colors[s.i]!);
        placed[s.i] = true;
        sfx.open(s.i, frame.center);
        on.portal(s.i);
      } else {
        fx.sparks(s.aim.point, s.aim.normal, look.colors[s.i]!, 70, 0.55);
        fx.flash(s.aim.point, look.colors[s.i]!, 1.1, 0.25);
        sfx.bad(s.aim.point);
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
    uniform float time; varying vec2 vUv; varying vec3 vPos;
    ${kit.grill}
    void main() {
      float edge = smoothstep(0.0, 0.03, vUv.x) * smoothstep(1.0, 0.97, vUv.x);
      gl_FragColor = vec4(grill(vPos.xy, vUv) * edge, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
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
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(thinX ? g.s[2] : g.s[0], g.s[1]),
      grillMat,
    );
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

  // --- the deadly pool: touch it and you start again ------------------------------------------------
  const pool = L.gooY === undefined ? null : makePool(L, kit.pool, time, size);
  if (pool) scene.add(pool.mesh);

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
    const m = kind === "cube" ? make.makeCube(keep) : make.makeTurret();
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
        new THREE.LineBasicMaterial({ color: kit.line }),
      );
      cage.position.set(at.x, at.y + 0.05, at.z);
      scene.add(cage);
    }
    if (p.home && !keep) {
      const dropper = make.makeDropper();
      dropper.position.copy(at).setY(at.y + DROP_H - 0.3);
      scene.add(dropper);
    }
    return p;
  }
  for (const t of things)
    if (t.kind === "cube") addProp("cube", vec3(t.p), { keep: !!t.keep });
    else if (t.kind === "turret") addProp("turret", vec3(t.p), { yaw: t.yaw, caged: !!t.caged });
  const cubes = props.filter((p) => p.kind === "cube");

  // --- furniture ------------------------------------------------------------------------------------
  const decor = things.flatMap((t) => {
    if (t.kind !== "decor") return [];
    const d = makeDecor(t.what, style);
    d.group.position.set(...t.p);
    d.group.rotation.y = t.yaw ?? 0;
    scene.add(d.group);
    if (d.solid) {
      const [w, h, deep] = d.solid;
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(w / 2, h / 2, deep / 2)
          .setTranslation(t.p[0], t.p[1] + h / 2, t.p[2])
          .setRotation(d.group.quaternion),
      );
    }
    return [d];
  });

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
      sfx.drop(p.home);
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
        if (Math.random() < 0.3) fx.sparks(at, new THREE.Vector3(0, 1, 0), 0xffaa55, 4, 0.4);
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
        sfx.fizzle(at);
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

  /** The switch or prop in reach where you look. A thin ball, not a ray: near misses count. */
  function reachable(): Prop | (typeof pedestals)[number] | null {
    const ray = new RAPIER.Ray(player.eye, player.forward);
    const usable = (c: RAPIER.Collider) => !grillHandles.has(c.handle) && !rimHandles.has(c.handle);
    const find = (handle?: number) => {
      const ped = pedestals.find((q) => q.handle === handle);
      if (ped) return ped;
      const p = handle === undefined ? undefined : propOf.get(handle);
      return p && p.dissolving === 0 && !p.gone && !p.caged ? p : null;
    };
    const hit = world.castRay(
      ray,
      2.5,
      true,
      undefined,
      undefined,
      player.collider,
      undefined,
      usable,
    );
    const direct = find(hit?.collider.handle);
    if (direct) return direct;
    const near = world.castShape(
      ray.origin,
      { x: 0, y: 0, z: 0, w: 1 },
      ray.dir,
      new RAPIER.Ball(0.18),
      0,
      2.3,
      true,
      undefined,
      undefined,
      player.collider,
      undefined,
      (c) => usable(c) && find(c.handle) !== null,
    );
    const got = near && find(near.collider.handle);
    // not through a wall
    return got && (!hit || hit.timeOfImpact > near.time_of_impact - 0.05) ? got : null;
  }

  function use(): void {
    if (held) {
      held = null;
      sfx.drop();
      return;
    }
    const t = reachable();
    if (!t) return;
    if ("v" in t) {
      sfx.button(true, vec3(t.t.p));
      t.left = t.t.time;
      t.tick = 0;
      t.v.press();
      return;
    }
    held = t;
    sfx.pickup();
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
  const laserMat = new THREE.LineBasicMaterial({
    color: 0xff2a1a,
    transparent: true,
    opacity: 0.7,
  });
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
        sfx.turretOff(at);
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
          sfx.turretShot(eye);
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
  const seen = new Set<string>();
  function setSignal(id: string, v: boolean): void {
    signal.set(id, v);
    if (!v || seen.has(id)) return;
    seen.add(id);
    on.signal(id);
  }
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
  /** A line of light around a platform, so its edge reads from afar. */
  const trimMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(...kit.trim) });
  function moverTrim([x, y, z]: V3): THREE.Group {
    const g = new THREE.Group();
    for (const s of [-1, 1]) {
      g.add(
        boxMesh({ p: [0, y / 2 - 0.02, (s * z) / 2], s: [x + 0.03, 0.03, 0.03] }, trimMat),
        boxMesh({ p: [(s * x) / 2, y / 2 - 0.02, 0], s: [0.03, 0.03, z + 0.03] }, trimMat),
      );
    }
    return g;
  }
  const movers = of("mover").map((d) => {
    const a = vec3(d.a);
    const b = vec3(d.b);
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(a.x, a.y, a.z));
    const half = new THREE.Vector3(...d.s).multiplyScalar(0.5);
    const collider = world.createCollider(RAPIER.ColliderDesc.cuboid(half.x, half.y, half.z), body);
    const host = { center: a.clone(), half, portal: !!d.portal };
    hosts.set(collider.handle, host);
    const mesh = boxMesh(
      { p: [0, 0, 0], s: d.s },
      kit.surfaces()[d.portal ? "light" : d.s[1] < 0.6 ? "floor" : "dark"],
      true,
    );
    if (!d.portal && d.s[1] < 0.6) mesh.add(moverTrim(d.s));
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
    const v = make.makeDoor(t.box.s, t.on.length);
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
      if ((was === 0 && d.rise > 0) || (was === d.top && d.rise < d.top)) sfx.door(vec3(d.t.box.p));
      if (d.rise !== was)
        d.body.setTranslation({ x: d.t.box.p[0], y: d.t.box.p[1] + d.rise, z: d.t.box.p[2] }, true);
    }
  }

  // --- floor buttons, pedestal buttons, triggers ------------------------------------------------
  const buttons = of("button").map((t) => {
    const b = make.makeButton();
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
    const v = make.makePedestal();
    v.group.position.set(...t.p);
    scene.add(v.group);
    const c = world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.15, 0.5, 0.15).setTranslation(t.p[0], t.p[1] + 0.5, t.p[2]),
    );
    return { t, v, handle: c.handle, left: 0, tick: 0 };
  });

  const triggers = of("trigger");
  let home = { p: vec3(L.spawn), yaw: L.yaw }; // where you start again

  function stepSwitches(h: number): void {
    const onButton = (at: THREE.Vector3, p: THREE.Vector3, top: number) =>
      Math.hypot(p.x - at.x, p.z - at.z) < 0.7 && p.y > at.y - 0.2 && p.y < at.y + top;
    for (const b of buttons) {
      const down =
        cubes.some(
          (c) => !c.gone && c.dissolving === 0 && onButton(b.at, vec(c.body.translation()), 0.6),
        ) || onButton(b.at, player.position, player.feet + 0.3);
      if (down !== b.down) sfx.button(down, b.at);
      b.down = down;
      b.set(down);
      setSignal(b.t.id, down);
    }
    for (const p of pedestals) {
      if (p.left > 0) {
        p.left -= h;
        p.tick -= h;
        if (p.tick <= 0) {
          p.tick = 1;
          sfx.tick(p.left);
        }
        if (p.left <= 0) sfx.button(false, vec3(p.t.p));
      }
      setSignal(p.t.id, p.left > 0);
      p.v.set(p.left > 0, p.left / p.t.time);
    }
    for (const t of triggers) {
      if (signal.get(t.id) || !inside(t.box, player.position)) continue;
      setSignal(t.id, true);
      if (t.spawn) home = { p: vec3(t.spawn), yaw: player.yaw };
    }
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
    sfx.open(i, frame.center);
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
    const stand = make.makePedestal(true).group;
    stand.position.set(...t.p);
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.15, 0.5, 0.15).setTranslation(t.p[0], t.p[1] + 0.5, t.p[2]),
    );
    const g = make.makeGun().group;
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
  const hints = new Hints(on.hint);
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
    const fire = makeFire(t.box, time);
    scene.add(fire.group);
    return { ...t, fire };
  });

  function stepIncinerators(): void {
    for (const t of incinerators) {
      for (const p of props) {
        if (p.gone || !inside(t.box, vec(p.body.translation()))) continue;
        if (p.keep) setSignal(t.id, true);
        p.home = null; // burnt for good
        sfx.burn();
        fx.sparks(vec(p.body.translation()), new THREE.Vector3(0, 1, 0), 0xff6a1a, 80, 0.8);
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
    const v = make.makeRocketTurret();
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
    sfx.boom(at);
    fx.sparks(at, new THREE.Vector3(0, 1, 0), 0xffa040, 120, 0.8);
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
          setSignal(glass.t.id, true);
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
    const v = make.makeEmitter(false);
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
    const housing = make.makeEmitter(true).group;
    const dir = vec3(t.dir);
    housing.position.set(...t.p).addScaledVector(dir, -0.05);
    housing.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    scene.add(housing);
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(PELLET_R, 16, 12),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 3.6, 1.6) }),
    );
    mesh.visible = false;
    scene.add(mesh);
    return {
      t,
      at: vec3(t.p),
      dir,
      mesh,
      pellet: null as Pellet | null,
      relaunch: 0.5,
      done: false,
    };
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
          setSignal(catcher.t.id, true);
          sfx.catch(pl.pos);
          catcher.v.set(true);
          fx.sparks(pl.pos, pl.dir.clone().negate(), 0xfff2a8, 60, 0.6);
          l.pellet = null;
          l.done = true; // the launcher stops once its catcher is fed
          continue;
        }
        const turret = propOf.get(hit.collider.handle);
        if (turret?.turret && !turret.turret.dead) tip(turret, pl.dir); // Portal Wiki: knocks it over
        pl.pos.addScaledVector(pl.dir, Math.max(0, hit.timeOfImpact - PELLET_R));
        pl.dir.reflect(vec(hit.normal)).normalize();
        sfx.bounce(pl.pos);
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
    fx.sparks(l.pellet.pos, new THREE.Vector3(0, 1, 0), 0xfff2a8, 50, 0.5);
    l.pellet = null;
    l.relaunch = wait;
  }

  // Like Portal's chamberlock: an elevator at the end; step in, it shuts, the next level loads.
  const ELEV_R = Math.min(L.exit.s[0], L.exit.s[2]) / 2 - 0.1;
  const exitAt = new THREE.Vector3(L.exit.p[0], L.exit.p[1] - L.exit.s[1] / 2, L.exit.p[2]);
  const elevator = make.makeElevator(ELEV_R);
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
  function die(): void {
    deaths++;
    held = null;
    health = 100;
    sfx.death();
    player.position = home.p;
    player.vel.set(0, 0, 0);
    player.yaw = home.yaw;
    for (const m of movers)
      if (m.d.reset) Object.assign(m, { t: 0, dir: 1, wait: m.d.pause ?? 1.5 });
    player.pitch = 0;
    snapView();
    on.died();
  }

  // --- simulation step ---------------------------------------------------------------
  const input: Input = { forward: 0, right: 0, jump: false };

  function step(): void {
    remember();
    time.value += STEP;
    stepShots(STEP);
    for (const p of portals) p.age += STEP;
    sinceShot += STEP;
    fx.update(STEP);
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
    if (player.grounded && !wasGrounded && fall < -2.5) {
      sfx.land(-fall);
      dip.v -= Math.min(1.5, -fall * 0.12); // the view gives a little on landing
    }
    stepFeet();
    const t = travel(prev, player.position);
    if (t) {
      const pos = player.position;
      const moved = pos.clone().sub(prev).applyMatrix3(new THREE.Matrix3().setFromMatrix4(t.m));
      const f = player.forward;
      // the picture you had, carried through the door: the camera starts from it and eases upright
      const { p: eyeP, q: eyeQ } = eyePose(pos);
      teleport(t.m, pos, player.vel);
      fitInOpening(t.to, pos, player.feet, 0.3);
      sfx.enter();
      player.position = pos;
      player.look(f.applyMatrix3(new THREE.Matrix3().setFromMatrix4(t.m)));
      player.leaveGround();
      was.player.copy(pos).sub(moved);
      eyeSmooth.snap();
      turn.t = 1;
      const now = eyePose(pos);
      turn.p.copy(eyeP.applyMatrix4(t.m)).sub(now.p);
      turn.q
        .setFromRotationMatrix(new THREE.Matrix4().extractRotation(t.m))
        .multiply(eyeQ)
        .multiply(now.q.invert());
      turn.t = 0;
      if (player.vel.length() > 8) on.flung();
    }
    // goo kills on touch, unless you're going into a portal mouth (feet dip before you teleport)
    const inMouth = passThrough(player.position).size > 0;
    if (L.gooY !== undefined && !inMouth && player.position.y - player.feet < L.gooY) die();

    // walking through a grill fizzles both your portals
    const nowInGrill = inGrill(player.position, 0.4);
    // (only yours: a portal the chamber placed stays, it would never reopen)
    if (nowInGrill && !playerInGrill)
      for (const i of [0, 1])
        if (!levelPortals.some((lp) => lp.t.color === i)) closePortal(i, true);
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
    body?.update(STEP, player, gunLevel > 0, steps);
    turn.t = Math.min(1, turn.t + STEP / TURN_TIME);
    dip.v += (-dip.y * 260 - dip.v * 22) * STEP;
    dip.y += dip.v * STEP;

    const pos = player.position;
    if (
      !complete &&
      Math.hypot(pos.x - exitAt.x, pos.z - exitAt.z) < ELEV_R - 0.25 &&
      inside(L.exit, pos)
    ) {
      complete = true;
      elevT = 0;
      sfx.elevator();
      on.leaving();
    }
    if (complete) {
      elevT += STEP;
      elevator.close(Math.min(1, elevT / ELEV_CLOSE));
      if (elevT >= ELEV_LEAVE && elevT - STEP < ELEV_LEAVE) on.done();
    }
  }

  // --- cables from every switch to what it powers (cables.ts) ---------------------------------
  const wires = cables(L).map((c) => {
    const v = make.makeCable(c);
    scene.add(v.mesh);
    return { id: c.id, set: v.set, lit: 0, length: c.length };
  });

  // --- contact shadows: a soft dark spot under you, cubes and sentries, so you can judge where
  // things will land -----------------------------------------------------------------------------
  const shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const shadowOf = () => {
    const m = new THREE.Mesh(
      shadowGeo,
      new THREE.MeshBasicMaterial({
        map: softDot,
        color: 0x000000,
        transparent: true,
        depthWrite: false,
      }),
    );
    m.renderOrder = 0.5;
    scene.add(m);
    return m;
  };
  const shadows = props.map(shadowOf);
  const myShadow = shadowOf();
  function castShadow(m: THREE.Mesh, from: THREE.Vector3, wide: number, skip: RAPIER.Collider) {
    const hit = world.castRayAndGetNormal(
      new RAPIER.Ray(from, { x: 0, y: -1, z: 0 }),
      6,
      true,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      undefined,
      skip,
    );
    m.visible = !!hit && hit.normal.y > 0.9;
    if (!hit || !m.visible) return;
    m.position.set(from.x, from.y - hit.timeOfImpact + 0.012, from.z);
    m.scale.setScalar(wide * (1 + hit.timeOfImpact * 0.15));
    (m.material as THREE.MeshBasicMaterial).opacity = 0.75 / (1 + hit.timeOfImpact * 0.6);
  }

  // --- the drawn camera -------------------------------------------------------------------------
  // Drawing between physics steps (fixed-timestep interpolation: Godot "Physics interpolation",
  // Fiedler "Fix Your Timestep"): each step keeps the previous state, each frame draws a blend of it
  // and the current one, `alpha` of the way through the step.
  const was = {
    player: player.position,
    props: [] as { p: THREE.Vector3; q: THREE.Quaternion }[],
    movers: [] as THREE.Vector3[],
    doors: [] as number[],
  };
  let riding = false; // stood on a moving platform this step (no stair smoothing then)
  const eyeSmooth = new EyeSmoother();
  // Out of a door your view keeps the tilt it had going in, then eases upright over TURN_TIME.
  const TURN_TIME = 0.38;
  const turn = { p: new THREE.Vector3(), q: new THREE.Quaternion(), t: 1 };
  const dip = { y: 0, v: 0 }; // landing: the view sinks a little and springs back
  const quat = (r: { x: number; y: number; z: number; w: number }) =>
    new THREE.Quaternion(r.x, r.y, r.z, r.w);

  function remember(): void {
    was.player.copy(player.position);
    was.props = props.map((p) => ({ p: vec(p.body.translation()), q: quat(p.body.rotation()) }));
    was.movers = movers.map((m) => m.pos.clone());
    was.doors = doors.map((d) => d.rise);
    riding = false;
  }
  /** A jump cut (respawn): drop every kind of smoothing. */
  function snapView(): void {
    was.player.copy(player.position);
    eyeSmooth.snap();
    turn.t = 1;
  }

  /** Eye position and direction for a body at `pos`, with what is left of the last door's tilt. */
  function eyePose(pos: THREE.Vector3): { p: THREE.Vector3; q: THREE.Quaternion } {
    const p = pos.clone();
    p.y += player.eye.y - player.position.y;
    const q = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(player.pitch, player.yaw, 0, "YXZ"),
    );
    if (turn.t < 1) {
      const left = 1 - spline(turn.t);
      p.addScaledVector(turn.p, left);
      q.premultiply(new THREE.Quaternion().slerp(turn.q, left));
    }
    return { p, q };
  }

  const NEAR_DOOR = 0.035; // the near plane's corner at the widest view, so it never pokes through
  /**
   * Your eye crosses a door a moment before or after your body does. While it is on the far side
   * of the surface, draw from the matching spot at the other door instead: the picture never cuts.
   */
  function throughDoors(m: THREE.Matrix4): void {
    const at = new THREE.Vector3().setFromMatrixPosition(m);
    for (const [from, to] of pairs()) {
      const f = from.frame!;
      const local = at.clone().applyMatrix4(f.inverse);
      if (Math.abs(local.x) > PORTAL_W / 2 || Math.abs(local.y) > PORTAL_H / 2) continue;
      if (local.z < 0 && local.z > -0.6) {
        m.premultiply(pairMatrix(f, to.frame!));
        const g = to.frame!;
        const out = new THREE.Vector3().setFromMatrixPosition(m).applyMatrix4(g.inverse).z;
        if (out < NEAR_DOOR) push(m, g.normal, NEAR_DOOR - out);
        return;
      }
      if (local.z >= 0 && local.z < NEAR_DOOR) push(m, f.normal, NEAR_DOOR - local.z);
    }
  }
  const push = (m: THREE.Matrix4, n: THREE.Vector3, d: number) => {
    m.elements[12]! += n.x * d;
    m.elements[13]! += n.y * d;
    m.elements[14]! += n.z * d;
  };

  // --- the legs, footsteps and view bob share one count -------------------------------------------
  let steps = 0; // how many you have walked
  let sway = 0; // 0 standing .. 1 walking
  function stepFeet(): void {
    const { speed: over, back } = gait(player);
    const speed = player.grounded ? over : 0;
    const before = Math.floor(steps);
    steps += ((back ? -1 : 1) * speed * STEP) / (player.crouching ? PACE.sneak : PACE.walk);
    if (Math.floor(steps) !== before && speed > 0.5) sfx.step(player.crouching);
    sway += (Math.min(1, speed / 2.8) - sway) * Math.min(1, STEP * 9);
  }

  const clip = new THREE.Plane();
  const frustum = new THREE.Frustum();
  const viewProj = new THREE.Matrix4();
  const corners = [0, 1, 2, 3].map(() => new THREE.Vector4());
  type Rect = [x0: number, y0: number, x1: number, y1: number];

  /** The screen rectangle (pixels) a door or mirror at `f` covers for a camera at `cam`; null if out of sight. */
  function onScreen(cam: THREE.Matrix4, f: Frame, wide = PORTAL_W, high = PORTAL_H): Rect | null {
    const eye = new THREE.Vector3().setFromMatrixPosition(cam);
    if (eye.sub(f.center).dot(f.normal) < 0) return null;
    viewProj.copy(cam).invert().premultiply(camera.projectionMatrix);
    frustum.setFromProjectionMatrix(viewProj);
    const w = f.right.clone().multiplyScalar(wide * 0.56);
    const h = f.up.clone().multiplyScalar(high * 0.56);
    const pts = [
      f.center.clone().add(w).add(h),
      f.center.clone().add(w).sub(h),
      f.center.clone().sub(w).add(h),
      f.center.clone().sub(w).sub(h),
    ];
    if (!frustum.intersectsBox(new THREE.Box3().setFromPoints(pts))) return null;
    const r: Rect = [1, 1, -1, -1];
    for (const [i, c] of corners.entries()) {
      c.set(pts[i]!.x, pts[i]!.y, pts[i]!.z, 1).applyMatrix4(viewProj);
      if (c.w < 0.05) return [0, 0, size.x, size.y]; // a corner beside or behind you: all of it
      r[0] = Math.min(r[0], c.x / c.w);
      r[1] = Math.min(r[1], c.y / c.w);
      r[2] = Math.max(r[2], c.x / c.w);
      r[3] = Math.max(r[3], c.y / c.w);
    }
    const px = (v: number, s: number) => THREE.MathUtils.clamp((v * 0.5 + 0.5) * s, 0, s);
    return [
      Math.floor(px(r[0], size.x)),
      Math.floor(px(r[1], size.y)),
      Math.ceil(px(r[2], size.x)),
      Math.ceil(px(r[3], size.y)),
    ];
  }

  /** Moves everything to where it is drawn this frame. */
  function pose(alpha: number, dt: number): void {
    const pos = was.player.clone().lerp(player.position, alpha);
    const { p: eye, q } = eyePose(pos);
    eye.y = eyeSmooth.update(eye.y, dt, {
      crouching: player.crouching,
      grounded: player.grounded && turn.t >= 1,
      still: !riding,
    });
    const speed = player.vel.length();
    if (look.motion) {
      const step = steps * Math.PI;
      eye.y += dip.y * 0.6 - Math.abs(Math.sin(step)) * 0.022 * sway;
    }
    const wide =
      Math.max(look.fov, toFit(55)) +
      (look.motion ? 12 * THREE.MathUtils.smoothstep(speed, 6, 22) : 0);
    if (Math.abs(camera.fov - wide) > 0.01 || camera.aspect !== size.x / size.y) {
      camera.fov += (wide - camera.fov) * Math.min(1, dt * 8);
      if (Math.abs(camera.fov - wide) < 0.05) camera.fov = wide;
      camera.updateProjectionMatrix();
    }
    if (elevT > ELEV_CLOSE) {
      // after the lift's doors shut it hums and sinks away
      const leave = Math.min(1, (elevT - ELEV_CLOSE) / (ELEV_LEAVE - ELEV_CLOSE));
      eye.y -= leave * leave * 0.9;
    }
    camera.matrix.compose(eye, q, new THREE.Vector3(1, 1, 1));
    throughDoors(camera.matrix);
    camera.updateMatrixWorld(true);
    camera.position.setFromMatrixPosition(camera.matrixWorld);
    listen(camera.matrixWorld);

    props.forEach((p, i) => {
      const now = vec(p.body.translation());
      const w = was.props[i];
      // a prop that jumped (door, dropper) is drawn where it is
      const blend = w && w.p.distanceTo(now) < 1 ? alpha : 1;
      p.group.position.copy(w && blend < 1 ? w.p.clone().lerp(now, blend) : now);
      p.group.quaternion.copy(
        w && blend < 1 ? w.q.clone().slerp(quat(p.body.rotation()), blend) : p.body.rotation(),
      );
      p.group.scale.setScalar(p.dissolving > 0 ? 0.4 + 0.6 * (p.dissolving / DISSOLVE_TIME) : 1);
      if (p.gone) shadows[i]!.visible = false;
      else castShadow(shadows[i]!, p.group.position, p.kind === "cube" ? 1.05 : 0.8, p.collider);
    });
    castShadow(myShadow, pos, 0.95, player.collider);
    movers.forEach((m, i) =>
      m.mesh.position.copy(was.movers[i] ? was.movers[i].clone().lerp(m.pos, alpha) : m.pos),
    );
    doors.forEach((d, i) => {
      d.v.group.position.y =
        d.t.box.p[1] + THREE.MathUtils.lerp(was.doors[i] ?? d.rise, d.rise, alpha);
      d.v.set(d.t.on.map((id) => signal.get(id) === true));
    });
    for (const w of wires) {
      // the light runs along the cable, quickly but visibly
      const goal = signal.get(w.id) ? 1 : 0;
      const by = (dt * 14) / w.length;
      w.lit = goal > w.lit ? Math.min(1, w.lit + Math.max(by, dt)) : Math.max(0, w.lit - by * 2);
      w.set(w.lit);
    }
    const flying = launchers.find((l) => l.pellet);
    for (const l of launchers) {
      l.mesh.visible = !!l.pellet;
      if (l.pellet) l.mesh.position.copy(l.pellet.pos);
    }
    glow[2]!.intensity = flying ? 7 : 0;
    glow[2]!.color.setHex(0xffc56b);
    if (flying) glow[2]!.position.copy(flying.pellet!.pos);
    for (const t of incinerators) t.fire.update();
    drawTurrets();
    for (const d of decor) d.update?.(dt, camera.position);

    portals.forEach((p, i) => {
      p.mesh.visible = p.ghost.visible = p.frame !== null;
      glow[i]!.intensity = p.frame ? 2.6 + 6 * Math.exp(-p.age * 6) : 0;
      if (!p.frame) return;
      glow[i]!.color.setHex(look.colors[i]!);
      glow[i]!.position.copy(p.frame.center).addScaledVector(p.frame.normal, 0.45);
      const [w, h] = kit.grow(p.age);
      p.mesh.matrix
        .copy(p.frame.matrix)
        .multiply(new THREE.Matrix4().makeTranslation(0, 0, 0.006))
        .multiply(new THREE.Matrix4().makeScale(w, h, 1));
      p.ghost.matrix.copy(p.mesh.matrix);
      const m = p.mesh.material as THREE.ShaderMaterial;
      m.uniforms.age!.value = p.age;
      m.uniforms.grown!.value.set(w, h);
      (p.ghost.material as THREE.ShaderMaterial).uniforms.grown!.value.set(w, h);
      m.uniforms.color!.value.setHex(look.colors[i]!);
      (p.ghost.material as THREE.ShaderMaterial).uniforms.color!.value.setHex(look.colors[i]!);
    });
  }

  const showDoors = (open: boolean) => {
    for (const p of portals)
      (p.mesh.material as THREE.ShaderMaterial).uniforms.open!.value = open ? 1 : 0;
  };

  /** Draws only the rectangle [x0, y0, x1, y1] of the scene, as portalCam sees it from `eye`. */
  function drawFrom(
    renderer: THREE.WebGLRenderer,
    eye: THREE.Matrix4,
    rt: THREE.WebGLRenderTarget,
    [x0, y0, x1, y1]: Rect,
    plane?: THREE.Plane,
  ): void {
    portalCam.matrixWorld.copy(eye);
    portalCam.matrixWorldInverse.copy(eye).invert();
    rt.scissorTest = true;
    rt.scissor.set(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0));
    renderer.clippingPlanes = plane ? [plane] : [];
    renderer.setRenderTarget(rt);
    renderer.render(scene, portalCam);
    renderer.clippingPlanes = [];
  }

  /**
   * What you see through `from` is the room in front of `to`, from a camera moved through the
   * pair. When that room shows `from` again (doors facing each other), draw it recursively:
   * deepest view first, each level sampling the one below (Ilett's recursive portal method).
   * Only the rectangle the door covers on screen is drawn.
   */
  function drawDoors(
    renderer: THREE.WebGLRenderer,
    eye: THREE.Matrix4,
    depth: number,
    mirrors: boolean,
  ): void {
    for (const [from, to] of pairs()) {
      const first = onScreen(eye, from.frame!);
      if (!first) continue;
      const m = pairMatrix(from.frame!, to.frame!);
      const cams = [m.clone().multiply(eye)];
      const rects = [first];
      // `from` can only show up again if it sits in the room in front of `to`
      const facing = from.frame!.center.clone().sub(to.frame!.center).dot(to.frame!.normal) > 0;
      while (facing && cams.length < depth) {
        const r = onScreen(cams.at(-1)!, from.frame!);
        if (!r) break;
        cams.push(m.clone().multiply(cams.at(-1)!));
        rects.push(r);
      }
      // drop everything behind the exit door (its wall, the room behind it)
      clip.setFromNormalAndCoplanarPoint(to.frame!.normal, to.frame!.center);
      const u = (from.mesh.material as THREE.ShaderMaterial).uniforms;
      for (let i = cams.length - 1; i >= 0; i--) {
        if (mirrors) reflect(renderer, cams[i]!, false);
        to.mesh.visible = false;
        if (i === 0) reflectPool(renderer, cams[i]!, clip);
        else if (pool) pool.uniforms.on.value = 0; // a door in a door: too small to matter
        u.open!.value = i === cams.length - 1 ? 0 : 1; // the deepest one shows its colour
        drawFrom(renderer, cams[i]!, from.rts[i % 2]!, rects[i]!, clip);
        u.map!.value = from.rts[i % 2]!.texture;
        to.mesh.visible = true;
      }
    }
  }

  // --- the mirror: the room as an eye behind the glass sees it, drawn like a door's view. The glass
  // shows it left for right, so every point is where it would be in a real mirror. ----------------
  const mirror = (() => {
    const mesh = decor.find((d) => d.mirror)?.mirror;
    if (!mesh) return null;
    mesh.updateWorldMatrix(true, false);
    const [x, y, z] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    mesh.matrixWorld.extractBasis(x, y, z);
    const frame = makeFrame(new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld), x, y, z);
    const { width, height } = mesh.geometry.parameters;
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(z, frame.center);
    const flip = frame.matrix
      .clone()
      .multiply(new THREE.Matrix4().makeScale(1, 1, -1))
      .multiply(frame.inverse);
    // two: one for your own eyes, one for a view through a door
    const rts = [0, 1].map(
      () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }),
    );
    const uniforms = { map: { value: rts[0]!.texture }, res: { value: size }, on: { value: 0 } };
    mesh.material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D map; uniform vec2 res; uniform float on; varying vec2 vUv;
        void main() {
          vec2 at = gl_FragCoord.xy / res;
          vec3 seen = on > 0.5 ? texture2D(map, vec2(1.0 - at.x, at.y)).rgb : vec3(0.42, 0.46, 0.48) * (0.7 + 0.5 * vUv.y);
          vec2 e = min(vUv, 1.0 - vUv) * vec2(${width.toFixed(2)}, ${height.toFixed(2)}); // metres from the edge
          float cut = smoothstep(0.022, 0.018, min(e.x, e.y)); // the bevel
          gl_FragColor = vec4(seen * vec3(0.9, 0.94, 0.94) + cut * 0.09, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    return { frame, width, height, plane, flip, rts, uniforms };
  })();

  /** Fills the mirror for an eye at `eye`; `doors`: with the views through the doors in it. */
  function reflect(renderer: THREE.WebGLRenderer, eye: THREE.Matrix4, doors: boolean): void {
    if (!mirror) return;
    const { uniforms, rts } = mirror;
    uniforms.on.value = 0; // a mirror in a mirror is plain silver
    const rect = onScreen(eye, mirror.frame, mirror.width, mirror.height);
    if (!rect) return;
    const behind = mirror.flip
      .clone()
      .multiply(eye)
      .multiply(new THREE.Matrix4().makeScale(-1, 1, 1));
    if (doors) drawDoors(renderer, behind, 1, false);
    showDoors(doors && pairs().length > 0);
    const rt = rts[doors ? 0 : 1]!;
    const { samples } = portalTargets[0]![0]!;
    if (rt.samples !== samples) {
      rt.dispose();
      rt.samples = samples;
    }
    rt.setSize(size.x, size.y);
    const [x0, y0, x1, y1] = rect;
    drawFrom(renderer, behind, rt, [size.x - x1, y0, size.x - x0, y1], mirror.plane);
    uniforms.map.value = rt.texture;
    uniforms.on.value = 1;
  }

  // --- the pool: the room as an eye as far below it as yours is above sees it ----------------------
  const poolFrame =
    pool &&
    makeFrame(
      pool.mesh.position.clone(),
      new THREE.Vector3(1, 0, 0),
      new THREE.Vector3(0, 0, -1),
      new THREE.Vector3(0, 1, 0),
    );
  const surface = new THREE.Plane();
  const cut = new THREE.Vector4();
  const corner = new THREE.Vector4();

  /** Fills the pool's reflection for an eye at `eye`; `beyond`: the exit door it looks out of. */
  function reflectPool(renderer: THREE.WebGLRenderer, eye: THREE.Matrix4, beyond?: THREE.Plane) {
    if (!pool || !poolFrame) return;
    const { uniforms, mesh } = pool;
    uniforms.on.value = 0;
    const { width, height } = mesh.geometry.parameters;
    const rect = onScreen(eye, poolFrame, width, height);
    if (!rect) return;
    const flip = new THREE.Matrix4().makeScale(1, -1, 1).setPosition(0, 2 * mesh.position.y, 0);
    const below = flip.multiply(eye).multiply(new THREE.Matrix4().makeScale(-1, 1, 1));
    // What is under the pool must not hide the room. The near plane is laid along the pool for that
    // (Lengyel's oblique near plane, as in three.js's Reflector), not a clipping plane: another
    // number of those than the view it is for means other shaders, and looking them up takes time.
    surface.setFromNormalAndCoplanarPoint(poolFrame.normal, poolFrame.center);
    const seen = surface.clone().applyMatrix4(below.clone().invert());
    const { projectionMatrix: view, projectionMatrixInverse: back } = portalCam;
    const e = view.elements;
    cut.set(seen.normal.x, seen.normal.y, seen.normal.z, seen.constant);
    corner.set(Math.sign(cut.x), Math.sign(cut.y), 1, 1).applyMatrix4(back);
    cut.multiplyScalar(2 / cut.dot(corner));
    [e[2], e[6], e[10], e[14]] = [cut.x, cut.y, cut.z + 1, cut.w];
    mesh.visible = false;
    showDoors(false);
    const [x0, y0, x1, y1] = rect.map((v) => Math.round(v / 2)) as Rect;
    const { width: w } = poolTarget;
    drawFrom(renderer, below, poolTarget, [w - x1, y0, w - x0, y1], beyond);
    mesh.visible = true;
    view.copy(camera.projectionMatrix);
    uniforms.map.value = poolTarget.texture;
    uniforms.on.value = 1;
  }

  /** Draws the frame into `out` (null: the screen). */
  function render(
    renderer: THREE.WebGLRenderer,
    out: THREE.WebGLRenderTarget | null,
    alpha = 1,
    dt = 0,
  ): void {
    pose(alpha, dt);
    portalCam.projectionMatrix.copy(camera.projectionMatrix);
    portalCam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    for (const p of portals) p.ghost.visible = false; // the outline is for your own eyes only
    reflect(renderer, camera.matrixWorld, true);
    const mine = mirror?.uniforms.on.value;
    drawDoors(renderer, camera.matrixWorld, look.depth, true);
    if (mirror) {
      mirror.uniforms.on.value = mine!;
      mirror.uniforms.map.value = mirror.rts[0]!.texture;
    }
    reflectPool(renderer, camera.matrixWorld);
    showDoors(pairs().length > 0);
    for (const p of portals) p.ghost.visible = p.frame !== null;
    renderer.setRenderTarget(out);
    renderer.render(scene, camera);
    if (gunLevel > 0 && !hideGun) drawGun(renderer, dt);
  }

  // --- the device in your hands: drawn last over a cleared depth buffer (the usual FPS viewmodel
  // pass), so it never sinks into walls and never shows up in door views ----------------------------
  let hideGun = false;
  let sinceShot = 9; // seconds, for the recoil
  const lag = { x: 0, y: 0, yaw: player.yaw, pitch: player.pitch }; // it trails your turning a little
  let body: Body | null = null;
  bodyReady.then(
    (b) => {
      body = b;
      b.enter(scene, gun.group, kit.robot);
    },
    (e: unknown) => console.error("body failed to load", e),
  );

  function drawGun(renderer: THREE.WebGLRenderer, dt: number): void {
    gun.setColor(look.colors[Math.max(0, lastFired)]!, gunLevel > 1);
    const turned = Math.atan2(Math.sin(player.yaw - lag.yaw), Math.cos(player.yaw - lag.yaw));
    const ease = Math.min(1, dt * 10);
    const far = Math.abs(turned) > 1 ? 0 : 1; // a door or respawn turned you, not the mouse
    lag.x += (THREE.MathUtils.clamp(turned * far * 0.5, -0.05, 0.05) - lag.x) * ease;
    lag.y += (THREE.MathUtils.clamp((player.pitch - lag.pitch) * 0.5, -0.05, 0.05) - lag.y) * ease;
    lag.yaw = player.yaw;
    lag.pitch = player.pitch;
    const kick = recoil(sinceShot);
    gun.fire(sinceShot);
    const step = steps * Math.PI;
    const bob = look.motion ? sway * 0.011 : 0;
    const lift = THREE.MathUtils.clamp(player.vel.y * 0.004, -0.03, 0.03);
    gun.group.position.set(
      0.21 + Math.cos(step) * bob + lag.x + kick * 0.018,
      -0.18 -
        Math.abs(Math.sin(step)) * bob -
        lag.y -
        lift +
        (look.motion ? dip.y * 0.15 : 0) -
        kick * 0.012,
      -0.43 + kick * 0.075,
    );
    gun.group.rotation.set(0.04 + kick * 0.2 + lag.y, 0.06 + lag.x, lag.x * 1.5 - kick * 0.07);
    const f = Math.exp(-((sinceShot / 0.05) ** 2));
    flare.visible = f > 0.02;
    flare.position.set(0, 0, -0.3).applyEuler(gun.group.rotation).add(gun.group.position);
    flare.scale.setScalar(0.6 + 0.4 * f);
    flare.material.uniforms.power!.value = f * 1.6;
    flare.material.uniforms.color!.value.setHex(look.colors[Math.max(0, lastFired)]!);
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(gunScene, gunCam);
    renderer.autoClear = true;
  }

  /** What E would do right now, for the prompt by the crosshair. */
  function prompt(): "pick up" | "put down" | "press" | null {
    if (held) return "put down";
    const t = reachable();
    return t && ("v" in t ? "press" : "pick up");
  }

  /** The crosshair: which doors would open where you aim, and which exist. */
  function aimState() {
    const aim = gunLevel > 0 ? aimNow() : null;
    return {
      has: gunLevel,
      can: [0, 1].map((i) => gunLevel > i && !!aim && aimPortal(i, aim) !== null),
      placed: portals.map((p) => p.frame !== null),
      last: lastFired,
    };
  }

  // For the e2e bot: drives the same step() the game runs, without real time.
  function debugHooks() {
    return {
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
      hideGun: (v: boolean) => (hideGun = v), // for thumbnails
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
        feet: body?.feet().map((f) => f.toArray()) ?? [],
        steps,
        deaths,
        caught: catchers.some((c) => signal.get(c.t.id)),
        pellets: launchers.map((l) => l.pellet?.pos.toArray() ?? null),
        portals: portals.map((p) => p.frame?.center.toArray() ?? null),
        shots: shots.length,
        bursts: fx.count(),
        reticle: aimState().can,
      }),
    };
  }

  return {
    level: levelNo,
    input,
    step,
    render,
    fire: firePortal,
    use,
    prompt,
    aimState,
    /** Turns the view by mouse angles, in radians. */
    turn(dx: number, dy: number) {
      player.yaw -= dx;
      player.pitch = THREE.MathUtils.clamp(player.pitch - dy, -1.55, 1.55);
    },
    health: () => health,
    signalOn: (id: string) => signal.get(id) === true,
    gunLevel: () => gunLevel,
    /** 0 riding .. 1 the lift has left: the page fades to black with it. */
    leaving: () =>
      THREE.MathUtils.clamp((elevT - ELEV_CLOSE - 0.2) / (ELEV_LEAVE - ELEV_CLOSE - 0.4), 0, 1),
    /** Draws once with everything in view, so every shader is ready before play starts. */
    warm(renderer: THREE.WebGLRenderer) {
      const hidden: THREE.Object3D[] = [];
      scene.traverse((o) => {
        o.frustumCulled = false;
        if (!o.visible) hidden.push(o);
        o.visible = true;
      });
      camera.updateProjectionMatrix();
      portalCam.projectionMatrix.copy(camera.projectionMatrix);
      renderer.setRenderTarget(portalTargets[0]![0]!);
      renderer.clippingPlanes = [clip.set(new THREE.Vector3(0, 1, 0), 1000)];
      renderer.render(scene, portalCam);
      renderer.clippingPlanes = [];
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      for (const o of hidden) o.visible = false;
      scene.traverse((o) => {
        if (!(o as THREE.SkinnedMesh).isSkinnedMesh && !(o instanceof THREE.Line))
          o.frustumCulled = true;
      });
    },
    dispose() {
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments || o instanceof THREE.Points)
          if (!o.layers.isEnabled(BODY_LAYER) && o.geometry !== portalGeo) o.geometry.dispose();
      });
      mirror?.rts.forEach((rt) => rt.dispose());
      pool?.shore.dispose();
      world.free();
      events.free();
    },
    debug: debugHooks(),
  };
}
