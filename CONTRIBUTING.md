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

## Please do not add

Files, lines, names, logos or sounds from Portal or any other game.
