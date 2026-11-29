# Phase 2b latency, 2026-11-14

Measured product commit: a5fcc5c (a5fcc5c51be6fd948460bf5b0def5cd2124d2112), branch feat-phase2b. QA directory: G:/FILOW/tmp/latency/build-phase2b/win-unpacked. No merge, push or tag.

Requested standard-profile judge: **PASS**. Gates: warmCount=true, coldCount=true, warmMedian=true, coldMedian=true, warmP90=true, coldP90=true, pointing=true, stopResume=true, measurementJudge=true.

## Release-to-output results

Milliseconds, median / nearest-rank p90. Percent change compares medians; negative is faster. N/A is missing evidence, never zero.

| Stage | Baseline warm | After warm | Change | Baseline cold | After cold | Change |
|---|---:|---:|---:|---:|---:|---:|
| Heard | 407 / 470 | 224 / 296 (n=45) | -45.0% | 1459 / 1830 | 1237 / 1562 (n=31) | -15.2% |
| First token | 8797 / 8953 | 6561 / 6722 (n=45) | -25.4% | 15689 / 16369 | 10172 / 10508 (n=31) | -35.2% |
| First sentence | N/A / N/A | 6677 / 6705 (n=2) | N/A | N/A / N/A | 11033 / 11033 (n=1) | N/A |
| First sound | N/A / N/A | 8314 / 8442 (n=2) | N/A | N/A / N/A | 12567 / 12567 (n=1) | N/A |
| First mark | 8797 / 8954 | 6576 / 6722 (n=45) | -25.2% | 15690 / 16369 | 10173 / 10519 (n=31) | -35.2% |

The baseline is REPORT-a03cf5e.md: 31 valid warm and 14 valid cold voice samples, with incomplete/unbalanced question coverage and no first-sentence or first-sound distributions. This is a comparison to that supplied historical baseline, not an interleaved old/new experiment. Sentence/sound after values, if present, describe only answers that produced speech; they cannot establish a before/after voice gain.

## Counts and exclusions

- warm-voice: 45 valid of 65 counted attempts. Exclusions: {"heard check":10,"interference":10,"end error":1,"missing mark":1,"mode error":1}. Valid by question: {"1":2,"2":9,"3":11,"4":15,"5":8}.
- cold-voice: 31 valid of 42 counted attempts. Exclusions: {"heard check":7,"interference":6,"missing mark":1,"tts level":1}. Valid by question: {"1":5,"2":6,"3":7,"4":5,"5":8}.

Discarded launch-first questions are retained separately. The original transcription, CPU, model-processor split, mark, TTS-level, retry-limit and isolation checks remain in force. Completed counted samples are saved immediately, including on interruption.

## Measured costs

| Cost, median / p90 ms | After warm | After cold |
|---|---:|---:|
| Ollama load | 27 / 58 (n=45) | 20 / 133 (n=31) |
| Picture prompt evaluation | 5392 / 5630 (n=45) | 8078 / 8237 (n=31) |
| Release to recognizer stop | 169 / 230 (n=45) | 1187 / 1506 (n=31) |
| Recognizer stop to heard | 57 / 66 (n=45) | 58 / 64 (n=31) |

Cold valid samples with the warm-up response before release: 31/31. Warm-up remains weight-only, uses the same 8192 context as questions and inherits the same model thread/GPU options. Date handling is unchanged: append the calendar line after the static instruction prefix.

## Image choice and pointing

Three widths, 40 valid synthetic screens each; 137 total attempts, 120 valid. These questions carry the normal named-control coordinate hint. Raw means before UI Automation placement and named-point fallback, not vision-only accuracy. Scores require a parsed POINT inside the intended rectangle; other visual tag types are not credited.

| Width | Prompt tokens | Increment from image | Prompt evaluation median / p90 ms | Raw inside target | Placed inside target |
|---|---:|---:|---:|---:|---:|
| 1024 | 2152 | 578 | 7221 / 7400 | 27.5% | 85% |
| 768 | 1912 | 338 | 4916 / 4970 | 42.5% | 90% |
| 512 | 1720 | 146 | 3189 / 3250 | 100% | 100% |

Choose 512: smallest tested and no quality loss. UI Automation placement/fallback adds 57.5 points at 1024 and 47.5 at 768; it adds zero at 512 on these fixtures. Image token contribution is measured against the identical imageless first-screen prompt (1574 tokens), not inferred from pixel area. Online captures stay 1024/JPEG 72. Display bounds, normalized rectangles and phone capture bypass stay unchanged.

## Validation

