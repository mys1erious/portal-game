import nipplejs from "nipplejs";

// Playing with two thumbs, laid out as Apple's game guide asks and as Portal's Android port does it:
// a stick appears where the left thumb lands, a drag on the right turns the view. nipplejs follows
// the fingers; the buttons are in main.ts, where they act as keys.

/** Set by the last press on a menu: a finger gets the touch controls, a mouse does not. */
export const touch = { on: matchMedia("(pointer: coarse)").matches };

/** Android can fill the screen and hold it sideways. An iPhone lets no web page do either. */
export const canHold = "lock" in (screen.orientation ?? {});
export async function holdSideways(): Promise<void> {
  if (!canHold) return;
  try {
    await document.documentElement.requestFullscreen({ navigationUI: "hide" });
    await screen.orientation.lock("landscape");
  } catch {
    // refused: play in the page, whichever way the phone is held
  }
}

export function thumbs(
  stick: HTMLElement,
  look: HTMLElement,
  move: (right: number, forward: number) => void,
  turn: (dx: number, dy: number) => void,
): void {
  const left = nipplejs.create({ zone: stick, follow: true, size: 116, fadeTime: 100 });
  left.on("move", ({ data }) => move(data.vector.x, data.vector.y));
  left.on("end", () => move(0, 0));
  const right = nipplejs.create({ zone: look, dataOnly: true, multitouch: true });
  right.on("move", ({ data: { instance, raw } }) => {
    // the centre follows the finger, so its offset is what the finger moved since the last event
    turn(raw.position.x - instance.position.x, raw.position.y - instance.position.y);
    instance.position = raw.position;
  });
}
