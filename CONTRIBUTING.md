# Contributing

Bug reports, levels and fixes are welcome. For a bug, say which level, which browser, and what you
did just before it happened.

## Set up

```sh
npm install
npm run dev
npm run check   # before you open a pull request
```

## Add a level

1. Write it in one of the files in `src/chambers`. A level is a list of boxes and things, measured
   in grid cells of 1.22 m. `src/level.ts` explains every field and has helpers such as `room`,
   `slab` and `exitWay`. Surfaces with `portal: true` are light, and portals open on them.
2. Add it to the list at the end of that file, and open it with `?level=<number>`. Without baked
   light it is evenly lit, which is fine while you build.
3. Give Odile something to say in `src/scripts/classic.ts` and `src/scripts/foldaway.ts`: a few
   lines on the way in, and for each step a nudge and a plain answer. A step is over once its switches are on.
4. Run `npm run bake` for the light and the menu picture. It needs a computer with a GPU.
5. Teach the bot to finish it in `e2e`, so we notice when a later change breaks it.

Voice clips are optional: a line without one shows as a subtitle. `npm run voice` records new
lines if `.env.local` has `ELEVENLABS_API_KEY` or `GEMINI_API_KEY`, and `ffmpeg` is installed.

## Commands

| Command         | What it does                                                                            |
| --------------- | --------------------------------------------------------------------------------------- |
| `npm run check` | Format check, lint, unit tests, build                                                   |
| `npm run e2e`   | A bot plays every level from start to finish (`npx playwright install chromium` once)   |
| `npm run bake`  | Works out the light in levels that changed, and takes their menu pictures (needs a GPU) |
| `npm run voice` | Records lines of the script that changed (needs an ElevenLabs or a Gemini key)          |

## Where things are

| File                                                                  | Holds                                                |
| --------------------------------------------------------------------- | ---------------------------------------------------- |
| `src/game.ts`                                                         | One level at play: physics, puzzles, portals, camera |
| `src/portal.ts`, `src/view.ts`                                        | Portal maths: placing, crossing, seeing through      |
| `src/player.ts`                                                       | How you walk, jump and fly                           |
| `src/main.ts`, `src/menu.ts`, `src/settings.ts`                       | The page around the game                             |
| `src/touch.ts`                                                        | Two thumbs on a phone                                |
| `src/style.ts`, `src/models.ts`, `src/foldaway.ts`, `src/textures.ts` | The two styles; all props and surfaces are code      |
| `src/body.ts`, `src/robot.ts`, `src/decor.ts`, `src/fx.ts`            | You (a robot), the furniture, sparks and flashes     |
| `src/fire.ts`, `src/pool.ts`, `src/noise.ts`                          | The fire, the deadly pools, the noise both use       |
| `src/narrator.ts`, `src/scripts/`                                     | When Odile speaks, and what she says                 |
| `src/light.ts`, `scripts/bake.html`                                   | Where the lamps go; the path tracer that bakes light |
| `src/synth.ts`, `src/sound.ts`                                        | Sounds drawn in code; playing them, and the music    |

## The numbers behind the movement

Physics runs at 120 steps a second, and every frame is drawn between two steps.

Movement is Source's (Source SDK 2013 `gamemovement.cpp`): walk 150 u/s (Portal's `hl2_walkspeed`;
190 is a one-line switch in `src/player.ts`), accel 10, friction 4, stop speed 100, air accel with a
60 u/s cap, gravity 600, jump 21 units, step 18, hull 72 x 32 (crouched 36). Portals are 64 x 108
units. 1 unit = 0.01905 m; levels are authored in 64-unit cells. No fall damage.

| Thing          | Value                                                       | From                        |
| -------------- | ----------------------------------------------------------- | --------------------------- |
| Energy pellet  | lives 12 s, renewed to 6 s by a portal, radius 12 u         | Portal FGD                  |
| Pellet speed   | 200 u/s                                                     | judgement (FGD default 150) |
| Floor turret   | range 1500 u, 120 deg view, 0.5 s wake, 90 damage/s         | HammerAddons FGD, Portal 2  |
| Health         | 100, regenerates 60/s after 1 s                             | judgement                   |
| Rocket turret  | 1.5 s lock, 4 s cooldown, 450 u/s, direct hit kills         | FGD / wiki                  |
| Rocket         | blast 1.5 m, turn 1.2 rad/s                                 | judgement                   |
| Movers         | 40 u/s default, pistons 80-200 u/s, 1.5 s pause at each end | Valve wiki / judgement      |
| Pedestal timer | per level                                                   | judgement                   |

## Please do not add

Files, lines, names, logos or sounds from Portal or any other game.