- Typecheck and lint pass. Full suite: 3,171 passed, 5 skipped.
- Four mutations caught and restored: remove warm-up context, restore 200 ms transcript tail, restore local width 1024, shrink online width to 512.
- Existing hidden microphone E2E: 11/11 pass on interim d68abf1. Covers opening, missing microphone, cold recognizer, keys-up closure and rapid re-press. Final image routing is covered by the native-image/IPC tests.
- Final-package deterministic Stop/Resume: PASS, thinking Stop to silent 2 ms, speaking 1 ms, resume to scheduled speech 1183 ms; no output after Stop.
- Original 1000 ms injected-delay judge: {"pass":true,"checks":{"fetch":{"interval":[959,1040.5],"pass":true},"before":{"interval":[-5.5,1.5],"pass":true},"voice":{"interval":[946.5,1034],"pass":true,"span":"t0->mark"}},"n":{"plain":20,"delayed":20}}.

The Stop/Resume driver initially ran before panel hydration; it now uses the existing readiness wait. Its second attempt timed the deliberate two-second telemetry horizon; the corrected check uses the existing stopAt-to-silent marks. Both unsuccessful driver results are retained. Product code was not changed to pass those checks.

The first fresh-checkout tests had three QA hardware failures before building the generated desktop vendor module; the full suite then passed. npm ci succeeded on its one retry. The native-runtime packaging prerequisite succeeded after selecting Windows tar instead of the PATH tar that misread G: as a host.

## Scope, isolation and remaining evidence

- Standard is the baseline CPU-only approximation: four P-core threads, affinity 0x55, simulated 16 GB / 8 logical CPUs, lfm3-vl in the harness store on 11435. Physical RAM is not capped.
- Foreign CPU stays at most 15%; the shared idle ledger caps total waiting at 40 minutes. Invalid and partial samples remain available. No threshold or requested workload was tuned to improve results.
- Hidden QA windows, global input disabled, prerecorded microphone, muted speech, G: profiles and files; only harness Ollama stores. The optional budget mode avoids even the old tool's read-only owner-Ollama query.
- Online measurements are skipped: no paid API calls. Online capture dimensions have regression tests, not live-provider measurements.
- Actual desktop capture, dense text, unnamed canvas targets, native UI Automation accuracy, real microphone/speaker latency, physical hotkeys and live phone/network questions remain unverified. Phone, Stop, Resume and marks unit suites passed.
- The pill retains opening, listening, thinking and speaking states. There is no separate instrumented model-load/image-evaluation progress stage.
- A small discrete GPU may intentionally defer warm-up to avoid evicting the presentation model. That protection is unchanged. CPU results do not predict GPU cold-start behavior.

## Artifacts

- Baseline: G:/FILOW/tmp/latency/REPORT-a03cf5e.md
- Image attempts/control counts: G:/FILOW/tmp/latency/work/phase2b-images/
- Stop/Resume: G:/FILOW/tmp/latency/work/phase2b-stop-resume.json
- Microphone E2E: G:/FILOW/tmp/latency/phase2b-mic/mic-open-result.json
- Commands, checks, mutations and packaging logs: G:/FILOW/tmp/latency/work/phase2b-*.log
- Raw measured samples: G:/FILOW/tmp/latency/results-a5fcc5c-standard-measure-2026-11-14-run1.json
- Raw measured samples: G:/FILOW/tmp/latency/results-a5fcc5c-standard-measure-2026-11-14-run2.json
- Raw measured samples: G:/FILOW/tmp/latency/results-a5fcc5c-standard-measure-2026-11-14-stop.json

## Final run notes

The initial fixed standard schedule produced 26 valid warm / 31 valid cold samples.
Because warm was below the requested 30, a second complete original warm schedule
was started, with the same offsets and retry limits. It added 19 valid samples.
The fourth question then produced an empty model answer (16 output tokens); the
panel showed its error state and the harness stopped because it did not return to
idle. This unresolved reliability observation is excluded from latency statistics
by the original validity rule, retained in raw data, and is not a passing result.
No further warm repeat was attempted. Pooled results include all 45 valid warm
samples, not a selected subset. An early archive snapshot is preserved separately
under work/phase2b-run1-before-retries.json and is not counted twice.

The existing real-model Stop schedule ended at its original 25% retry limit:
8 valid thinking-stop checks of 19 attempts, all with no regression flags; stop
logging 0-63 ms and idle 1-66 ms. One thinking-stop sample failed interference.
Ten speaking-stop attempts had no speech to interrupt (one also ended in error).
Thus real-model speaking interruption has no valid measurement. The deterministic
final-package speech test separately verifies speaking Stop and Resume, including
no output after Stop; it does not measure model latency.

