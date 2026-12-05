# Contribute to DevWorld

## GitHub topics

`github-api`, `pixel-art`, `isometric`, `multiplayer`, `virtual-world`, `typescript`, `react`, `socket-io`, `sqlite`, `open-source`

## Recording the demo video

Install the project dependencies and Playwright Chromium. Install [FFmpeg](https://ffmpeg.org/download.html) with the `libx264` encoder and put it on your PATH, or set `FFMPEG_PATH` to the executable.

```sh
npm ci
npx playwright install chromium
npm run record:demo -- --url https://devworld.example.com --user torvalds
```

The recorder defaults to `http://localhost:3000` and `DEMO_USER` or `torvalds`. For the local Vite server, pass `--url http://localhost:5173`. Record against the live site after [seeding the city](README.md#seed-the-city). Pick a handle with many public repos, a trophy shelf, and a long streak. Re-run until the walk looks smooth.

The MP4s and poster go in `.demo/`, raw WebM takes in `.demo/raw/`, and the README animation in `docs/demo.gif`. Commit the GIF when updating the README demo. If an interaction fails, look at `.demo/error.png`. The raw WebM is available when FFmpeg is missing.

## Add a language prop

1. Open [src/shared/props/catalog.ts](src/shared/props/catalog.ts) and add the exact language name reported by GitHub. Copy the shape of an existing entry.
2. Add a distinct pixel silhouette to `curios` in that file. A motif uses five rows of five `0` or `1` characters. Use the motif’s key for `kind`, then set the footprint, accent, two wall colors, and poster text. Most workstations should fit a `3 × 1` footprint.
3. Add a fixture to [tests/layout.test.ts](tests/layout.test.ts) to check the poster and the placed prop. The layout planner chooses coordinates, protects spawn, and checks the walking routes to display stands. Keep these placement rules in the shared module.
4. Start the app and visit a room whose top language uses your prop. Check both the room and its `/og/:user.png` preview. Run `npm test`, `npm run build`, and `npm run test:e2e`.

## Good first issue drafts

### Give OCaml a workshop prop

Add an OCaml preset with a warm accent and its own silhouette. Include a seed test that verifies the prop appears using the shared collision rules.

### Give generated chairs more variety

Add seeded chair color variants using the existing `seat` renderer. A room should choose the same colors on repeated builds, and every chair should keep its one-tile footprint.

### Improve offline empty-lot navigation

Add a retry control that reuses the last handle when GitHub is temporarily unavailable. Keep the username field editable. Cover the retry with a browser test whose fixture succeeds on the second request.

### Add screen-reader hints to the trophy shelf

Make the game controls announce when the local avatar is within one tile of a trophy. Use the same interaction distance and keyboard trigger as the game. Test both arriving and walking away.

### Add a room-card snapshot fixture

Generate an Open Graph image from fixed room data with a long handle and a non-default language prop. Check that the canvas measures 1200 × 630 and that the handle stays within the text column.
