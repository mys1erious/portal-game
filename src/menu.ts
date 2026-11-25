// Start / pause / end menu, settings and saved progress (localStorage, this browser only).

export type Settings = { sens: number; fov: number; volume: number };
type Save = { done: number[] } & Settings;

const KEY = "portal-game.v1";
const DEFAULTS: Save = { done: [], sens: 1, fov: 75, volume: 0.6 };

export function load(): Save {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Save>) };
  } catch {
    return { ...DEFAULTS }; // unreadable save: start fresh
  }
}

function store(s: Save): void {
  localStorage.setItem(KEY, JSON.stringify(s));
}

export function markDone(level: number): void {
  const s = load();
  if (!s.done.includes(level)) store({ ...s, done: [...s.done, level] });
}

type Opts = {
  levels: { name: string; hint: string }[];
  current: number;
  onPlay: () => void;
  onSettings: (s: Settings) => void;
};

/** Builds the menu into #msg; `show` opens it as the start, pause or end screen. */
export function menu(o: Opts): { show(kind: "start" | "pause" | "end", note?: string): void } {
  const msg = document.getElementById("msg")!;
  const hud = document.getElementById("hud")!;
  const s = load();
  o.onSettings(s);

  const slider = (id: keyof Settings, label: string, min: number, max: number, step: number) =>
    `<label>${label} <input type="range" id="set-${id}" min="${min}" max="${max}" step="${step}" value="${s[id]}"></label>`;

  function show(kind: "start" | "pause" | "end", note = ""): void {
    const done = load().done;
    const lv = o.levels[o.current - 1]!;
    const title =
      kind === "end"
        ? "Test track complete"
        : `${kind === "pause" ? "Paused · " : ""}${o.current}. ${lv.name}`;
    const sub = kind === "end" ? note : lv.hint;
    msg.innerHTML = `
      <h1>${title}</h1>
      <p>${sub}</p>
      ${kind === "end" ? "" : `<button id="play">${kind === "pause" ? "Resume" : "Play"}</button>`}
      <div class="levels">${o.levels
        .map(
          (l, i) =>
            `<a href="?level=${i + 1}" class="${i + 1 === o.current ? "here" : ""}">${i + 1}. ${l.name}${done.includes(i + 1) ? " ✓" : ""}</a>`,
        )
        .join("")}</div>
      <details><summary>Settings</summary>
        ${slider("sens", "Mouse", 0.2, 3, 0.1)}
        ${slider("fov", "Field of view", 60, 110, 1)}
        ${slider("volume", "Volume", 0, 1, 0.05)}
      </details>
      <small>WASD move · Space jump · Ctrl/C crouch · Left/Right click portals · E pick up/drop · R restart · Esc pause</small>`;
    hud.hidden = false;
    document.getElementById("play")?.addEventListener("click", o.onPlay);
    for (const id of ["sens", "fov", "volume"] as const)
      document.getElementById(`set-${id}`)!.addEventListener("input", (e) => {
        const next = { ...load(), [id]: Number((e.target as HTMLInputElement).value) };
        store(next);
        o.onSettings(next);
      });
  }
  return { show };
}
