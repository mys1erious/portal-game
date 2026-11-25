# portal-game

A small first-person portal puzzle game for the web, built with three.js and Rapier.
Original level and art; a non-commercial hobby project.

## Play

```sh
npm install
npm run dev        # http://localhost:5173, click to play
```

WASD move · Space jump · Left/Right click blue/orange portal · E pick up/drop · R restart

**Level 1, "Ledge":** the cube is on a ledge you can't jump to. Portals only stick to the light panels.
Get the cube onto the red button to open the door, then walk out.

## Develop

| Command         | What                                                                                  |
| --------------- | ------------------------------------------------------------------------------------- |
| `npm run check` | format check, type-aware lint (oxlint), unit tests, build                             |
| `npm test`      | unit tests (Vitest), portal math in `src/portal.test.ts`                              |
| `npm run e2e`   | Playwright bot plays level 1 start to finish (`npx playwright install chromium` once) |

`src/portal.ts` portal math (placement, crossing, pair transform) · `src/main.ts` rendering, loop, puzzle ·
`src/player.ts` character controller · `src/level.ts` level 1 data.
