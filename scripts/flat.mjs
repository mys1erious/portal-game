// Turns speech into a machine's: every syllable is held on one note of a small set, so the pitch
// moves in steps instead of curves, while the words and their timing stay as they were spoken.
// Pitch-synchronous overlap-add: the voice is cut into grains one vocal period apart, and the
// grains are laid down again at the distance the new note asks for.

const HOP = 0.005; // seconds between pitch readings
const STEP = [-5, -3, 0, 2, 4]; // the notes, in semitones from the speaker's usual pitch
const LEAN = 0.7; // how much of the spoken rise and fall is kept before it snaps to a note

/** The pitch at every HOP in Hz, 0 where there is none. */
export function pitch(x, rate) {
  const [lo, hi] = [Math.floor(rate / 420), Math.ceil(rate / 110)];
  const win = Math.round(rate * 0.022);
  const out = [];
  for (let at = 0; at + win + hi < x.length; at += Math.round(HOP * rate)) {
    let own = 0;
    for (let i = 0; i < win; i++) own += x[at + i] ** 2;
    let [best, lag] = [0, 0];
    const score = new Float32Array(hi + 1);
    if (own / win > 1e-5)
      for (let d = lo; d <= hi; d++) {
        let [ab, bb] = [0, 0];
        for (let i = 0; i < win; i++) {
          ab += x[at + i] * x[at + i + d];
          bb += x[at + i + d] ** 2;
        }
        score[d] = ab / Math.sqrt(own * bb + 1e-12);
        if (score[d] > best) [best, lag] = [score[d], d];
      }
    // the shortest period that fits nearly as well: never an octave too low
    for (let d = lo + 1; d < lag; d++)
      if (score[d] > best * 0.92 && score[d] >= score[d - 1] && score[d] >= score[d + 1]) {
        lag = d;
        break;
      }
    out.push(best > 0.62 ? rate / lag : 0);
  }
  // drop single wrong readings
  return out.map((f, i) => {
    const near = out.slice(Math.max(0, i - 3), i + 4).filter(Boolean).sort((a, b) => a - b); // prettier-ignore
    return f && near.length > 2 ? near[near.length >> 1] : 0;
  });
}

/** What each reading should be instead: one held note at a time. */
export function notes(f0) {
  const voiced = f0.filter(Boolean).sort((a, b) => a - b);
  const home = voiced[voiced.length >> 1] ?? 200;
  const out = [...f0];
  const settle = Math.round(0.09 / HOP); // a note lasts at least this long
  for (let i = 0; i < f0.length;) {
    if (!f0[i]) {
      i++;
      continue;
    }
    let to = i;
    let sum = 0;
    const mean = () => sum / (to - i);
    const semis = (f) => 12 * Math.log2(f / home);
    while (to < f0.length && f0[to]) {
      if (to - i >= settle && Math.abs(semis(f0[to]) - mean()) > 2.2) break;
      sum += semis(f0[to]);
      to++;
    }
    const want = mean() * LEAN;
    const step = STEP.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a));
    out.fill(home * 2 ** (step / 12), i, to);
    i = to;
  }
  return out;
}

export function flatten(x, rate) {
  const f0 = pitch(x, rate);
  const want = notes(f0);
  const read = (list, at) => list[Math.min(list.length - 1, Math.floor(at / rate / HOP))] || 0;

  // where each vocal period of the recording starts: on its loudest swing
  const marks = [];
  for (let at = 0; at < x.length;) {
    const f = read(f0, at);
    const gap = f ? rate / f : rate * HOP;
    if (f) {
      const reach = marks.at(-1)?.f ? gap * 0.18 : gap * 0.5;
      let top = Math.round(at);
      for (let i = Math.max(0, Math.round(at - reach)); i < at + reach && i < x.length; i++)
        if (x[i] > x[top]) top = i;
      at = Math.max(top, (marks.at(-1)?.at ?? -1) + 1);
    }
    marks.push({ at: Math.round(at), gap, f });
    at += gap;
  }

  const out = new Float32Array(x.length);
  const sum = new Float32Array(x.length);
  let k = 0;
  for (let at = 0; at < x.length;) {
    while (k + 1 < marks.length && Math.abs(marks[k + 1].at - at) <= Math.abs(marks[k].at - at))
      k++;
    const m = marks[k];
    const half = Math.round(m.gap);
    for (let i = -half; i <= half; i++) {
      const [from, to] = [m.at + i, Math.round(at) + i];
      if (from < 0 || to < 0 || from >= x.length || to >= x.length) continue;
      const w = 0.5 + 0.5 * Math.cos((Math.PI * i) / half);
      out[to] += x[from] * w;
      sum[to] += w;
    }
    at += m.f ? rate / (read(want, at) || m.f) : m.gap;
  }
  return out.map((v, i) => v / Math.max(sum[i], 0.5));
}
