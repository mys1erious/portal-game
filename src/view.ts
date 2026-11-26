// Smooths the eye height the way Source does (SDK 2013, 3e957b70):
// - crouching eases the eye down over TIME_TO_DUCK 0.4 s and up over TIME_TO_UNDUCK 0.2 s on
//   SimpleSpline (shareddefs.h, gamemovement.cpp);
// - stepping up or down a step while on still ground, the eye follows at 150 u/s and never more
//   than 18 u behind (CBasePlayer::SmoothViewOnStairs, baseplayer_shared.cpp).

const U = 0.01905;
export const TIME_TO_DUCK = 0.4;
export const TIME_TO_UNDUCK = 0.2;
const STAIR_SPEED = 150 * U;
const STEP_SIZE = 18 * U;

/** Source's SimpleSpline: 3x² - 2x³. */
export const spline = (x: number) => x * x * (3 - 2 * x);

export class EyeSmoother {
  private shown: number | null = null; // eye height last drawn
  private crouching = false;
  private duckFrom = 0; // offset when the duck started
  private duckT = 0;
  private duckDur = 0;
  private oldY: number | null = null; // stair-smoothed body height

  /** A teleport or respawn: drop all smoothing. */
  snap(): void {
    this.shown = null;
    this.oldY = null;
    this.duckDur = 0;
  }

  /** Eye height to draw, given the real eye height this frame. */
  update(
    eye: number,
    dt: number,
    { crouching, grounded, still }: { crouching: boolean; grounded: boolean; still: boolean },
  ): number {
    if (this.shown !== null && crouching !== this.crouching) {
      this.duckFrom = this.shown - eye; // keep the view where it was, then ease in
      this.duckT = 0;
      this.duckDur = crouching ? TIME_TO_DUCK : TIME_TO_UNDUCK;
    }
    this.crouching = crouching;
    let y = eye;
    if (this.duckT < this.duckDur) {
      this.duckT = Math.min(this.duckDur, this.duckT + dt);
      y += this.duckFrom * (1 - spline(this.duckT / this.duckDur));
      this.oldY = eye;
    } else if (grounded && still && this.oldY !== null && this.oldY !== eye) {
      const dir = eye > this.oldY ? 1 : -1;
      this.oldY += dt * STAIR_SPEED * dir;
      if (dir > 0) this.oldY = Math.max(Math.min(this.oldY, eye), eye - STEP_SIZE);
      else this.oldY = Math.min(Math.max(this.oldY, eye), eye + STEP_SIZE);
      y += this.oldY - eye;
    } else this.oldY = eye;
    this.shown = y;
    return y;
  }
}
