import { classic } from "./scripts/classic";
import { foldaway } from "./scripts/foldaway";
import type { Style } from "./settings";

// What Odile says, one script per style.
//
// Each level has an opening and one or more steps. A step is over once every signal in `until`
// is on (none: the way out). While it lasts she first nudges, and later, if you are still there,
// tells you plainly. A nudge points at what matters; only `tell` gives the answer.
//
// After changing a line, run `npm run voice` to record it (see scripts/voice.mjs).

export type Step = { until?: string[]; nudge: string; tell: string };
export type Part = { intro: string[]; steps: Step[] };
export type Script = {
  levels: Record<string, Part>;
  /** Said in reply to something that happens, at most now and then. */
  asides: Record<"died" | "flung" | "portal", string[]>;
  ending: string[];
};

export const SCRIPTS: Record<Style, Script> = { classic, foldaway };

/** Every line with the file name of its recording. */
export function allLines(): { id: string; text: string }[] {
  const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const out: { id: string; text: string }[] = [];
  for (const [style, { levels, asides, ending }] of Object.entries(SCRIPTS)) {
    const seen = new Map<string, string>(); // a line used twice is recorded once
    const add = (text: string, id: string) => {
      if (!seen.has(text)) seen.set(text, `${style}/${id}`);
    };
    for (const [name, { intro, steps }] of Object.entries(levels)) {
      intro.forEach((t, i) => add(t, `${slug(name)}-intro-${i + 1}`));
      steps.forEach((s, i) => {
        add(s.nudge, `${slug(name)}-${i + 1}-nudge`);
        add(s.tell, `${slug(name)}-${i + 1}-tell`);
      });
    }
    for (const [k, list] of Object.entries(asides)) list.forEach((t, i) => add(t, `${k}-${i + 1}`));
    ending.forEach((t, i) => add(t, `ending-${i + 1}`));
    for (const [text, id] of seen) out.push({ id, text });
  }
  return out;
}
