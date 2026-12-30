import type { Matrix4, Vector3 } from "three";
import type { Style } from "./settings";
import { RATE, chamber, draw, takes, type Ears, type Sound } from "./synth";

// Plays everything you hear. Effects are drawn by synth.ts and the music is played live, no audio
// files (only the narrator's voice is recorded, see narrator.ts). The context starts on the first
// click (browsers block audio before a gesture).

export type Bus = "sfx" | "voice" | "music";
export type Volumes = { master: number } & Record<Bus, number>;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let duck: GainNode | null = null; // music dips under the voice
const bus = {} as Record<Bus, GainNode>;
let volumes: Volumes = { master: 0.8, sfx: 0.8, voice: 1, music: 0.5 };

function ac(): AudioContext {
  if (ctx) return ctx;
  const c = (ctx = new AudioContext());
  noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

  master = c.createGain();
  const limit = c.createDynamicsCompressor(); // many sounds at once must not clip
  master.connect(limit).connect(c.destination);
  for (const b of ["sfx", "voice", "music"] as const) bus[b] = c.createGain();
  const room = c.createConvolver();
  const [left, right] = chamber(c.sampleRate);
  const tail = c.createBuffer(2, left!.length, c.sampleRate);
  tail.copyToChannel(left!, 0);
  tail.copyToChannel(right!, 1);
  room.buffer = tail;
  const wet = c.createGain();
  wet.gain.value = 0.42;
  bus.sfx.connect(master);
  bus.sfx.connect(room).connect(wet).connect(master);
  duck = c.createGain();
  bus.music.connect(duck).connect(master);
  const airy = c.createGain();
  airy.gain.value = 0.5;
  duck.connect(airy).connect(room);
  // the building's speakers: no lows, a little nasal, and the room around them
  const hp = c.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 210;
  const mid = c.createBiquadFilter();
  mid.type = "peaking";
  mid.frequency.value = 1900;
  mid.gain.value = 4;
  bus.voice.connect(hp).connect(mid).connect(master);
  const far = c.createGain();
  far.gain.value = 0.1;
  mid.connect(far).connect(room);
  setVolumes(volumes);
  return c;
}

/** Call from a click or key press: starts audio, the room tone and the music. */
export function unlock(): void {
  // it may be running already: decoding a voice line after an earlier click starts it
  void ac()
    .resume()
    .then(() => {
      if (started) return;
      started = true;
      hum();
      music();
      warm();
    });
}
let started = false;

export function setVolumes(v: Volumes): void {
  volumes = v;
  if (!ctx) return;
  const set = (g: GainNode, to: number) => g.gain.setTargetAtTime(to, ctx!.currentTime, 0.03);
  set(master!, v.master);
  for (const b of ["sfx", "voice", "music"] as const) set(bus[b], v[b]);
}

/** Plays a recorded clip on the voice bus. Resolves when it ends; `stop` cuts it short. */
export function playVoice(clip: AudioBuffer): { ended: Promise<void>; stop(): void } {
  const c = ac();
  const src = c.createBufferSource();
  src.buffer = clip;
  src.connect(bus.voice);
  duck!.gain.setTargetAtTime(0.35, c.currentTime, 0.15);
  const ended = new Promise<void>((done) => {
    src.onended = () => {
      duck!.gain.setTargetAtTime(1, c.currentTime, 0.6);
      done();
    };
  });
  src.start();
  return { ended, stop: () => src.stop() };
}
export const decode = (data: ArrayBuffer) => ac().decodeAudioData(data);

const live = () => ctx?.state === "running";

// --- where a sound is: louder near you, to the side it is on --------------------------------
const ear = { x: 0, y: 0, z: 0, rx: 1, ry: 0, rz: 0 };
export function listen(m: Matrix4): void {
  const e = m.elements;
  [ear.x, ear.y, ear.z] = [e[12]!, e[13]!, e[14]!];
  [ear.rx, ear.ry, ear.rz] = [e[0]!, e[1]!, e[2]!];
}

// --- effects: drawn once by a worker, then only played -------------------------------------------
const drawn = new Map<string, AudioBuffer>();
function keep(name: Sound, n: number, [left, right]: Ears): AudioBuffer {
  const b = new AudioBuffer({ numberOfChannels: 2, length: left.length, sampleRate: RATE });
  b.copyToChannel(left, 0);
  b.copyToChannel(right, 1);
  drawn.set(name + n, b);
  return b;
}
/** Not there yet: drawn on the spot. */
const take = (name: Sound, n: number) => drawn.get(name + n) ?? keep(name, n, draw(name, n));

function warm(): void {
  const w = new Worker(new URL("./synth.worker.ts", import.meta.url), { type: "module" });
  w.onmessage = (e: MessageEvent<[Sound, number, Ears]>) => keep(...e.data);
}

const latest = new Map<Sound, number>();
function play(name: Sound, at?: Vector3, loud = 1): void {
  if (!live()) return;
  const c = ctx!;
  const src = c.createBufferSource();
  // never the same take twice in a row, and never at quite the same pitch
  const n = takes(name);
  const pick = n > 1 ? ((latest.get(name) ?? 0) + 1 + Math.floor(Math.random() * (n - 1))) % n : 0;
  latest.set(name, pick);
  src.buffer = take(name, pick);
  if (n > 1) src.playbackRate.value = 0.97 + Math.random() * 0.06;
  const g = c.createGain();
  let end: AudioNode = src.connect(g);
  g.gain.value = loud;
  if (at) {
    const [x, y, z] = [at.x - ear.x, at.y - ear.y, at.z - ear.z];
    const d = Math.hypot(x, y, z) || 1;
    g.gain.value *= Math.min(1, 4 / (1.5 + d));
    const pan = c.createStereoPanner();
    pan.pan.value = ((x * ear.rx + y * ear.ry + z * ear.rz) / d) * 0.7;
    end = g.connect(pan);
  }
  end.connect(bus.sfx);
  src.start();
}

