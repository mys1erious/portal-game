import { sfx } from "./sound";
import {
  COLOR_NAMES,
  DEFAULTS,
  PALETTES,
  doneLevels,
  keyName,
  lastLevel,
  rebind,
  saveSettings,
  type Action,
  type Settings,
  type Style,
} from "./settings";
import { canHold, touch } from "./touch";

// Every screen that isn't the game itself: title, the choice of style, pause, levels, settings and
// the end. Each view has one filled button; Esc or the arrow always goes back.

type View = "title" | "style" | "pause" | "levels" | "settings" | "end";
type Tab = "controls" | "picture" | "sound" | "help";

type Opts = {
  levels: { name: string; no: number }[];
  settings: Settings;
  current: () => number;
  onPlay(level: number | null): void; // null: go on where you are
  onRestart(): void;
  onTitle(): void;
  onSettings(s: Settings): void;
};

const REPO = "https://github.com/mys1erious/portal-game";
const icon = (d: string, cls = "icon") =>
  `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICONS = {
  back: icon('<path d="m15 18-6-6 6-6"/>'),
  grid: icon(
    '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  ),
  sliders: icon(
    '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  ),
  again: icon('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>'),
  home: icon('<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>'),
  tick: icon('<path d="m5 12 5 5L20 7"/>'),
  github:
    '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.42-2.7 5.4-5.26 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.2.67.8.56A11.5 11.5 0 0 0 12 .5"/></svg>',
};
/** What a phone button already shows for this action. */
const onPhone = (a: Action) => document.querySelector(`#touch [data-key="${a}"] svg`)!.outerHTML;
/** The picture beside each tab and each setting, by its id. The portals are drawn in their colours. */
const SIGNS = {
  controls: icon(
    '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M7 16h10"/>',
  ),
  picture: icon('<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>'),
  sound: icon(
    '<path d="M11 4.7a.7.7 0 0 0-1.2-.5L6.4 7.6a1.4 1.4 0 0 1-1 .4H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.4a1.4 1.4 0 0 1 1 .4l3.4 3.4a.7.7 0 0 0 1.2-.5zM16 9a5 5 0 0 1 0 6M19.4 18.4a9 9 0 0 0 0-12.8"/>',
  ),
  help: icon(
    '<circle cx="12" cy="12" r="10"/><path d="M9 9.5a3 2.5 0 0 1 6 0c0 2-2 2-3 3.5M12 17h.01"/>',
  ),
  sens: icon('<path d="m12 14 4-4M3.34 19a10 10 0 1 1 17.32 0"/>'),
  invertY: icon('<path d="m21 16-4 4-4-4M17 20V4M3 8l4-4 4 4M7 4v16"/>'),
  forward: icon('<path d="m5 12 7-7 7 7M12 19V5"/>'),
  back: icon('<path d="M12 5v14M19 12l-7 7-7-7"/>'),
  left: icon('<path d="m12 19-7-7 7-7M19 12H5"/>'),
  right: icon('<path d="M5 12h14M12 5l7 7-7 7"/>'),
  jump: onPhone("jump"),
  crouch: onPhone("crouch"),
  use: onPhone("use"),
  first: "",
  second: "",
  hint: icon(
    '<path d="M3 16.3a2 2 0 0 1 .1 1.2L2 20.8A1 1 0 0 0 3.3 22l3.4-1a2 2 0 0 1 1.1.1A10 10 0 1 0 3 16.3M9 9.5a3 2.5 0 0 1 6 0c0 2-2 2-3 3.5M12 17h.01"/>',
  ),
  restart: ICONS.again,
  style: icon(
    '<rect x="2" y="2" width="16" height="6" rx="2"/><path d="M10 16v-2a2 2 0 0 1 2-2h8a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="8" y="16" width="4" height="6" rx="1"/>',
  ),
  quality: icon(
    '<path d="M10.5 3 8 9l4 13 4-13-2.5-6M17 3a2 2 0 0 1 1.6.8l3 4a2 2 0 0 1 0 2.4l-8 11a2 2 0 0 1-3.2 0l-8-11a2 2 0 0 1 0-2.4l3-4A2 2 0 0 1 7 3zM2 9h20"/>',
  ),
  fov: icon(
    '<path d="M2 12.3a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 20 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-20 0"/><circle cx="12" cy="12" r="3"/>',
  ),
  motion: icon(
    '<path d="m16 13 5.2 3.5a.5.5 0 0 0 .8-.4V7.9a.5.5 0 0 0-.8-.4l-5.2 3"/><rect x="2" y="6" width="14" height="12" rx="2"/>',
  ),
  colors: icon(
    '<path d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8zM13.5 6.5h.01M17.5 10.5h.01M6.5 12.5h.01M8.5 7.5h.01"/>',
  ),
  master: icon('<path d="M2 10v3M6 6v11M10 3v18M14 8v7M18 5v13M22 10v3"/>'),
  voice: icon(
    '<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M12 19v3M19 10v2a7 7 0 0 1-14 0v-2"/>',
  ),
  sfx: icon(
    '<path d="M15.9 4a1.5 1.5 0 0 0-2.5-1.6l-9 9A1.5 1.5 0 0 0 5.5 14h4a.5.5 0 0 1 .5.7L8 20a1.5 1.5 0 0 0 2.5 1.6l9-9A1.5 1.5 0 0 0 18.5 10h-4a.5.5 0 0 1-.5-.7z"/>',
  ),
  music: icon(
    '<path d="M21 16V3a1 1 0 0 0-1.3-1l-10 3a1 1 0 0 0-.7 1v13"/><circle cx="18" cy="16" r="3"/><circle cx="6" cy="19" r="3"/>',
  ),
  hints: icon(
    '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5M9 18h6M10 22h4"/>',
  ),
  subtitles: icon(
    '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 15h4M15 15h2M7 11h2M13 11h4"/>',
  ),
  bigText: icon(
    '<path d="m15 16 2.5-7.3a1 1 0 0 1 2 0L22 16M15.7 14h5.6M2 16l4-9.7a.5.5 0 0 1 1 0L11 16M3.3 13h6.4"/>',
  ),
};
type Sign = keyof typeof SIGNS;
// the two portals, in the shape of the style (style.css shows one pair)
const MARK = `<svg viewBox="0 0 44 46" aria-hidden="true" fill="none" stroke-width="5">
  <g class="lab"><ellipse cx="11" cy="23" rx="8" ry="20" stroke="var(--d0)"/><ellipse cx="33" cy="23" rx="8" ry="20" stroke="var(--d1)"/></g>
  <g class="post"><rect x="3" y="3" width="16" height="40" rx="7" stroke="var(--d0)"/><rect x="25" y="3" width="16" height="40" rx="7" stroke="var(--d1)"/></g></svg>`;

