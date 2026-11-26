// On-screen key hints, as Portal does them: its eight `env_hudhint` messages (portal_english.txt),
// shown by the same triggers and timers as Valve's maps (entity lumps of testchmb_a_00/01/04/07/11).
// A hint fades after 10 s (HudAnimations "HintMessageShow"); repeating ones come back every 12 s
// until you do the thing.

export type Hint = "move" | "jump" | "use" | "drop" | "switch" | "duck" | "blue" | "orange";

export const HINT_TEXT: Record<Hint, [key: string, text: string]> = {
  move: ["W A S D", "TO MOVE"],
  jump: ["SPACE", "TO JUMP"],
  use: ["E", "TO PICK UP AN OBJECT"],
  drop: ["E", "TO DROP AN OBJECT"],
  switch: ["E", "TO USE"],
  duck: ["CTRL", "TO CROUCH"],
  blue: ["LEFT CLICK", "TO PLACE THE BLUE PORTAL"],
  orange: ["RIGHT CLICK", "TO PLACE THE ORANGE PORTAL"],
};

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