/** The building's background: two detuned low tones and a faint air hiss. */
function hum(): void {
  const c = ctx!;
  const g = c.createGain();
  g.gain.value = 0.03;
  g.connect(bus.sfx);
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

// --- music: endless and slow, so it never repeats and never insists. The post office has a warm
// waiting-room tune; the lab a cold one: open fifths over a held low note, and glassy notes far off.
type Score = {
  chords: number[][];
  bar: number; // seconds a chord lasts
  tone: number; // lowpass, Hz
  high: number[]; // what the single notes multiply a chord note by
  often: number;
  ring: number; // seconds a single note lasts
};
const SCORES: Record<Style, Score> = {
  foldaway: {
    chords: [
      [146.8, 220, 261.6, 329.6], // Dm9
      [130.8, 196, 246.9, 329.6], // Cmaj7
      [116.5, 174.6, 220, 293.7], // Bbmaj7
      [110, 164.8, 246.9, 293.7], // Asus
    ],
    bar: 7,
    tone: 1100,
    high: [2, 4],
    often: 0.42,
    ring: 1.6,
  },
  classic: {
    chords: [
      [73.4, 110, 220, 329.6], // D, open, with a ninth
      [73.4, 116.5, 233.1, 293.7], // Bb over D
      [73.4, 98, 196, 311.1], // Gm, a flat sixth above
      [73.4, 110, 207.7, 277.2], // A over D: unresolved
    ],
    bar: 11,
    tone: 760,
    high: [4, 4, 8],
    often: 0.24,
    ring: 3.4,
  },
};
let mood: Style = "classic";
export const setMood = (style: Style) => void (mood = style);
function music(): void {
  const c = ctx!;
  const soft = c.createBiquadFilter();
  soft.type = "lowpass";
  soft.connect(bus.music);
  let bar = 0;
  let next = c.currentTime + 1.5;
  const note = (
    f: number,
    at: number,
    dur: number,
    peak: number,
    type: OscillatorType,
    rise: number,
    to: AudioNode = soft,
  ) => {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.value = f;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(peak, at + rise);
    g.gain.setTargetAtTime(0, at + Math.max(rise, dur * 0.55), dur * 0.22);
    o.connect(g).connect(to);
    o.start(at);
    o.stop(at + dur * 2);
  };
  const plan = () => {
    const { chords, bar: long, tone, high, often, ring } = SCORES[mood];
    soft.frequency.setTargetAtTime(tone, c.currentTime, 0.5);
    // a background tab may wake up late: skip what was missed instead of piling it up
    if (next < c.currentTime) next = c.currentTime + 0.1;
    while (next < c.currentTime + 3) {
      const chord = chords[bar % chords.length]!;
      for (const f of chord) {
        note(f, next, long, 0.045, "triangle", long * 0.3);
        note(f * 1.003, next, long, 0.03, "sine", long * 0.36);
      }
      for (let k = 0; k < 6; k++)
        if (Math.random() < often) {
          const f =
            chord[1 + Math.floor(Math.random() * (chord.length - 1))]! *
            high[Math.floor(Math.random() * high.length)]!;
          const at = next + (k + 0.5) * (long / 6);
          note(f, at, ring, 0.04, "sine", 0.012, bus.music);
          note(f * 2.01, at, ring * 0.4, 0.008, "sine", 0.008, bus.music);
        }
      bar++;
      next += long;
    }
  };
  plan();
  setInterval(plan, 1000);
}

type At = Vector3 | undefined;
export const sfx = {
  fire: (i: number) => play(i ? "fire1" : "fire0"),
  open: (i: number, at?: At) => play(i ? "open1" : "open0", at),
  bad: (at?: At) => play("bad", at), // won't take a portal
  fizzle: (at?: At) => play("fizzle", at),
  enter: () => play("enter"),
  pickup: () => play("pickup"),
  drop: (at?: At) => play("drop", at),
  button: (down: boolean, at?: At) => play(down ? "press" : "release", at),
  door: (at?: At) => play("door", at),
  bounce: (at?: At) => play("bounce", at),
  catch: (at?: At) => play("caught", at),
  death: () => play("death"),
  turretShot: (at?: At) => play("round", at),
  turretOff: (at?: At) => play("sentryOff", at),
  step: (soft: boolean) => play(soft ? "sneak" : "step"),
  land: (speed: number) => play("land", undefined, 0.25 + 0.75 * Math.min(1, speed / 12)),
  /** The pedestal's timer: a clock, that ticks quicker and higher for its last two seconds. */
  tick: (left: number) => {
    const late = left < 2.2;
    play(late ? "tock" : "tick");
    if (late) setTimeout(() => play("tock"), 500);
  },
  gun: () => play("device"),
  lock: () => play("lock"), // the rocket sentry has you in sight
  rocket: () => play("rocket"),
  boom: (at?: At) => play("boom", at),
  glass: () => play("glass"),
  burn: () => play("burn"),
  elevator: () => play("elevator"),
  /** Menu feedback. */
  tap: () => play("tap"),
};
