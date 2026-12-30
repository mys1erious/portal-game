<p align="center">
  <a href="https://mys1erious.github.io/portal-game/"><img src="docs/play.webp" alt="Opening two portals and walking through them" width="720" /></a>
</p>

# Foldaway

A first-person portal puzzle game that runs in the browser. Twenty-two levels, a dry narrator who
knows more than you do, and nothing to install.

**[Play it](https://mys1erious.github.io/portal-game/)** on a computer with a keyboard and a mouse.

Foldaway is a fan-made tribute to Portal, written from scratch in TypeScript with
[three.js](https://threejs.org) and [Rapier](https://rapier.rs). It is free and will stay free.
It uses no code, models, textures, sounds, lines or level files from Valve, and it is not
affiliated with or endorsed by Valve.

## What is in it

- **Portals that behave.** You see through them, and through them again. You, cubes,
  pellets and rockets cross without a cut, and keep their speed.
- **Smooth.** Physics runs at 120 steps a second and every frame is interpolated. The picture steps
  its own quality down when a computer can't keep up.
- **Odile.** She talks you in, and if you are stuck she hints, then says it plainly. Press `H` to
  ask her. Everything she says has subtitles.
- **Two styles.** _Classic_ is the test lab. _Foldaway_ is an old postal service with brass, tiles
  and doorway-shaped portals. Same rooms, same puzzles, other script. You pick one the first time
  you press Play, and can switch in Settings, Picture.
- **Settings.** Every key, mouse speed, field of view, quality, camera motion, four pairs of portal
  colours (one for colour-blind players), four volume sliders, subtitles, large text.

| Key       | Does                                            |
| --------- | ----------------------------------------------- |
| W A S D   | Move                                            |
| Mouse     | Look; left and right click open the two portals |
| Space     | Jump                                            |
| C or Ctrl | Crouch                                          |
| E         | Pick up, put down, press                        |
| H         | Ask Odile for help                              |
| R         | Restart the level                               |
| Esc       | Pause                                           |

Portals open only on light surfaces. Half of the crosshair fills when that portal would open where
you aim.

## Run it

```sh
npm install
npm run dev
```

Then open http://localhost:5173. `?level=9` in the address picks a level.

## Change it

Levels are plain data in [`src/chambers`](src/chambers): boxes on a grid, plus things such as
cubes, buttons and turrets. [CONTRIBUTING.md](CONTRIBUTING.md) walks through adding one.

| Command         | What it does                                                                            |
| --------------- | --------------------------------------------------------------------------------------- |
| `npm run check` | Format check, lint, unit tests, build                                                   |
| `npm run e2e`   | A bot plays every level from start to finish (`npx playwright install chromium` once)   |
| `npm run bake`  | Works out the light in levels that changed, and takes their menu pictures (needs a GPU) |
| `npm run voice` | Records lines of the script that changed (needs an ElevenLabs or a Gemini key)          |

| File                                                                  | Holds                                                |
| --------------------------------------------------------------------- | ---------------------------------------------------- |
| `src/game.ts`                                                         | One level at play: physics, puzzles, portals, camera |
| `src/portal.ts`, `src/view.ts`                                        | Portal maths: placing, crossing, seeing through      |
| `src/player.ts`                                                       | How you walk, jump and fly                           |
| `src/main.ts`, `src/menu.ts`, `src/settings.ts`                       | The page around the game                             |
| `src/style.ts`, `src/models.ts`, `src/foldaway.ts`, `src/textures.ts` | The two styles; all props and surfaces are code      |
| `src/body.ts`, `src/robot.ts`, `src/decor.ts`, `src/fx.ts`            | You (a robot), the furniture, sparks and flashes     |
| `src/narrator.ts`, `src/scripts/`                                     | When Odile speaks, and what she says                 |
| `src/light.ts`, `scripts/bake.html`                                   | Where the lamps go; the path tracer that bakes light |
| `src/synth.ts`, `src/sound.ts`                                        | Sounds drawn in code; playing them, and the music    |

<details>
<summary>The levels, and which of Portal's chambers each one follows</summary>

Each level follows one of Portal's test chambers in what it teaches and in what order. The rooms
are our own.

| #   | Level    | Follows | Teaches                                                               |
| --- | -------- | ------- | --------------------------------------------------------------------- |
| 1   | Wake     | 00      | No gun: walk through set portals, cube on button                      |
| 2   | Timer    | 01      | Portals that move on a timer show the cube, the button, then the exit |
| 3   | Device   | 02      | Take the blue-only device, make your own way out                      |
| 4   | Gaps     | 03      | Your portal goes where you aim; the other is set for you              |
| 5   | Drop     | 04      | A portal under something makes it fall                                |
| 6   | Pair     | 05      | Two cubes, two buttons                                                |
| 7   | Spark    | 06      | Feed the energy pellet to its catcher                                 |
| 8   | Ferry    | 07      | Catch the moving platform as it passes                                |
| 9   | Mire     | 08      | Goo; bounce the pellet in, ride across                                |
| 10  | Sieve    | 09      | The grill eats cubes: go around it                                    |
| 11  | Leap     | 10      | Flinging: the higher the drop, the further you fly                    |
| 12  | Tick     | 11      | Timed switch; you get the two-colour device                           |
| 13  | Cascade  | 12      | Fling down in stages                                                  |
| 14  | Courier  | 13      | A cube rides out of reach: come down on it from above                 |
| 15  | Ascent   | 14      | Platforms over goo, a cube on a high shelf, pellet raises the lift    |
| 16  | Rush     | 15      | Three parts: a double fling, two pellets, a long ride                 |
| 17  | Gauntlet | 16      | Turrets: knock them over from behind or drop a cube on them           |
| 18  | Keeper   | 17      | Keep one cube all the way, then burn it                               |
| 19  | Summit   | 18      | Turn the pellet on four turrets, ride and fetch                       |
| 20  | Last     | 19      | Duck, hop, and portal from a moving platform                          |
| 21  | Breakout | escape  | Get off the ride into the fire, fling over goo, time the pistons      |
| 22  | Overrun  | escape  | Turrets, then a rocket turret: send its rocket through a portal       |
| 23  | Sandbox  | -       | A free room with a cube, a button and a door                          |

</details>

<details>
<summary>The numbers behind the movement</summary>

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

</details>

## Credits

- [Portal](https://store.steampowered.com/app/400/Portal/) by Valve, for the idea and for how well
  it teaches. Buy it if you have not played it. Portal is a trademark of Valve Corporation.
- The player's skeleton, limbs and animations: [Quaternius](https://quaternius.com), CC0. The robot
  around them is ours.
- Odile's voice is synthetic, made with a text-to-speech model; in the classic style
  `scripts/flat.mjs` turns it into a computer's. It imitates no actor.

## Licence

[MIT](LICENSE).
