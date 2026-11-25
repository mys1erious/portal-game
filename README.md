# portal-game

A small first-person portal puzzle game for the web, built with three.js and Rapier.
Original level and art; a non-commercial hobby project.

## Play

```sh
npm install
npm run dev        # http://localhost:5173, click to play
```

WASD move · Space jump · Ctrl/C crouch · Left/Right click blue/orange portal · E pick up/drop ·
R restart · Esc pause (settings: mouse, field of view, volume) · 1-9, 0 pick a level. Step into the
elevator at the end of a level to go to the next one. `?level=2` in the URL opens a level directly.
Finished levels are ticked in the menu (saved in this browser only).

Portals open only on the light panels. The crosshair's blue/orange half is filled when that portal
would open where you aim (as in Portal 1); the small dot marks the colour you fired last.

| Level       | Goal                                                                                                                   |
| ----------- | ---------------------------------------------------------------------------------------------------------------------- |
| 1 "Ledge"   | The cube is on a ledge you can't jump to. Put it on the red button to open the door. Don't carry it through the grill. |
| 2 "Fling"   | The exit is across a goo pit. Drop from the balcony into a floor portal and fly out of a wall portal.                  |
| 3 "Pellet"  | Steer the energy pellet into the catcher with two portals. It kills on touch.                                          |
| 4 "Carry"   | Walk the cube through a portal to the button across the goo.                                                           |
| 5 "Twin"    | Two buttons: one cube is on a shelf, the other in a pit.                                                               |
| 6 "Duck"    | Crouch under a bouncing pellet and through a low duct.                                                                 |
| 7 "Ride"    | The caught pellet starts a platform over the goo.                                                                      |
| 8 "Sentry"  | Drop a cube through the portals onto the turret to knock it over.                                                      |
| 9 "Loop"    | Fall between a floor and a ceiling portal, then move one onto the wall and fly over the goo.                           |
| 10 "Finale" | Pellet, platform, cube and button together.                                                                            |

Mechanics, following the Portal Wiki and Valve's developer wiki: one blue/orange pair, momentum kept
through portals, a lone portal is a wall, a shot onto the other portal lands beside it, shots fly
and fizzle on surfaces that won't take a portal, emancipation grills clear your portals and destroy
cubes and turrets, a lost cube drops in again from its dropper, held objects come with you through
portals, turrets shoot what they see and shut down when knocked over, energy pellets bounce, renew in portals and pop after a while, goo kills.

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
`src/player.ts` character controller · `src/level.ts` level data · `src/textures.ts` canvas-drawn
surfaces · `src/models.ts` gun, cube, button, door, pellet launcher and catcher, turret, cube dropper,
exit elevator · `src/body.ts` player body · `src/sound.ts` synthesised sounds · `src/menu.ts` menu,
settings and saved progress.

`npx playwright test e2e/shots.e2e.ts` saves fixed views of every level to `test-results/shots/`.
