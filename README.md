# portal-game

A small first-person portal puzzle game for the web, built with three.js and Rapier.
Original levels and art; a non-commercial hobby project.

## Play

```sh
npm install
npm run dev        # http://localhost:5173, click to play
```

WASD move · Space jump · Ctrl/C crouch · Left/Right click blue/orange portal · E pick up/drop ·
R restart · Esc pause (settings: mouse, field of view, volume, level list) · 1-9, 0 jump to levels 1-10. Step into the
elevator at the end of a level to go to the next one. `?level=2` in the URL opens a level directly.
Finished levels are ticked in the menu (saved in this browser only).

Key hints appear where Portal shows them, with the same eight messages and triggers as Valve's
maps (from their entity data): moving and jumping in the first level, picking up and dropping the
cube, each portal colour when you get it, the first switch, and crouching where you need it.

Portals open only on the light panels. The crosshair's blue/orange half is filled when that portal
would open where you aim (as in Portal 1); the small dot marks the colour you fired last.

Twenty chambers and two escape levels. Each follows one of Portal 1's test chambers (00-19) in what it
teaches, the order mechanics appear, the number of stages and the difficulty step. The rooms are our own.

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
| 15  | Ascent   | 14      | Platforms over goo, pellet raises the lift                            |
| 16  | Rush     | 15      | Three parts: flings with a grill mid-air, two pellets, a long ride    |
| 17  | Gauntlet | 16      | Turrets: knock them over from behind or drop a cube on them           |
| 18  | Keeper   | 17      | Keep one cube all the way, then burn it                               |
| 19  | Summit   | 18      | Turn the pellet on four turrets, ride and fetch                       |
| 20  | Last     | 19      | Duck, hop, and portal from a moving platform                          |
| 21  | Breakout | escape  | Fling over goo, time the pistons                                      |
| 22  | Overrun  | escape  | Turrets, then a rocket turret: send its rocket through a portal       |
| 23  | Sandbox  | -       | Engine test room                                                      |

Mechanics, following the Portal Wiki and Valve's developer wiki: one blue/orange pair, momentum kept
through portals, a lone portal is a wall, shots fizzle on surfaces that won't take a portal,
emancipation grills clear your portals and destroy cubes and turrets, a lost cube drops in again,
held objects come with you through portals, floor and caged turrets, rocket turret, energy pellets
and catchers, moving platforms, lifts and pistons, timed pedestal switches, glass, goo, the
incinerator, chamber-set portals and the blue-only device.

### Numbers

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

Sounds are synthesised in code (Web Audio), no audio files. Surfaces and props are drawn in code: white tiles take portals, dark metal plates don't. The
player's body (seen through portals) is Quaternius' CC0 mannequin and animations, made by hand
without AI ([quaternius.com](https://quaternius.com/faq.html)); files and licence in `public/models/`.

## Develop

| Command         | What                                                                                                              |
| --------------- | ----------------------------------------------------------------------------------------------------------------- |
| `npm run check` | format check, type-aware lint (oxlint), unit tests, build                                                         |
| `npm test`      | unit tests (Vitest), portal math in `src/portal.test.ts`                                                          |
| `npm run e2e`   | Playwright bot plays every level start to finish and tests each mechanic (`npx playwright install chromium` once) |

`src/portal.ts` portal math (placement, crossing, pair transform) · `src/main.ts` rendering, loop, puzzle ·
`src/player.ts` character controller · `src/level.ts` level types and helpers · `src/chambers/` the levels · `src/textures.ts` canvas-drawn
surfaces · `src/models.ts` gun, cube, button, door, pellet launcher and catcher, turret, cube dropper,
exit elevator · `src/body.ts` player body · `src/sound.ts` synthesised sounds · `src/menu.ts` menu,
settings and saved progress.

One e2e file per batch of chambers (`e2e/chambers-a..e.e2e.ts`); the full run takes about an hour on one worker.