The initial repeat was stopped before samples when the first run was still doing
its built-in retries. A sandbox-stalled launch was stopped and retried once with
Windows process-inspection access. These launches produced no counted samples.

Commands used the same latency.mjs judge and measure paths, with --conditions
warm,cold, then warm, then stop, and a single shared --idle-budget-file. The image
trial used the added images command. All runs used the packaged product a5fcc5c.
Fast profile: attempted with the unchanged GPU-at-most-10% idle rule. The launch's
discarded first question completed (load 1983 ms), but GPU usage was 26% at the
counted-sample gate. Zero counted/valid fast samples; no baseline fast distribution
exists either. The shared idle budget stopped the run at 2,395,003 ms (39.92 minutes),
below 40 minutes. Its launch and wait evidence remain in work/phase2b-fast.log.
No CPU/GPU threshold was relaxed and no other workload was stopped.

Final diagnostic-only changes pass lint and all 16 latency-lib tests. The original
report command also completed and agrees on 45 valid warm / 31 valid cold samples.
Cleanup verified no listeners on task ports 11435, 11436, 4811, 4812, 9361,
4871, 4872, 4873, 9371, and no process from the task's QA package or microphone
profile remained. No owner Ollama request, installed-app operation, paid API,
merge, push or tag was performed.

## X-19-1 local screen prompt read-ahead (2026-11-29)

Host prompt-evaluation times in seconds, including any prefix request made
during the question. Each column replays the corresponding Ollama request
sequence. Each size starts with a new runner, finishes the arm's warm-up, then
uses the same dated English system message, changing questions and changing
512 x 288 JPEGs. The first three columns are earlier host measurements.
The last two are medians from four interleaved rounds on six CPU threads,
alternating which arm ran first. Warm-up finished before each timed question.

| Turn | Before 227619df (a76a61d2) | Main (cabd664d) | Prior candidate (2d2d58b8) | origin/main at 4bbdb584 | This branch |
|---|---:|---:|---:|---:|---:|
| First short question | 7.76 | 1.30 | 1.25 | 1.182 | 1.219 |
| Later short question | 5.14 | 1.36 | 1.18 | 1.201 | 1.240 |
| Later 600-token turn | 4.42 | 2.69 | 2.79 | 2.592 | 2.711 |
| Later 900-token turn | 4.60 | 3.95 | 3.83 | 3.458 | 3.469 |
| Remembered fact | 5.21 | 3.32 | 1.40 | 1.389 | 1.444 |

The short, first, remembered-fact and 900-token differences were within the
run-to-run spread. The 600-token sequence sent ten requests on the branch
and six on main. Four prefix refreshes may explain the 0.119 s increase.
The main-arm 600-token times ranged from 2.478 to 2.992 s.

| First screen question on two processors (earlier VM run, seconds) | Without read-ahead | With completed read-ahead |
|---|---:|---:|
| Prompt evaluation | 22.2 | 4.4 |
| Time to first answer token | 23.9 | 4.7 |

The speculative request is eligible five idle seconds after the desktop shows
its first window and the panel receives its screen and speech status. It needs
an enabled local or offline helper, picture answers from a loopback
`lfm3-vl`, no Ollama-usable GPU,
one display, mains power, and no reported energy saver
or active take. The existing guard for evicting the decision model still
applies to model loading. Ollama receives one system message in the panel
language with the local date, one output token and a 30-minute keep-alive.
Ollama exposes no per-request inference priority in the tested API.

The recognizer and shortcut never wait for the read. Shortcut-down cancels
the HTTP request before the hold is confirmed. A shortcut during the settle
interval also consumes the panel's single warm-up opportunity. A question arriving during a
read sends no second prefix request. After a completed warm-up, even the
first long turn can use its checkpoint. Later turns on a different batch
class refresh the prefix on demand. A normal screen question carries recalled
facts at the start of its user message. The cache contains only the fixed
system text. Known-target, structured and quoted questions keep their own
prompts. The app cannot predict those questions from the desktop state.

On the RTX 3070, three first-question measurements per arm with batch 512
and the runner loaded gave medians of 0.401 s without the speculative read
and 0.168 s with it, saving 0.233 s. Ollama offload capability disables both prefix reads.