const actions = ({ style, colors }: Settings): [Action, string][] => [
  ["forward", "Forward"],
  ["back", "Back"],
  ["left", "Left"],
  ["right", "Right"],
  ["jump", "Jump"],
  ["crouch", "Crouch"],
  ["use", "Pick up, press"],
  ...(["first", "second"] as const).map((a, i): [Action, string] => [
    a,
    `${capital(COLOR_NAMES[colors][i]!)} ${style === "classic" ? "portal" : "door"}`,
  ]),
  ["hint", "Ask Odile for help"],
  ["restart", "Restart level"],
];
const MOUSE: Partial<Record<Action, string>> = { first: "Left click or", second: "Right click or" };
/** A style comes with its own pair of portal colours. */
const inStyle = (s: Settings, style: Style): Settings => ({
  ...s,
  style,
  colors: style === "classic" ? "classic" : "dusk",
  picked: true,
});
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const capital = (s: string) => s[0]!.toUpperCase() + s.slice(1);

export class Menu {
  view: View | null = null;
  private tab: Tab = "controls";
  private home: "title" | "pause" = "title"; // where "back" leads
  private waiting: Action | null = null; // the key being changed
  private el = document.getElementById("menu")!;
  private o: Opts;

  constructor(o: Opts) {
    this.o = o;
    this.el.hidden = true;
    this.el.addEventListener("click", (e) => this.click(e));
    this.el.addEventListener("input", (e) => this.slide(e.target as HTMLInputElement));
    // before the game sees the key
    addEventListener("keydown", (e) => this.key(e), true);
  }

