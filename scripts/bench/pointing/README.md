# Local screen pointing benchmark

From the repository root after installing dependencies and building the desktop vendor bundles, run the commands below. Use a new results directory on the project drive. The benchmark uses the installed local `lfm3-vl` and never pulls a model. It runs outside Vitest.

```sh
npx --no-install electron scripts/bench/pointing/pictures.cjs encode RESULTS 512
npx --no-install tsx --tsconfig apps/web/tsconfig.json scripts/bench/pointing/run.mts RESULTS baseline
node scripts/bench/pointing/report.mjs RESULTS baseline > RESULTS/FROZEN.md
```

The 30 PNGs are synthetic, in 15 layout pairs at 100% and 150% display scale. Ground truth comes from browser layout before capture. The model receives the Filow screenshot JPEG and a question, without the rectangle or Windows accessibility hints. Each arm sends three interleaved passes in the same order. The model and manifest digests, replies, token counts, nanosecond durations and signed vertical errors are saved in JSONL. Timing covers Ollama's prompt evaluation on the measurement machine.

Use `greedy` to test zero temperature with seed 42. Encode width 352 and use `small` to test picture size at the baseline temperature. Use `text` once to measure the paired text-only token counts. Subtract those counts from the image requests to estimate the cost of adding one picture. Use `point` for the shipped instruction and `compact` for the short system prompt trial. The `table` trial adds one cell-text instruction to `point` for all 90 requests. It scored 0/18 table hits and lost one toolbar hit compared with `point`.

The measured question is "Where is the X?" on a first English turn with one screenshot, no Windows hint and no memory. Other locator phrasings ("Where's", "Find", "Show me", "Where can I") have no inference measurements. Italian, Russian, Romanian and Japanese retain their ordinary answer-language instructions. The request tests inspect those prompts with identical English question text.

The primary report counts explicit POINT tags. To inspect the pointer a mark-only answer can also produce, run `npx --no-install tsx --tsconfig apps/web/tsconfig.json scripts/bench/pointing/landing.mts RESULTS baseline corner` and report `baseline-corner`. Repeat with `center` to replay the discarded center-landing experiment. It lost five prior hits on identical baseline replies. These replays use the same saved replies and need no model calls.

To regenerate the PNGs, use `python scripts/bench/pointing/render.py CHROMIUM_EXECUTABLE` with a locally installed Playwright Python package and Chromium. Normal measurement reads the checked-in images.

## Marked questions

The 20 frozen cases use eight table targets and three each from menus, toolbars, forms and tabs. Two table cases use the February cell directly below January in the existing scale pair. Each case keeps its target, shape (box, freehand circle or underline) and deictic question over three passes. Arm order rotates across cases and passes. The baseline uses the shipped English locator with the target name. The other arms use the marked-question prompt. Pictures use the application compositor and JPEG settings. A crop includes at least 8% of the screen width and 12% of its height as margin on each side, clipped at the screen edge.

Run these commands after installing the locked dependencies and Electron binary from cache. Use an empty results directory on the project drive.

```sh
npx --no-install electron scripts/bench/pointing/marked-pictures.cjs RESULTS
npx --no-install tsx --tsconfig apps/web/tsconfig.json scripts/bench/pointing/marked.mts RESULTS
node scripts/bench/pointing/marked-report.cjs RESULTS
```

| Arm | Hits / near / misses (60) | Table hits / near / misses (24) | Correct spoken answers, overall / tables | Median first token, overall / tables |
| --- | --- | --- | --- | --- |
| Worded baseline | 28 / 10 / 22 | 0 / 3 / 21 | 41 / 5 | 1933 / 1943 ms |
| Marked full picture | 33 / 16 / 11 | 10 / 7 / 7 | 49 / 19 | 1902 / 1909 ms |
| Marked crop | 34 / 17 / 9 | 17 / 4 / 3 | 51 / 21 | 1643 / 1689 ms |

The first model POINT is mapped back to original picture pixels for the existing hit/near/miss scorer. Spoken credit requires the target name or, for a form input, its visible value in the parsed spoken text. An empty spoken answer earns zero. Timing starts at the loopback HTTP request and ends at the first nonempty generated content. Local build and verification work overlapped the interleaved trial.

The crop had the highest hit rate, most correct spoken answers and lowest median latency. It gained 10 percentage points overall, below the frozen 15-point minimum. Both marked arms met the table and latency thresholds. Underlines between rows could select the next month or menu action. Some answers contained only a visual tag. The application uses the full picture for marks across displays, a crop occupying at least 70% of the picture, or simultaneous hold-to-talk drawing.
