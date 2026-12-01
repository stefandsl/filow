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

The 20 cases use eight table targets and three each from menus, toolbars, forms and tabs. Two table cases use the February cell directly below January in the existing scale pair. Each case keeps its target, shape (box, freehand circle or underline) and deictic question over three passes. Arm order rotates across cases and passes. The worded unmarked question uses the English locator with the target name. Before this feature, a deictic question could include the native ink layer if capture protection was off. With stale kept ink, the new request is identical to a question without ink. The app now hides the native ink layer during its own capture even when overlay capture is allowed. Pictures use the application compositor and JPEG settings. A crop includes at least 8% of the screen width and 12% of its height as margin on each side, clipped at the screen edge.

Run these commands after installing the locked dependencies and Electron binary from cache. Use an empty results directory on the project drive.

```sh
npx --no-install electron scripts/bench/pointing/marked-pictures.cjs RESULTS
npx --no-install tsx --tsconfig apps/web/tsconfig.json scripts/bench/pointing/marked.mts RESULTS
node scripts/bench/pointing/marked-report.cjs RESULTS
```

Second run, after revising the anchored arm:

| Arm | Correct /60 | Table correct /24 | Median first token / total (ms) | Hits / centre control (60) | Table hits / centre control (24) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Worded unmarked question | 45 | 9 | 1673 / 2533 | 28 / 0 | 1 / 0 |
| Marked full picture, model points | 51 | 22 | 1701 / 2730 | 29 / 0 | 5 / 0 |
| Marked crop, model points | 52 | 21 | 1440 / 2407 | 33 / 42 | 16 / 18 |
| Marked crop, answer only, rule pointer | 54 | 21 | 647 / 1011 | 60 / 42 | 24 / 18 |

Each arm used the same 20 cases over three passes and the same picture and model digests. Correctness requires the target name or accepted form value in the parsed spoken answer. Empty answers receive zero. Timings cover the loopback request to the first nonempty generated content and to completion. Build and verification work overlapped some requests.

The first hit comparison was biased by the crop geometry. A fixed centre pointer in the crop hits 42/60 without inference, compared with 0/60 on the full picture. The benchmark scores all landings in original pixels. The answer-only arm uses the application anchor on the frozen strokes independently of the generated text. The rule landed on target 54/60 times before revision and 60/60 afterward. Both are in-sample results with strokes constructed from the target rectangles. Real hand-drawn landing accuracy is unmeasured.

With the same prompt, cropping improved correct answers from 51 to 52 and reduced both median times. The desktop uses that crop with an answer-only prompt and lands the pointer on the newest mark by rule. The anchored crop first scored 49/60 against 45/60 for the worded control (+6.7 points). After seeing those results, the builder changed the prompt and the anchor rule. On rerun it scored 54/60 against 45/60 (+15.0 points). The set was therefore not frozen for the anchored arm. The reviewer’s paired bootstrap over the 20 cases gave a 95% interval of -3.3 to +33.3 points on the rerun. Those runs did not verify the required 15-point gain in spoken accuracy.

The anchored crop answered 21/24 table questions correctly on both runs, against 10/24 then 9/24 for the worded control. Both median times were lower on both runs: 1407/2071 ms (first token/total) against 1635/2391 ms on the first, and 647/1011 ms against 1673/2533 ms on the second. A full-screen fallback retains context when fresh marks span displays, the crop covers at least 70% of the screen or the user also drew while holding the talk keys.

### Held-out result

The [frozen protocol](heldout.md) and 20 new cases were committed at `057bd4a9` before inference. Each arm ran once over the three scheduled passes, with no crash or rerun.

| Arm | Correct /60 | Table correct /24 | Median first token / total (ms) | Hits / centre control (60) | Table hits / centre control (24) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Worded unmarked question | 59 | 23 | 2000 / 3139 | 27 / 0 | 4 / 0 |
| Marked crop, answer only, rule pointer | 58 | 22 | 796 / 1271 | 60 / 42 | 24 / 18 |

The marked crop did not meet the 15-point spoken accuracy bar on the held-out set. The worded control scored 59/60, so even a perfect marked score could gain only 1.7 points. On both sets the question asks where a named item is, and the grader gives credit when the answer contains the name. The control could earn credit by repeating the name even when its location was wrong. Its pointer hit the target only 27/60 times.

The grader credited the control for giving the right table the wrong name in h05, placing Cedar under Booked instead of Plot in h07 (all three passes), and saying UTC +05 for a field showing UTC +03 in h17 (passes 0 and 1). It also credited the marked answer in h06 (passes 1 and 2) for placing the mark between Sage and Pearl when the target was Pearl.

This run leaves open whether marks help answer accuracy. The measured difference was -1.7 points, with a paired 95% bootstrap interval across cases of -10.0 to +5.0 points. The interval includes zero, so the run detected no clear harm, though a loss remains possible. The marked answer started sooner (median 796 vs 2000 ms). Concurrent testing on the same PC makes those timings noisy.

A valid rerun remains open. Ask for a value that must be read at the marked place and grade the reported value. Freeze the set before either arm runs. The packaged voice check and physical mixed-scale display test also remain open.

Reproduce the counts, timings, interval and model and picture hashes from the [120 recorded requests](heldout-results.jsonl) with `python heldout-report.py heldout-results.jsonl` in this folder.