  open(view: View): void {
    if (view === "title" || view === "pause") this.home = view;
    this.view = view;
    this.waiting = null;
    this.draw();
    this.el.scrollTop = 0;
    if (view !== "title")
      this.el.querySelector<HTMLElement>(".go, .level[aria-current], .look, .round")?.focus({
        preventScroll: view !== "levels",
      });
  }

  close(): void {
    this.view = null;
    this.el.hidden = true;
  }

  private draw(): void {
    const { el } = this;
    const v = this.view!;
    el.classList.toggle("full", v === "levels" || v === "settings" || v === "style");
    el.innerHTML = {
      title: () => this.title(),
      style: () => this.looks(),
      pause: () => `<div class="side"><h1>Paused</h1>
        <button class="go" data-do="play">Resume</button>
        <button class="link" data-do="restart">${ICONS.again}Restart level</button>
        ${this.links()}
        <button class="link" data-do="title">${ICONS.home}Title screen</button></div>`,
      levels: () => this.levels(),
      settings: () => this.settings(),
      end: () => `<div class="side"><h1 class="logo">${MARK}The end</h1>
        <p>Thanks for playing. If you liked it, the source is open: change a room and send it back.</p>
        <a class="go" href="${REPO}" target="_blank" rel="noopener">Open on GitHub</a>
        <button class="link" data-do="levels">${ICONS.grid}Levels</button></div>`,
    }[v]();
    el.hidden = false;
  }

  private links(): string {
    return `<button class="link" data-do="levels">${ICONS.grid}Levels</button>
      <button class="link" data-do="settings">${ICONS.sliders}Settings</button>`;
  }

  private title(): string {
    const last = this.o.levels.find((l) => l.no === lastLevel());
    const go =
      last && last.no > 1
        ? `<button class="go" data-level="${last.no}">Continue <small>${last.name}</small></button>`
        : `<button class="go" ${this.o.settings.picked ? 'data-level="1"' : 'data-do="style"'}>Play</button>`;
    return `<div class="side"><h1 class="logo">${MARK}Foldaway</h1>${go}${this.links()}
      <a class="link" href="${REPO}" target="_blank" rel="noopener">${ICONS.github}GitHub</a>
      ${canHold ? "" : '<p class="upright">Turn your phone sideways to see more.</p>'}</div>`;
  }

  /** The first Play: both looks side by side, moving. A click on one starts the game in it. */
  private looks(): string {
    const card = (k: Style, name: string) => {
      const file = `${import.meta.env.BASE_URL}styles/${k}`;
      return `<button class="look" data-look="${k}">
        <video src="${file}.webm" poster="${file}.webp" ${calm ? "" : "autoplay"} muted loop playsinline></video>
        <span>${name}</span></button>`;
    };
    return `<div class="page looks">${this.top("Choose your look")}
      <div class="pair">${card("classic", "Classic")}${card("foldaway", "Foldaway")}</div>
      <p>You can change it later in Settings.</p></div>`;
  }

  private top = (name: string) =>
    `<div class="top"><button class="round" data-do="back" aria-label="Back">${ICONS.back}</button><h1>${name}</h1></div>`;

