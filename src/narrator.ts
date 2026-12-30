import { SCRIPTS, allLines, type Part, type Script } from "./script";
import type { Style } from "./settings";

// Odile's voice: what to say when, one line at a time, always with a subtitle. Recordings live in
// public/voice (made by scripts/voice.mjs); a line without one is shown as text only.

export type Pace = "relaxed" | "normal" | "off";
/** Seconds on one step before she nudges, and before she tells you. */
const WAIT: Record<Pace, [number, number]> = {
  normal: [35, 80],
  relaxed: [75, 160],
  off: [Infinity, Infinity],
};
const ASIDE_GAP = 45; // seconds between remarks: a joke at every death gets old fast

type Out = {
  subtitle(text: string | null): void;
  /** Plays a line; resolves when it is over. `null` when there is no recording. */
  play(id: string): Promise<{ ended: Promise<void>; stop(): void } | null>;
};

const ids = new Map(allLines().map((l) => [`${l.id.split("/")[0]}/${l.text}`, l.id]));
/** How long a line without a recording stays up: a calm reading speed (17 characters/s). */
export const readingTime = (text: string) => Math.max(2.2, text.length / 15);

export class Narrator {
  pace: Pace = "normal";
  style: Style = "classic";
  private part: Part | null = null;
  private stepNo = 0;
  private t = 0; // seconds on this step
  private said = 0; // how much of this step's help was given: 0 none, 1 nudge, 2 all
  private queue: string[] = [];
  private line: string | null = null; // being said now
  private paused = false;
  private stop: (() => void) | null = null;
  private run = 0; // which chain of lines is current; an older one falls silent
  private lastAside = -ASIDE_GAP;
  private clock = 0;
  private aside = new Map<string, number>();
  busy = false;

  private out: Out;
  private isOn: (signal: string) => boolean = () => false;
  constructor(out: Out) {
    this.out = out;
  }

  /** A new level: she greets you, and whatever she was saying is dropped. */
  enter(level: string, isOn: (signal: string) => boolean): void {
    this.hush();
    this.part = SCRIPTS[this.style].levels[level] ?? null;
    this.isOn = isOn;
    this.stepNo = this.t = this.said = 0;
    if (this.part) this.say(...this.part.intro);
  }

  /** Advances by `dt` played seconds. */
  tick(dt: number): void {
    this.clock += dt;
    const step = this.part?.steps[this.stepNo];
    if (!step) return;
    if (step.until?.every((id) => this.isOn(id)) && this.stepNo < this.part!.steps.length - 1) {
      this.stepNo++;
      this.t = this.said = 0;
      return;
    }
    if (this.busy) return; // the clock on a hint starts when she stops talking
    this.t += dt;
    const [nudge, tell] = WAIT[this.pace];
    if ((this.said === 0 && this.t > nudge) || (this.said === 1 && this.t > tell)) this.help();
  }

  /** The next bit of help for where you are now; asked again after the last, she repeats it. */
  help(): void {
    const step = this.part?.steps[this.stepNo];
    if (!step) return;
    this.hush();
    this.say(this.said === 0 ? step.nudge : step.tell);
    this.said = Math.min(2, this.said + 1);
  }

  /** A remark about something that just happened, if she isn't busy and it has been a while. */
  remark(kind: keyof Script["asides"]): void {
    if (this.busy || this.clock - this.lastAside < ASIDE_GAP) return;
    const list = SCRIPTS[this.style].asides[kind];
    const n = this.aside.get(kind) ?? 0;
    if (kind === "portal" && n > 0) return; // once is enough
    this.aside.set(kind, n + 1);
    this.lastAside = this.clock;
    this.say(list[n % list.length]!);
  }

  ending(): void {
    this.hush();
    this.part = null;
    this.say(...SCRIPTS[this.style].ending);
  }

  /** Silent while the game is paused; then she says the line she was on again, and goes on. */
  pause(on: boolean): void {
    if (on === this.paused) return;
    this.paused = on;
    if (on) {
      const rest = this.line ? [this.line, ...this.queue] : this.queue;
      this.hush();
      this.queue = rest;
    } else if (this.queue.length) void this.speak();
  }

  hush(): void {
    this.run++;
    this.line = null;
    this.queue = [];
    this.stop?.();
    this.stop = null;
    this.busy = false;
    this.out.subtitle(null);
  }

  private say(...lines: string[]): void {
    this.queue.push(...lines);
    if (!this.busy && !this.paused) void this.speak();
  }

  private async speak(): Promise<void> {
    const run = this.run;
    this.busy = true;
    for (let text = this.queue.shift(); text; text = this.queue.shift()) {
      this.line = text;
      const id = ids.get(`${this.style}/${text}`);
      const clip = id ? await this.out.play(id).catch(() => null) : null;
      if (run !== this.run) return clip?.stop();
      this.out.subtitle(text);
      this.stop = clip?.stop ?? null;
      const least = clip ? 0 : readingTime(text) * 1000;
      await Promise.all([clip?.ended, new Promise((r) => setTimeout(r, least))]);
      if (run !== this.run) return;
      await new Promise((r) => setTimeout(r, 250)); // a breath between sentences
      if (run !== this.run) return;
    }
    this.busy = false;
    this.line = this.stop = null;
    this.out.subtitle(null);
  }
}
