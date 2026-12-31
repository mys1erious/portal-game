import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";
import { STEP, createGame, look, type Game } from "./game";
import { hintText, type Hint } from "./hints";
import { CELL, toMetres } from "./level";
import { LEVELS } from "./levels";
import { lightKey } from "./light";
import { Menu } from "./menu";
import { Narrator } from "./narrator";
import { Screen } from "./screen";
import {
  PALETTES,
  keyName,
  loadSettings,
  markDone,
  markLast,
  type Action,
  type Settings,
} from "./settings";
import { setMood, decode, playVoice, setVolumes, unlock } from "./sound";
import { holdSideways, thumbs, touch } from "./touch";

// The page around the game: loads levels one after another without a reload, reads the mouse, keys
// and fingers, and puts Odile, the menus and the on-screen marks together.

const $ = (id: string) => document.getElementById(id)!;
const params = new URLSearchParams(location.search);
const bot = params.has("bot"); // tests drive the simulation themselves
const base = import.meta.env.BASE_URL;
const LAST = LEVELS.length - 1; // the sandbox comes after it

let settings = loadSettings();
let screen: Screen;
try {
  screen = new Screen();
} catch (e) {
  document.querySelector("#menu p")!.textContent =
    "This browser can't draw 3D here. Turn on hardware acceleration in its settings, or try another browser.";
  throw e;
}
await RAPIER.init();
$("world").append(screen.renderer.domElement);
const canvas = screen.renderer.domElement;

let game: Game | null = null;
let wanted = 0; // the level asked for last
let turn = 0;
let loading = false;
let ended = false;

// --- levels -----------------------------------------------------------------------------------
const slug = (n: number) => LEVELS[n - 1]!.name.toLowerCase();
type Baked = Record<string, string>; // style/level -> key of the geometry its light was baked for
const baked: Promise<Baked> = fetch(`${base}light/index.json`)
  .then((r) => (r.ok ? (r.json() as Promise<Baked>) : {}))
  .catch(() => ({}));