For the contention check, the private Ollama server, its child runner and
the Node process hosting the production Nemotron worker shared Windows
affinity mask 0x14 (logical processors 2 and 4). Ollama used two CPU inference
threads and the recognizer used one. Each trial replayed the same 2.12 s
English clip in paced 20 ms blocks, then measured release to the worker's
final result and stop acknowledgement. After one discarded warm-up, the
medians of three trials were 457 ms alone and 5,688 ms with a system-only
read still in flight. All trials produced the same words. The packaged
server check observed the Ollama connection close on shortcut-down.

Repeating the paced replay with cancellation 300 ms into the read gave median
release-to-final times of 330 ms without a read and 1,832 ms with cancellation.
Each arm had five observations after one discarded warm-up. The Ollama log
reported cancellation after 512 tokens in all five reads. The runner continued
using CPU for a median of 4.67 s after key-down (range 4.44 to 4.77 s), measured
from key-down to the last increase in process CPU time before a plateau of at
least 300 ms. This includes any worker spin time. All transcripts agreed.

On two processors the read-ahead runs. Pressing the talk key during the read
aborts it. In the two-processor host affinity replay above, speech finalisation
took 1.8 s with the abort against 5.7 s on origin/main with the read still
running. The two-vCPU VM was not rerun for this change.

**Quoted 2-vCPU VM results from the earlier run.** With batch 512 the first
screen question went from 22.2 to 4.4 s with read-ahead. Later questions
went from 7.7 to 4.3 to 4.5 s. Its remembered-fact question went from 7.9
to 10.9 s with facts in the system message. At `4bbdb584` the VM session reported
5.3 s to the first answer token with facts in the user message. Its blind
correctness scores were 4.56/5 with facts in the question and 3.38/5 with
facts in the system prompt (16 English answers per layout). These VM
measurements were not rerun. Packaged voice on the two-vCPU VM remains unverified.

## X-19-11. Time before the first streamed line

The ten paired English screen questions used the production local chat and panel warm-up code, lfm3-vl on Ollama 0.40.18, one CPU slot, two inference threads and batch 512. Windows affinity mask 0x14 restricted the private server, its child runner, the client and its Nemotron worker to logical processors 2 and 4. Each turn cancelled the panel warm-up opportunity on key-down, replayed the same 2.12 s voice clip in paced 20 ms blocks, waited for the worker's stop acknowledgement and sent the frozen question text with one changing 512 by 288 JPEG. Two questions had empty history. Eight included a synthetic prior exchange large enough to trigger the conservative byte estimate. The arms ran in five-question blocks in base, candidate, candidate, base order against the same installed model. A separate observer sampled the base runner log using the candidate's method.

| Median milliseconds | Base d7b261f1 | Candidate |
|---|---:|---:|
| First byte from receipt | 4302 | 4308 |
| First byte minus prompt evaluation, paired within each request | 136 | 34 |
| Preparation before the answer request | 110 | 6 |
| Queue wait upper bound after answer dispatch | 35 | 22 |
| Estimated image encoding within prompt evaluation | 1233 | 1268 |
| Image batch decode within prompt evaluation | 1389 | 1393 |
| Total prompt evaluation | 4167 | 4274 |
| First streamed line to first visible content | 0 | 0 |
| Speech release to stop acknowledgement | 533 | 481 |
| First byte with empty history (2 turns) | 3490 | 3490 |
| First byte with history (8 turns) | 4527 | 4393 |

The history turns sent eight extra system-only requests on the base and zero on the candidate. The runner restored the 1634-token checkpoint from the 1638-token system request. A completed answer can now confirm that its cached prefix reached that checkpoint and its remaining prompt and generated tokens fit in one batch. The following eligible question can reuse it. Missing counters, a different system prompt or an overflowing tail retain the previous refresh behavior.

The server records answer dispatch separately from preparation. The queue upper bound includes transport and stream delivery. On a local Windows desktop, the server samples the runner log every 40 ms until headers arrive. Slot observation includes sampling delay. Image encoding is the interval between the image-encode and batch-decode log records. The decoder supplies its own duration. Encoding and decoding both occur inside prompt evaluation. Matching requires one runner task, one image batch and agreement with the HTTP prompt duration. The table has image-encoding estimates for ten base and eight candidate turns. Each row is an independent median.

The panel starts its single speculative read while idle. Key-down cancels it. In a cold collision control, a question sent immediately on key-down reached the only slot after 4.56 s with cancellation and 15.74 s with the read left running. The cancelled task released the slot after 4.49 s and 512 tokens. In a separate paced speech replay the slot was idle by the time the question arrived, but rebuilding the interrupted prefix took 11.13 s. Bypassing that rebuild moved the work into the question. First byte took 14.83 s with the retry and 14.79 s without. The candidate keeps the abort and retry chain.