  private levels(): string {
    const done = new Set(doneLevels());
    const here = this.home === "pause" ? this.o.current() : lastLevel();
    return `<div class="page">${this.top("Levels")}<div class="levels">${this.o.levels
      .map(
        (l) =>
          `<button class="level" data-level="${l.no}" ${l.no === here ? 'aria-current="true"' : ""}>
            <img src="${import.meta.env.BASE_URL}levels/${this.o.settings.style}/${l.name.toLowerCase()}.webp" alt="" loading="lazy" /><span>${l.no}. ${l.name}${
              done.has(l.no) ? ICONS.tick : ""
            }</span></button>`,
      )
      .join("")}</div></div>`;
  }

  private settings(): string {
    const s = this.o.settings;
    const door = (c: number) => `<i style="color:#${c.toString(16).padStart(6, "0")}"></i>`;
    const [first, second] = PALETTES[s.colors].map(door);
    const signs = { ...SIGNS, first, second };
    const row = (id: Sign, label: string, control: string) =>
      `<div class="row"><span>${signs[id]}${label}</span><span>${control}</span></div>`;
    const range = (id: Sign, label: string, v: number, lo: number, hi: number, step: number) =>
      row(
        id,
        label,
        `<input type="range" aria-label="${label}" data-set="${id}" min="${lo}" max="${hi}" step="${step}" value="${v}" style="--v:${((v - lo) / (hi - lo)) * 100}%"><output>${shown(id, v)}</output>`,
      );
    const toggle = (id: Sign, label: string, v: boolean) =>
      row(
        id,
        label,
        `<button class="switch" role="switch" aria-label="${label}" aria-checked="${v}" data-set="${id}"></button>`,
      );
    const pick = (id: Sign, label: string, v: string, all: [string, string][]) =>
      row(
        id,
        label,
        `<span class="pick" role="radiogroup" aria-label="${label}">${all
          .map(
            ([k, t]) =>
              `<button role="radio" aria-checked="${k === v}" data-set="${id}" data-value="${k}">${t}</button>`,
          )
          .join("")}</span>`,
      );
    // each pair drawn as itself; its name is for screen readers
    const pair = (k: keyof typeof PALETTES) =>
      PALETTES[k].map(door).join("") + `<span class="sr">${COLOR_NAMES[k].join(" and ")}</span>`;
    const tabs: Record<Tab, [string, () => string]> = {
      controls: [
        "Controls",
        () =>
          range("sens", touch.on ? "Look speed" : "Mouse speed", s.sens, 0.2, 3, 0.05) +
          toggle("invertY", "Invert up and down", s.invertY) +
          (touch.on ? [] : actions(s))
            .map(([a, name]) =>
              row(
                a,
                name,
                `${MOUSE[a] ?? ""}<button class="key ${this.waiting === a ? "wait" : ""}" data-key="${a}" aria-label="${name}: ${keyName(s.keys[a])}">${
                  this.waiting === a ? "Press a key" : keyName(s.keys[a])
                }</button>`,
              ),
            )
            .join(""),
      ],
      picture: [
        "Picture",
        () =>
          pick("style", this.home === "pause" ? "Style (restarts the level)" : "Style", s.style, [
            ["classic", "Classic"],
            ["foldaway", "Foldaway"],
          ]) +
          pick("quality", "Quality", s.quality, [
            ["auto", "Auto"],
            ["high", "High"],
            ["medium", "Medium"],
            ["low", "Low"],
          ]) +
          range("fov", "Field of view", s.fov, 60, 110, 1) +
          toggle("motion", "Camera motion", s.motion) +
          pick(
            "colors",
            "Portal colours",
            s.colors,
            (Object.keys(PALETTES) as (keyof typeof PALETTES)[]).map((k) => [k, pair(k)]),
          ),
      ],
      sound: [
        "Sound",
        () =>
          range("master", "Everything", s.volumes.master, 0, 1, 0.05) +
          range("voice", "Odile", s.volumes.voice, 0, 1, 0.05) +
          range("sfx", "Effects", s.volumes.sfx, 0, 1, 0.05) +
          range("music", "Music", s.volumes.music, 0, 1, 0.05),
      ],
      help: [
        "Help",
        () =>
          pick("hints", "Hints from Odile", s.hints, [
            ["normal", "Soon"],
            ["relaxed", "Later"],
            ["off", "Only if asked"],
          ]) +
          toggle("subtitles", "Subtitles", s.subtitles) +
          toggle("bigText", "Large text", s.bigText),
      ],
    };
    return `<div class="page narrow">${this.top("Settings")}
      <div class="tabs" role="tablist">${Object.entries(tabs)
        .map(
          ([k, [n]]) =>
            `<button role="tab" aria-selected="${k === this.tab}" data-tab="${k}">${k === "controls" && touch.on ? onPhone("use") : signs[k as Tab]}${n}</button>`,
        )
        .join("")}</div>
      <div role="tabpanel">${tabs[this.tab][1]()}</div>
      <button class="link reset" data-do="reset">${ICONS.again}Reset all settings</button></div>`;
  }

