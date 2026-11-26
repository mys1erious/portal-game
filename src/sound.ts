// Every sound is synthesised here with the Web Audio API: oscillators and filtered noise, no
// audio files. The context starts on the first click (browsers block audio before a gesture).

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let volume = 0.6;

function ac(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = volume;
    master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return ctx;
}

/** Call from a click or key press: starts audio and the room's hum. */
export function unlock(): void {
  const c = ac();
  if (c.state !== "running") void c.resume().then(hum);
}

export function setVolume(v: number): void {
  volume = v;
  if (master) master.gain.value = v;
}

const live = () => ctx?.state === "running";

/** A gain envelope: quick attack, exponential fall to silence over `dur`. */
function env(c: AudioContext, at: number, dur: number, peak: number): GainNode {
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(peak, at + Math.min(0.01, dur / 4));
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  g.connect(master!);
  return g;
}

function tone(
  f0: number,
  f1: number,
  dur: number,
  type: OscillatorType = "sine",
  peak = 0.25,
  delay = 0,
) {
  if (!live()) return;
  const c = ctx!;
  const at = c.currentTime + delay;
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, at);
  o.frequency.exponentialRampToValueAtTime(f1, at + dur);
  o.connect(env(c, at, dur, peak));
  o.start(at);
  o.stop(at + dur + 0.05);
}

function noise(
  dur: number,
  type: BiquadFilterType,
  f0: number,
  f1: number,
  peak = 0.25,
  q = 1,
  delay = 0,
) {
  if (!live()) return;
  const c = ctx!;
  const at = c.currentTime + delay;
  const src = c.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const f = c.createBiquadFilter();
  f.type = type;
  f.Q.value = q;
  f.frequency.setValueAtTime(f0, at);
  f.frequency.exponentialRampToValueAtTime(f1, at + dur);
  src.connect(f).connect(env(c, at, dur, peak));
  src.start(at, Math.random() * 0.5);
  src.stop(at + dur + 0.05);
}

/** The lab's background: two detuned low tones and a faint air hiss. */
function hum(): void {
  const c = ctx!;
  const g = c.createGain();
  g.gain.value = 0.035;
  g.connect(master!);
  for (const f of [55, 55.4, 110.3]) {
    const o = c.createOscillator();
    o.frequency.value = f;
    o.connect(g);
    o.start();
  }
  const src = c.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const lp = c.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 400;
  const ng = c.createGain();
  ng.gain.value = 0.25;
  src.connect(lp).connect(ng).connect(g);
  src.start();
}

export const sfx = {
  fire: (i: number) => {
    const base = i === 0 ? 1 : 0.8; // orange a little lower
    tone(1400 * base, 300 * base, 0.18, "triangle", 0.2);
    noise(0.15, "bandpass", 3000, 800, 0.12, 2);
  },
  open: () => {
    noise(0.35, "bandpass", 300, 2500, 0.18, 3);
    tone(220, 440, 0.3, "sine", 0.08);
  },
  bad: () => tone(180, 120, 0.15, "square", 0.06), // shot on a surface that won't take a portal
  fizzle: () => {
    noise(0.5, "highpass", 2000, 6000, 0.15);
    tone(600, 80, 0.45, "sawtooth", 0.05);
  },
  enter: () => noise(0.3, "lowpass", 3000, 200, 0.2),
  pickup: () => tone(300, 600, 0.12, "sine", 0.12),
  drop: () => tone(500, 220, 0.12, "sine", 0.1),
  button: (down: boolean) => {
    tone(down ? 140 : 110, down ? 60 : 50, 0.2, "sine", 0.3);
    noise(0.05, "lowpass", 800, 300, 0.2);
    tone(down ? 880 : 440, down ? 880 : 440, 0.15, "sine", 0.06, 0.08);
  },
  door: () => noise(0.8, "lowpass", 400, 150, 0.15, 2),
  bounce: () => tone(900, 500, 0.1, "square", 0.05),
  catch: () => {
    for (const [k, f] of [523, 659, 784].entries()) tone(f, f, 0.3, "sine", 0.12, k * 0.1);
  },
  death: () => {
    tone(200, 40, 0.8, "sawtooth", 0.15);
    noise(0.6, "lowpass", 1200, 100, 0.2);
  },
  turretShot: () => noise(0.06, "bandpass", 2500, 1200, 0.15, 1.5),
  turretOff: () => tone(600, 90, 0.7, "square", 0.06),
  land: () => noise(0.12, "lowpass", 400, 100, 0.25),
  tick: () => tone(1800, 1800, 0.03, "square", 0.05), // pedestal timer
  gun: () => {
    tone(200, 800, 0.4, "triangle", 0.12);
    noise(0.3, "bandpass", 1500, 4000, 0.08, 2);
  },
  lock: () => tone(1200, 1200, 0.08, "sine", 0.08), // rocket turret locking on
  rocket: () => noise(0.6, "bandpass", 600, 200, 0.2, 1),
  boom: () => {
    noise(0.9, "lowpass", 900, 60, 0.35);
    tone(90, 30, 0.8, "sine", 0.3);
  },
  glass: () => noise(0.4, "highpass", 4000, 9000, 0.2),
  burn: () => noise(1.2, "lowpass", 600, 200, 0.2, 1),
  elevator: () => {
    tone(60, 45, 1.6, "sawtooth", 0.06);
    noise(1.6, "lowpass", 300, 120, 0.15);
  },
};