All twenty paired streams returned visible content on their first line with thinking disabled. The instrumented host met the 600 ms gap threshold on both arms. The packaged two-vCPU VM and its reported 0.4 to 4.6 s gap still need a replay.

An additional alternating control repeated four turn classes twice per arm. Median first byte in ms (base to candidate) was 3339 to 3422 for the first short question, 3904 to 3890 with a remembered fact, 6894 to 6635 for history exceeding one batch and 3263 to 3231 on the following short turn. The first short control used the same cached token count on both arms. Its median prompt evaluation increased by 84 ms and accounted for the observed difference. Speech finalisation across the control was 343 to 324 ms. The strict requirement that every class be at least as fast remains unmet.

### Startup readiness and the loaded two-processor replay

The VM startup log showed warm-up ending after 36 ms while the desktop was starting Ollama. The warm route now retries the local model list after 250 ms, doubling the delay up to four seconds within the desktop's four-minute startup window. Once tags arrive, the route uses that inventory for model selection and its GPU gate. Key-down cancels the probe, backoff or read. A loopback test closes the listening port, observes connection refusal, opens it again and counts one load and one system-only read. Cancelling during backoff produces zero loads.

The host replay compared main 723d99f9 with the checkpoint change on an i9-13900KF. The client, Nemotron speech worker, private Ollama server and single-slot runner shared logical processors 2 and 4. A continuously runnable thread pinned to processor 2 consumed 0.75 and 0.93 CPU-seconds per second in samples from the two measurement blocks. Measurements began with the first complete pair at that load. In each of ten pairs, each arm opened a fresh panel warm-up, finished its idle read, then asked the same short screen question followed by a question with history. Pair order alternated. Each request carried one 512 by 288 JPEG. Question receipt followed key-down by 3.42 to 4.16 s and key-up by a median 1.31 s on both arms.

| Median milliseconds | Main | Branch |
|---|---:|---:|
| First byte, all 20 turns per arm | 6683.5 | 6357 |
| Prompt evaluation | 6358.3 | 6307.9 |
| First byte minus that request's prompt evaluation | 397.6 | 43.5 |
| Queue wait upper bound after answer dispatch | 81.0 | 18.6 |
| Estimated image encoding within prompt evaluation | 2011.5 | 1886 |
| Image batch decode within prompt evaluation | 2235.5 | 2445.5 |
| First streamed line to visible text | 0 | 0 |
| Speech release to stop acknowledgement | 385.5 | 391 |
| First byte, first short question | 6036.5 | 6000.5 |
| First byte, history question | 7799.5 | 7147 |
| First byte minus prompt evaluation, history question | 537.8 | 36.7 |
| Time spent on the extra system-only read, history question | 390.5 | 0 |

On main, each extra read started 2 to 8 ms **after** its history question arrived. The question waited 185 to 966 ms from the start of that read to answer dispatch. The branch skipped all ten reads. With the idle warm-up complete, the largest observed gap was 998 ms on main and 287 ms on the branch. The paired median change in speech finalisation was -3.5 ms. The separate arm medians differed by +5.5 ms, so a strict comparison of those medians still misses the speech bar.

The earlier 84 ms first-short slowdown did not repeat. Six of ten paired first bytes were faster on the branch. The median paired change was -40.5 ms (range -429 to +613 ms). Both arms reused 1634 cached tokens on every short question. The earlier difference is consistent with run-to-run variation.

A separate control pressed the talk key during a cold idle read. With the frozen question sent 3.61/3.62 s after key-down and 1.30/1.31 s after key-up (main/branch), the runner released the cancelled task about 634/592 ms after question receipt. The question then needed the missing prefix. Its system-only request occupied the answer path for 12.87/12.99 s including queueing, and the first-byte gap was 13.32/13.50 s. Each arm ran once. With paced speech and actual stop acknowledgement, contention delayed receipt until 9.46/4.86 s after key-down and the gaps were 18.95/12.92 s. These interrupted reads explain a multi-second gap on the first turn. Both arms still rebuild the interrupted prefix.

The VM ran the installed Electron app on Windows Server 2022 with 8 GB RAM and two virtual CPUs shared by the whole OS. Its harness recorded the desktop at 30 fps and used real screen capture. The host replay used processor affinity, synthetic CPU contention, recorded speech, frozen question text and JPEGs. VM prompts contained about 1960 to 2000 tokens against 1830 to 1924 here. The cause of the VM's repeated gaps on warm questions remains unverified.
