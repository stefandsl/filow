# Local screen pointing benchmark

From the repository root after installing dependencies and building the desktop vendor bundles, run the commands below. Use a new results directory on the project drive. The benchmark uses the installed local `lfm3-vl` and never pulls a model. It runs outside Vitest.

```sh
npx --no-install electron scripts/bench/pointing/pictures.cjs encode RESULTS 512
npx --no-install tsx --tsconfig apps/web/tsconfig.json scripts/bench/pointing/run.mts RESULTS baseline
node scripts/bench/pointing/report.mjs RESULTS baseline > RESULTS/FROZEN.md
```

The 30 PNGs are synthetic, in 15 layout pairs at 100% and 150% display scale. Ground truth comes from browser layout before capture. The model receives the Filow screenshot JPEG and a question, without the rectangle or Windows accessibility hints. Each arm sends three interleaved passes in the same order. The model and manifest digests, replies, token counts, nanosecond durations and signed vertical errors are saved in JSONL. Timing covers Ollama's prompt evaluation on the measurement machine.

Use `greedy` to test zero temperature with seed 42. Encode width 352 and use `small` to test picture size at the baseline temperature. Use `text` once to measure the paired text-only token counts. Subtract those counts from the image requests to estimate the cost of adding one picture. Use `point` and `compact` for the two locator instruction trials.

The primary report counts explicit POINT tags. To inspect the pointer a mark-only answer can also produce, run `npx --no-install tsx --tsconfig apps/web/tsconfig.json scripts/bench/pointing/landing.mts RESULTS baseline corner` and report `baseline-corner`. Repeat with `center` to keep the landing at the estimated box center. These replays use the same saved replies and need no model calls.

To regenerate the PNGs, use `python scripts/bench/pointing/render.py CHROMIUM_EXECUTABLE` with a locally installed Playwright Python package and Chromium. Normal measurement reads the checked-in images.
