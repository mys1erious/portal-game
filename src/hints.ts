import { COLOR_NAMES, type Action, type Settings } from "./settings";

// On-screen key hints: which key does what, shown the first time you need it. A hint fades after
// 10 s; repeating ones come back every 12 s until you do the thing.

export type Hint = "move" | "jump" | "use" | "drop" | "switch" | "duck" | "blue" | "orange";

/** The controls a hint names ("left"/"right mouse": its buttons) and what they do. */
export function hintText(
  h: Hint,
  { style, colors }: Pick<Settings, "style" | "colors">,
): [keys: (Action | "left mouse" | "right mouse")[], text: string] {
  const [a, b] = COLOR_NAMES[colors];
  const lab = style === "classic";
  const noun = lab ? "portal" : "door";
  switch (h) {
    case "move":
      return [["forward", "left", "back", "right"], "Move"];
    case "jump":
      return [["jump"], "Jump"];
    case "use":
      return [["use"], "Pick up"];
    case "drop":
      return [["use"], "Put down"];
    case "switch":
      return [["use"], lab ? "Press the button" : "Ring the bell"];
    case "duck":
      return [["crouch"], "Crouch"];
    case "blue":
      return [["left mouse"], `Open the ${a} ${noun}`];
    case "orange":
      return [["right mouse"], `Open the ${b} ${noun}`];
  }
}

export const SHOW_FOR = 10;
export const REPEAT = 12;

type Rule = { hint: Hint; next: number; every: number; until: () => boolean };

/** Schedules hints; `show` gets the hint to put up, or null to take it down. */
export class Hints {
  private rules: Rule[] = [];
  private t = 0;
  current: Hint | null = null;
  private shownAt = 0;

  private show: (h: Hint | null) => void;
  constructor(show: (h: Hint | null) => void) {
    this.show = show;
  }

  /** Show `hint` after `delay` s, again every `every` s (0: once), until `until()` is true. */
  add(hint: Hint, delay = 0, every = 0, until: () => boolean = () => false): void {
    this.rules.push({ hint, next: this.t + delay, every, until });
  }

  step(dt: number): void {
    this.t += dt;
    for (const r of this.rules.slice()) {
      const shown = r.next === Infinity; // a one-off already up: watched until it goes
      if (r.until() || (shown && this.current !== r.hint)) {
        this.rules.splice(this.rules.indexOf(r), 1);
        if (this.current === r.hint) this.set(null);
      } else if (this.t >= r.next) {
        this.set(r.hint);
        r.next = r.every ? r.next + r.every : Infinity;
      }
    }
    if (this.current && this.t - this.shownAt >= SHOW_FOR) this.set(null);
  }

  private set(h: Hint | null): void {
    this.current = h;
    this.shownAt = this.t;
    this.show(h);
  }
}
