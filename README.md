# portal-game

A small first-person portal puzzle game for the web, built with three.js and Rapier.
Original level and art; a non-commercial hobby project.

## Play

```sh
npm install
npm run dev        # http://localhost:5173, click to play
```

WASD move · Space jump · Left/Right click blue/orange portal · E pick up/drop · R restart ·
1-3 pick a level. Step into the elevator at the end of a level to go to the next one. `?level=2` in the URL opens a level directly.

Portals open only on the light panels. The crosshair's blue/orange half is filled when that portal
would open where you aim (as in Portal 1); the small dot marks the colour you fired last.

| Level      | Goal                                                                                                                   |
| ---------- | ---------------------------------------------------------------------------------------------------------------------- |
| 1 "Ledge"  | The cube is on a ledge you can't jump to. Put it on the red button to open the door. Don't carry it through the grill. |
| 2 "Fling"  | The exit is across a goo pit. Drop from the balcony into a floor portal and fly out of a wall portal.                  |
| 3 "Pellet" | Steer the energy pellet into the catcher with two portals. It kills on touch.                                          |

Mechanics, following the Portal Wiki and Valve's developer wiki: one blue/orange pair, momentum kept
through portals, a lone portal is a wall, a shot onto the other portal lands beside it, shots fly
and fizzle on surfaces that won't take a portal, emancipation grills clear your portals and destroy
cubes, energy pellets bounce, renew in portals and pop after a while, goo kills.

Surfaces and props are drawn in code: white tiles take portals, dark metal plates don't. The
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
surfaces · `src/models.ts` gun, cube, button, door, pellet launcher and catcher, exit elevator ·
`src/body.ts` player body.

`npx playwright test e2e/shots.e2e.ts` saves fixed views of every level to `test-results/shots/`.
