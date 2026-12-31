import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { Pass } from "three/examples/jsm/postprocessing/Pass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { look, resize, type Game } from "./game";
import type { Settings, Style } from "./settings";
import { touch } from "./touch";

// The picture: canvas size, quality levels and the finishing passes (glow, film curve).

type Level = { ratio: number; samples: number; glow: boolean; depth: number };
const LEVELS: Record<"high" | "medium" | "low", Level> = {
  high: { ratio: 2, samples: 4, glow: true, depth: 4 },
  medium: { ratio: 1.25, samples: 4, glow: true, depth: 3 },
  low: { ratio: 0.75, samples: 0, glow: false, depth: 2 },
};
/** What "auto" steps down through while frames come too slowly. */
const STEPS: Level[] = [
  LEVELS.high,
  { ratio: 1.5, samples: 4, glow: true, depth: 4 },
  LEVELS.medium,
  { ratio: 1, samples: 4, glow: true, depth: 3 },
  { ratio: 0.85, samples: 0, glow: true, depth: 2 },
  LEVELS.low,
];
/** Where "auto" begins. The portals' own pictures at full size could fill a phone's memory. */
const START = touch.on ? 1 : 0;

export class Screen {
  readonly renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private level = LEVELS.high;
  private quality: Settings["quality"] = "auto";
  private step = START;
  private slow = 0; // seconds of slow frames in a row, "auto" only
  private drawn: { game: Game; alpha: number; dt: number } | null = null;

  constructor() {
    this.renderer = new THREE.WebGLRenderer({
      antialias: false, // the targets we draw into do it
      powerPreference: "high-performance",
    });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1;
    addEventListener("resize", () => this.fit());
  }

  private environments = new Map<Style, THREE.Texture>();
  /** What shiny things reflect: a dim room with long lamps overhead, in the style's colours. */
  environment(style: Style): THREE.Texture {
    const made = this.environments.get(style);
    if (made) return made;
    const lab = style === "classic";
    const room = new THREE.Scene();
    const box = new THREE.BoxGeometry(1, 1, 1);
    const add = (color: THREE.Color, p: number[], s: number[], side: THREE.Side) => {
      const m = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color, side }));
      m.position.set(p[0]!, p[1]!, p[2]!);
      m.scale.set(s[0]!, s[1]!, s[2]!);
      room.add(m);
    };
    add(
      lab ? new THREE.Color(0.5, 0.52, 0.54) : new THREE.Color(0.34, 0.38, 0.36),
      [0, 0, 0],
      [12, 7, 12],
      THREE.BackSide,
    );
    add(new THREE.Color(0.2, 0.22, 0.21), [0, -3.4, 0], [12, 0.1, 12], THREE.FrontSide);
    for (const x of [-3.4, 0, 3.4])
      add(
        new THREE.Color(...(lab ? ([8.4, 8.8, 9.2] as const) : ([9, 8.2, 6.8] as const))),
        [x, 3.4, 0],
        [0.7, 0.05, 7],
        THREE.FrontSide,
      );
    add(
      lab ? new THREE.Color(1.6, 1.7, 1.8) : new THREE.Color(1.5, 1.35, 1.1),
      [5.9, 0.4, 0],
      [0.05, 3, 5],
      THREE.FrontSide,
    );
    const t = new THREE.PMREMGenerator(this.renderer).fromScene(room, 0.03).texture;
    this.environments.set(style, t);
    return t;
  }

  setQuality(q: Settings["quality"]): void {
    if (q !== this.quality) this.step = START;
    this.quality = q;
    this.fit();
  }

  private fit(): void {
    this.level = this.quality === "auto" ? STEPS[this.step]! : LEVELS[this.quality];
    const { samples, glow, depth } = this.level;
    // a phone is a few hundred points tall: fewer pixels than that and you can't read the room
    const ratio = touch.on ? Math.max(1, this.level.ratio) : this.level.ratio;
    const { renderer } = this;
    look.depth = depth;
    renderer.setPixelRatio(ratio < 1 ? ratio : Math.min(devicePixelRatio, ratio));
    renderer.setSize(innerWidth, innerHeight);
    const s = renderer.getDrawingBufferSize(new THREE.Vector2());
    resize(s.x, s.y, samples);
    this.composer?.dispose();
    this.composer = null;
    if (!glow) return;
    const c = new EffectComposer(
      renderer,
      new THREE.WebGLRenderTarget(s.x, s.y, { type: THREE.HalfFloatType, samples }),
    );
    c.setPixelRatio(1);
    c.setSize(s.x, s.y);
    c.addPass(new WorldPass(() => this.drawn));
    c.addPass(new UnrealBloomPass(new THREE.Vector2(s.x / 2, s.y / 2), 0.16, 0.5, 1.2));
    c.addPass(new OutputPass());
    this.composer = c;
  }

  draw(game: Game, alpha: number, dt: number): void {
    this.drawn = { game, alpha, dt };
    if (this.composer) this.composer.render(dt);
    else game.render(this.renderer, null, alpha, dt);
  }

  /** "Auto": steps the picture down when frames stay slower than 50 a second. */
  watch(dt: number): void {
    if (this.quality !== "auto" || this.step === STEPS.length - 1 || document.hidden) return;
    this.slow = dt > 0.02 ? this.slow + dt : Math.max(0, this.slow - dt * 2);
    if (this.slow < 1.2) return;
    this.slow = 0;
    this.step++;
    this.fit();
  }
}

/** Lets the game draw its own frame (door views, world, device) as the composer's first pass. */
class WorldPass extends Pass {
  private frame: () => { game: Game; alpha: number; dt: number } | null;
  constructor(frame: () => { game: Game; alpha: number; dt: number } | null) {
    super();
    this.needsSwap = false;
    this.frame = frame;
  }
  override render(
    r: THREE.WebGLRenderer,
    _w: THREE.WebGLRenderTarget,
    read: THREE.WebGLRenderTarget,
  ) {
    const f = this.frame();
    f?.game.render(r, read, f.alpha, f.dt);
  }
}