  /** Redraws in place, keeping the keyboard focus where it was. */
  private refresh(focus?: string): void {
    const y = this.el.scrollTop;
    this.draw();
    this.el.scrollTop = y;
    if (focus) this.el.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
  }

  private change(next: Settings): void {
    this.o.settings = next;
    saveSettings(next);
    this.o.onSettings(next);
  }

  private back(): void {
    if (this.view === "levels" || this.view === "settings" || this.view === "style")
      this.open(this.home);
    else if (this.view === "pause") this.o.onPlay(null);
  }

  private click(e: Event): void {
    const b = (e.target as HTMLElement).closest<HTMLElement>("button");
    if (!b) return;
    sfx.tap();
    const s = this.o.settings;
    const { do: act, level, tab, key, set, value, look } = b.dataset;
    if (level) this.o.onPlay(Number(level));
    else if (look) {
      this.change(inStyle(s, look as Style));
      this.o.onPlay(1);
    } else if (tab) {
      this.tab = tab as Tab;
      this.waiting = null;
      this.refresh(`[data-tab="${tab}"]`);
    } else if (key) {
      this.waiting = this.waiting === key ? null : (key as Action);
      this.refresh(`[data-key="${key}"]`);
    } else if (set) {
      this.change(
        set === "style"
          ? inStyle(s, value as Style)
          : { ...s, [set]: value ?? !s[set as "motion"] },
      );
      this.refresh(`[data-set="${set}"]${value ? `[data-value="${value}"]` : ""}`);
    } else if (act === "play") this.o.onPlay(null);
    else if (act === "restart") this.o.onRestart();
    else if (act === "title") this.o.onTitle();
    else if (act === "back") this.back();
    else if (act === "levels" || act === "settings" || act === "style") this.open(act);
    else if (act === "reset") {
      this.change(structuredClone(DEFAULTS));
      this.refresh('[data-do="reset"]');
    }
  }

  private slide(i: HTMLInputElement): void {
    const id = i.dataset.set!;
    const v = Number(i.value);
    i.style.setProperty("--v", `${((v - Number(i.min)) / (Number(i.max) - Number(i.min))) * 100}%`);
    i.nextElementSibling!.textContent = shown(id, v);
    const s = this.o.settings;
    this.change(id in s.volumes ? { ...s, volumes: { ...s.volumes, [id]: v } } : { ...s, [id]: v });
  }

  private key(e: KeyboardEvent): void {
    if (!this.view) return;
    if (this.waiting) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const a = this.waiting;
      this.waiting = null;
      if (e.code !== "Escape")
        this.change({ ...this.o.settings, keys: rebind(this.o.settings.keys, a, e.code) });
      this.refresh(`[data-key="${a}"]`);
    } else if (e.code === "Escape") {
      e.stopImmediatePropagation();
      this.back();
    }
  }
}

const shown = (id: string, v: number) =>
  id === "sens"
    ? v.toFixed(2)
    : id === "fov"
      ? `${v}°`
      : v === 0
        ? "Off"
        : `${Math.round(v * 100)}%`;
