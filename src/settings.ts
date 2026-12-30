import type { Pace } from "./narrator";
import type { Volumes } from "./sound";

// Settings and progress, kept in this browser only (localStorage).

export type Action =
  | "forward"
  | "back"
  | "left"
  | "right"
  | "jump"
  | "crouch"
  | "use"
  | "first"
  | "second"
  | "hint"
  | "restart";

/** How the game looks: the classic test lab, or our own Foldaway Post. */
export type Style = "classic" | "foldaway";

export type Settings = {
  style: Style;
  picked: boolean; // you chose the style yourself, so Play no longer asks
  sens: number;
  invertY: boolean;
  keys: Record<Action, string>; // KeyboardEvent.code
  quality: "auto" | "high" | "medium" | "low";
  fov: number;
  motion: boolean; // view bob, landing dip, speed zoom
  volumes: Volumes;
  subtitles: boolean;
  bigText: boolean;
  hints: Pace;
  colors: keyof typeof PALETTES;
};

/** Portal colours. Each pair stays apart with every common kind of colour blindness. */
export const PALETTES = {
  classic: [0x2f8cff, 0xff8a1f],
  dusk: [0x8f6bff, 0xffb627],
  sea: [0x22c7e8, 0xff6b4a],
  mono: [0x3f7bff, 0xf4f4f4],
} as const;
export const COLOR_NAMES: Record<keyof typeof PALETTES, [string, string]> = {
  classic: ["blue", "orange"],
  dusk: ["violet", "gold"],
  sea: ["cyan", "coral"],
  mono: ["blue", "white"],
};

const reduced =
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export const DEFAULTS: Settings = {
  style: "classic",
  picked: false,
  sens: 1,
  invertY: false,
  keys: {
    forward: "KeyW",
    back: "KeyS",
    left: "KeyA",
    right: "KeyD",
    jump: "Space",
    crouch: "KeyC",
    use: "KeyE",
    first: "KeyQ",
    second: "KeyF",
    hint: "KeyH",
    restart: "KeyR",
  },
  quality: "auto",
  fov: 75,
  motion: !reduced,
  volumes: { master: 0.8, sfx: 0.8, voice: 1, music: 0.5 },
  subtitles: true,
  bigText: false,
  hints: "normal",
  colors: "classic",
};

const KEY = "portal-game.v1"; // the name from before the game had one: keeps old progress
type Save = { done: number[]; last?: number; settings?: Partial<Settings> };

function read(): Save {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Save>;
    return { ...s, done: Array.isArray(s.done) ? s.done : [] };
  } catch {
    return { done: [] }; // unreadable save: start fresh
  }
}
function write(s: Save): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // storage blocked or full: play on, unsaved
  }
}

export function loadSettings(): Settings {
  const s = read().settings ?? {};
  return {
    ...DEFAULTS,
    ...s,
    keys: { ...DEFAULTS.keys, ...s.keys },
    volumes: { ...DEFAULTS.volumes, ...s.volumes },
    colors: s.colors && s.colors in PALETTES ? s.colors : DEFAULTS.colors,
    style: s.style === "foldaway" ? "foldaway" : "classic",
  };
}
export const saveSettings = (settings: Settings) => write({ ...read(), settings });

export const doneLevels = (): number[] => read().done;
export const lastLevel = (): number | undefined => read().last;
export const markLast = (level: number) => write({ ...read(), last: level });
export function markDone(level: number): void {
  const s = read();
  if (!s.done.includes(level)) write({ ...s, done: [...s.done, level] });
}

/** Gives `code` to `action`; whoever had it gets the key `action` had, so none is lost. */
export function rebind(keys: Settings["keys"], action: Action, code: string): Settings["keys"] {
  const next = { ...keys, [action]: code };
  for (const a of Object.keys(keys) as Action[])
    if (a !== action && keys[a] === code) next[a] = keys[action];
  return next;
}

/** A key's name as printed on it. */
export function keyName(code: string): string {
  const named: Record<string, string> = {
    Space: "Space",
    ArrowUp: "↑",
    ArrowDown: "↓",
    ArrowLeft: "←",
    ArrowRight: "→",
    ControlLeft: "Ctrl",
    ControlRight: "Ctrl",
    ShiftLeft: "Shift",
    ShiftRight: "Shift",
    AltLeft: "Alt",
    AltRight: "Alt",
  };
  return named[code] ?? code.replace(/^(Key|Digit|Numpad)/, "");
}