/** Even grey light, for a level that hasn't been baked (npm run bake). */
const plain = () => {
  const t = new THREE.DataTexture(new Uint8Array([118, 116, 110, 255]), 1, 1);
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
};
const lights = new Map<string, Promise<THREE.Texture>>();
function lightOf(n: number): Promise<THREE.Texture> {
  const file = `${settings.style}/${slug(n)}`;
  let t = lights.get(file);
  if (!t) {
    t = baked.then(async (b) => {
      if (b[file] !== lightKey(toMetres(LEVELS[n - 1]!))) return plain();
      const map = await new THREE.TextureLoader().loadAsync(`${base}light/${file}.webp`);
      map.colorSpace = THREE.SRGBColorSpace;
      map.channel = 1;
      map.generateMipmaps = false;
      map.minFilter = THREE.LinearFilter;
      return map;
    });
    t = t.catch(plain);
    lights.set(file, t);
  }
  return t;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fade = (to: 0 | 1) => {
  $("fade").style.opacity = String(to);
  return wait(bot ? 0 : 280);
};

/** Swaps to level `n` behind a short fade. `quiet`: a backdrop for the title, no greeting. */
async function open(n: number, quiet = false): Promise<void> {
  const mine = ++turn;
  wanted = n;
  loading = true;
  const [lightMap] = await Promise.all([lightOf(n), fade(1)]);
  if (mine !== turn) return; // a later choice took over
  game?.dispose();
  game = createGame(n, { environment: screen.environment(settings.style), lightMap, on: events });
  ended = false;
  game.warm(screen.renderer);
  screen.draw(game, 1, 0);
  hint(null);
  Object.assign(window, { game: game.debug });
  if (!bot) history.replaceState(null, "", quiet ? base : `?level=${n}`);
  if (!quiet) {
    markLast(n);
    narrator.enter(LEVELS[n - 1]!.name, game.signalOn);
    const place = $("place");
    place.textContent = LEVELS[n - 1]!.name;
    place.classList.add("on");
    setTimeout(() => place.classList.remove("on"), 3200);
  }
  held.clear();
  sync();
  loading = false;
  void fade(0);
  if (n < LAST) void lightOf(n + 1); // the next one is ready when the lift arrives
}

/** Behind the title: two doors side by side, and you, seen through both. */
async function backdrop(): Promise<void> {
  await open(LEVELS.length, true);
  if (game?.level !== LEVELS.length || loading) return; // another level is on its way
  const { sim, placeEye, view, fire, hideGun } = game.debug;
  hideGun(true);
  placeEye(0.4 * CELL, 1.7, -3.1 * CELL);
  sim(90);
  for (const [i, x] of [0.75, 2.35].entries()) {
    view(Math.atan2((0.4 - x) * CELL, 2.9 * CELL), -0.12);
    fire(i as 0 | 1);
    sim(60);
  }
  view(0.12, -0.03);
}

const events = {
  hint: (h: Hint | null) => hint(h),
  signal: () => {},
  died: () => {
    narrator.remark("died");
    const f = $("fade"); // a blink, not a cut
    f.style.transition = "none";
    f.style.opacity = "1";
    void f.offsetWidth;
    f.style.transition = "";
    f.style.opacity = "0";
  },
  portal: () => {
    if (game!.level <= LAST || bot) narrator.remark("portal"); // not for the title's own pair
  },
  flung: () => narrator.remark("flung"),
  leaving: () => {
    narrator.hush();
    markDone(game!.level);
  },
  done: () => {
    if (bot) return;
    if (game!.level < LAST) void open(game!.level + 1);
    else {
      ended = true;
      void fade(1);
      narrator.ending();
      letGo();
      menu.open("end");
    }
  },
};

// --- Odile ------------------------------------------------------------------------------------
const clips = new Map<string, Promise<AudioBuffer | null>>();
const clip = (id: string) => {
  let c = clips.get(id);
  if (!c)
    clips.set(
      id,
      (c = fetch(`${base}voice/${id}.mp3`)
        // a dev server answers a missing file with the page itself
        .then((r) =>
          r.ok && r.headers.get("content-type")?.startsWith("audio") ? r.arrayBuffer() : null,
        )
        .then((b) => b && decode(b))
        .catch(() => null)),
    );
  return c;
};
const narrator = new Narrator({
  subtitle(text) {
    const s = $("subtitle");
    s.textContent = text;
    s.hidden = !text || !settings.subtitles;
  },
  play: async (id) => {
    const c = await clip(id);
    return c && playVoice(c);
  },
});

// --- what is on screen while you play -----------------------------------------------------------
const mouseIcon = (side: "left" | "right") =>
  `<svg viewBox="0 0 16 20"><rect x="1" y="1" width="14" height="18" rx="7" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="${
    side === "left"
      ? "M7.4 1.6A6.2 6.2 0 0 0 1.6 8v.8h5.8z"
      : "M8.6 1.6A6.2 6.2 0 0 1 14.4 8v.8H8.6z"
  }" fill="currentColor"/></svg>`;
const kbd = (k: Action | "left mouse" | "right mouse") =>
  `<kbd>${
    k === "left mouse"
      ? mouseIcon("left")
      : k === "right mouse"
        ? mouseIcon("right")
        : keyName(settings.keys[k])
  }</kbd>`;

function hint(h: Hint | null): void {
  const el = $("keyhint");
  const [keys, text] = h ? hintText(h, settings) : [[], ""];
  // with fingers: the picture on the button, and the button itself lights up
  const named = keys.map((k) =>
    k === "left mouse" ? "first" : k === "right mouse" ? "second" : k,
  );
  let icon = "";
  for (const b of document.querySelectorAll<HTMLElement>("#touch [data-key]")) {
    const on = named.includes(b.dataset.key as Action);
    b.classList.toggle("hint", on);
    if (on) icon = b.querySelector("svg")!.outerHTML;
  }
  if (h) {
    el.className = named.includes("second") ? "d1" : "d0";
    el.innerHTML = (touch.on ? icon : keys.map(kbd).join("")) + text;
  }
  el.classList.toggle("on", h !== null);
}

/** Writes to the page only when something changed. */
const shown = new Map<string, string>();
const once = (key: string, value: string, write: () => void) => {
  if (shown.get(key) === value) return;
  shown.set(key, value);
  write();
};
function marks(g: Game): void {
  const a = g.aimState();
  once("aim", JSON.stringify(a), () => {
    for (const i of [0, 1]) {
      for (const el of document.querySelectorAll(`#hud .door.d${i}`)) {
        const theirs = i === 1 && a.placed[1] && a.has > 0; // a mark for it, but no button
        el.classList.toggle("none", a.has <= i && (el.matches("button") || !theirs));
        el.classList.toggle("can", a.can[i]);
        el.classList.toggle("placed", a.placed[i]);
      }
    }
  });
  const p = g.prompt();
  once("prompt", `${p} ${settings.keys.use}`, () => {
    $("prompt").classList.toggle("on", p !== null);
    useButton.classList.toggle("on", p !== null);
    if (!p) return;
    const label = `${p[0]!.toUpperCase()}${p.slice(1)}`;
    $("prompt").innerHTML = kbd("use") + label;
    useButton.querySelector("span")!.textContent = label;
  });
  once("help", settings.keys.hint, () => {
    $("help").innerHTML = `${kbd("hint")}Help`;
    $("help").classList.add("on");
  });
  const hurt = (((100 - Math.max(0, g.health())) / 100) * 0.9).toFixed(2);
  once("hurt", hurt, () => ($("hurt").style.opacity = hurt));
  const leaving = g.leaving();
  if (leaving > 0 && !loading) {
    $("fade").style.transition = "none";
    $("fade").style.opacity = String(leaving);
    if (leaving === 1) $("fade").style.transition = "";
  }
}

// --- menus ----------------------------------------------------------------------------------------
function apply(s: Settings): void {
  const restyled = s.style !== look.style;
  settings = s;
  look.style = narrator.style = s.style;
  setMood(s.style);
  document.documentElement.dataset.style = s.style;
  look.fov = s.fov;
  look.motion = s.motion;
  look.colors = [...PALETTES[s.colors]];
  for (const i of [0, 1])
    document.documentElement.style.setProperty(
      `--d${i}`,
      `#${look.colors[i]!.toString(16).padStart(6, "0")}`,
    );
  document.body.classList.toggle("big", s.bigText);
  if (!s.subtitles) $("subtitle").hidden = true;
  narrator.pace = s.hints;
  setVolumes(s.volumes);
  screen.setQuality(s.quality);
  // everything in a level belongs to one style: build it again
  if (restyled && wanted) void (wanted > LAST ? backdrop() : open(wanted));
}

const menu = new Menu({
  levels: LEVELS.map((l, i) => ({ name: l.name, no: i + 1 })),
  settings,
  current: () => game!.level,
  onPlay(level) {
    unlock();
    void grab();
    if (level !== null) void open(level);
  },
  onRestart() {
    void grab();
    void open(game!.level);
  },
  onTitle() {
    narrator.hush();
    menu.open("title");
    void backdrop();
  },
  onSettings: apply,
});

const locked = () => document.pointerLockElement === canvas;
let fingers = false; // playing by touch, where there is no pointer to lock
const playing = () => locked() || fingers;
/** Takes the mouse, or the screen. Chrome refuses for about a second after Esc, so it tries again. */
async function grab(): Promise<void> {
  if (touch.on) {
    fingers = true;
    turned();
    return holdSideways();
  }
  for (let k = 0; k < 8 && !locked(); k++) {
    try {
      // raw movement, without the system's pointer acceleration, where the browser can
      await canvas.requestPointerLock({ unadjustedMovement: true });
    } catch (e) {
      if ((e as DOMException).name === "NotSupportedError") await canvas.requestPointerLock();
      else await wait(200);
    }
  }
}
function letGo(): void {
  if (!fingers) return document.exitPointerLock();
  fingers = false;
  turned();
}
/** Play began or stopped. */
function turned(): void {
  $("hud").hidden = !playing();
  narrator.pause(!playing() && !ended); // she has the last word over the end screen
  if (playing()) menu.close();
  else {
    drop();
    if (!ended && !bot && !menu.view) menu.open("pause");
  }
}
document.addEventListener("pointerlockchange", turned);
// Android's back gesture leaves the full screen first; a call or another app hides the page
for (const away of ["fullscreenchange", "visibilitychange"])
  document.addEventListener(away, () => {
    if (
      fingers &&
      (document.hidden || (away === "fullscreenchange" && !document.fullscreenElement))
    )
      letGo();
  });

// --- mouse, keys and fingers ------------------------------------------------------------------------
const held = new Set<string>();
const stick = { right: 0, forward: 0 };
const buttons = [...document.querySelectorAll<HTMLElement>("#touch button[data-key]")];
const useButton = buttons.find((b) => b.dataset.key === "use")!;
const down = (a: Action) => held.has(settings.keys[a]);
function sync(): void {
  if (!game || bot) return;
  Object.assign(game.input, {
    forward: +down("forward") - +down("back") + stick.forward,
    right: +down("right") - +down("left") + stick.right,
    jump: down("jump"),
    crouch: down("crouch") || held.has("ControlLeft"),
  });
  for (const b of buttons) b.classList.toggle("down", down(b.dataset.key as Action));
}
function press(code: string): void {
  if (!playing() || !game || loading) return;
  held.add(code);
  sync();
  const k = settings.keys;
  if (code === k.use) game.use();
  else if (code === k.first) game.fire(0);
  else if (code === k.second) game.fire(1);
  else if (code === k.hint) narrator.help();
  else if (code === k.restart) void open(game.level);
}
function release(code: string): void {
  held.delete(code);
  sync();
}
function drop(): void {
  held.clear();
  stick.right = stick.forward = 0;
  sync();
}
addEventListener("keydown", (e) => {
  if (!playing() || !game || loading) return;
  e.preventDefault(); // Space scrolls, Ctrl+S saves...
  if (!e.repeat) press(e.code);
});
addEventListener("keyup", (e) => release(e.code));
addEventListener("blur", drop);
canvas.addEventListener("mousedown", (e) => {
  if (locked() && !loading && (e.button === 0 || e.button === 2))
    game?.fire(e.button === 0 ? 0 : 1);
});
addEventListener("contextmenu", (e) => e.preventDefault());
addEventListener("mousemove", (e) => {
  if (!locked() || !game) return;
  const k = 0.0022 * settings.sens;
  game.turn(e.movementX * k, e.movementY * k * (settings.invertY ? -1 : 1));
});

// what presses the menu is what you play with
const byFinger = (on: boolean) => {
  touch.on = on;
  document.documentElement.classList.toggle("touch", on);
};
byFinger(touch.on);
addEventListener("pointerdown", (e) => menu.view && byFinger(e.pointerType !== "mouse"), true);
for (const b of buttons) {
  const code = () => settings.keys[b.dataset.key as Action];
  const stays = b.dataset.key === "crouch"; // a thumb can't hold it and look around
  b.addEventListener("pointerdown", () => (stays && held.has(code()) ? release : press)(code()));
  if (!stays)
    for (const up of ["pointerup", "pointercancel"]) b.addEventListener(up, () => release(code()));
}
$("pause").addEventListener("click", letGo);
thumbs(
  $("stick"),
  $("look"),
  (right, forward) => {
    Object.assign(stick, { right, forward });
    sync();
  },
  (dx, dy) => {
    if (!fingers || !game || !(dx || dy)) return;
    $("drag").hidden = true; // found it
    const k = 0.005 * settings.sens; // 120 degrees for half a phone's width
    game.turn(dx * k, dy * k * (settings.invertY ? -1 : 1));
  },
);

// --- loop -------------------------------------------------------------------------------------------
let last = performance.now();
let acc = 0;
let idle = 0; // the title's slow look around
function frame(now: number): void {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  if (!game || loading) return;
  if (playing()) {
    acc += dt;
    for (; acc >= STEP; acc -= STEP) game.step();
    narrator.tick(dt);
    marks(game);
    screen.watch(dt);
  } else if (menu.view === "title" && settings.motion) {
    idle += dt;
    game.turn(Math.sin(idle * 0.25) * 0.0007, 0);
  }
  screen.draw(game, bot ? 1 : acc / STEP, dt);
}

apply(settings);
const asked = Number(params.get("level"));
const first = Number.isInteger(asked) && asked >= 1 && asked <= LEVELS.length ? asked : null;
if (bot) await open(first ?? 1);
else {
  if (first) markLast(first);
  menu.open("title");
  await backdrop();
}
screen.renderer.setAnimationLoop(frame);
