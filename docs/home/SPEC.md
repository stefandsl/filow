# Home and guided onboarding

X-20a design for review against Filow 0.9.45, base `523badcc`. The clickable [Home reference](prototype/index.html) uses example device states. Its action buttons identify the destination. A product implementation must open that destination and read the device state.

## 1. Current entry points

Source locations below are relative to the pinned tree. The seven lines in the Welcome rail already describe the product in the user's language. They are static list items today (`apps/desktop/welcome.html:14` through line 27, `apps/desktop/welcome.css:1`, `packages/core/src/i18n/en.ts:187`). Only the Welcome form advances the guide.

| Surface | How someone reaches it today |
|---|---|
| Welcome, setup, later Preferences | Incomplete profile at `apps/desktop/main.js:2572` awaits Welcome before splash and servers. The same window opens from the Filow menu at line 2441. Language, intro and optional live practice, mic and hardware setup are sections in `apps/desktop/welcome.html:36`. The first-task shortcut is wired in `apps/desktop/welcome.ts:399`. |
| Splash and first visible workspace | After server readiness, main asks about outstanding setup. `apps/desktop/main.js:2800` constructs Local Settings with auto downloads or the app origin. At line 2809 pending practice takes precedence and preserves the setup destination. Line 2811 loads the result, then the timer shows the main window. On an ordinary returning launch the origin serves `apps/web/app/page.tsx:4`, which renders Teleprompter. “Stay in sync with slides” is a capability within this workspace, not a dedicated launch route. |
| Prompter, script editor/import, start mode, take, Screen Sense, display and log | The root page mounts the engine. File import and slide events enter at `apps/web/components/Teleprompter.tsx:230` and line 156. Its start dialog, display, edit and log controls are at lines 431, 645, 687 and 807. Screen Sense has a global shortcut (`apps/desktop/main.js:599`) and a region picker (`apps/desktop/picker.html:1`). |
| Pair panel, phone mirror, stage overlay and detached points | The header opens PairPanel at `apps/web/components/Teleprompter.tsx:637`. QR/code and device approval lead to the phone's `/mirror` (`apps/web/components/PairPanel.tsx:88`, `apps/web/app/mirror/page.tsx:1`). The desktop menu opens the floating displays at `apps/desktop/main.js:2469`. The overlay uses the compact mirror URL at line 2063 and the points controller is constructed at line 2142. |
| PowerPoint and browser presentations | PowerPoint ribbon/task pane loads the manifest's HTTPS entry (`apps/powerpoint/scripts/manifest.js:76`). The Filow menu can install or export the manifest (`apps/desktop/main.js:2463`). The extension action opens the deck side panel (`apps/browser/src/background.ts:16`, `apps/browser/manifest.json:21`). The desktop also follows a running slideshow. |
| OK Filow, model chooser, overlay, whiteboard and practice lesson | Prompter buttons at `apps/web/components/Teleprompter.tsx:644` and line 646, tray click at `apps/desktop/okfilow.js:919`, and configured talk shortcut. Native windows load `/okfilow/model`, `/okfilow/whiteboard`, `/okfilow/overlay` and `/okfilow/panel` in that file at lines 516, 630, 734 and 897. Guided lesson content has its own isolated window (`apps/desktop/okfilow-lesson.js:294`). |
| Dictation and Day-by-day | Enable dictation and set the hold shortcut in advanced settings (`apps/web/app/settings/local/page.tsx:932`, `apps/web/components/DictationSettings.tsx:55`), then use it in the target app. The prompter header links to `/day-by-day` on desktop while idle (`apps/web/components/Teleprompter.tsx:635`). Opening the list requests its own session (`apps/web/app/day-by-day/page.tsx:45`). |
| Settings, local setup, account | Header gear or desktop menu opens `/settings` (`apps/web/components/Teleprompter.tsx:639`, `apps/desktop/main.js:2444`). Advanced opens `/settings/local` (`apps/web/app/settings/page.tsx:217`). Configured account builds expose `/account` from advanced settings (`apps/web/app/settings/local/page.tsx:510`). |
| Help, tour, About/privacy and reporting | Header or advanced settings opens `/tour` (`apps/web/components/Teleprompter.tsx:634`, `apps/web/app/settings/local/page.tsx:509`). About and Report share a local window, accessible from the menu and startup failure recovery (`apps/desktop/main.js:2397`, lines 2517 and 2851). |

## 2. Home information architecture

Use a dedicated `/home` page. Keep the Welcome wordmark, localized tagline and ordered capability rail. Seven tool rows and two utility rows share a single adjacent detail card. On narrow screens the card follows the list. Each entry shows the named promise, all three instructions, current status with the reason, one primary action, and a separate play control. The instructions double as the transcript and timed captions. Reading the card cannot start a session, request permission or acquire the microphone.

| Entry and promise | How-to shown on hover, focus and tap | Primary action |
|---|---|---|
| **Talking points**. Track your talking points. | 1. Add the points you want to cover. 2. Start a take and speak naturally. 3. Watch each point tick as you cover it. | Open the prompter |
| **Slides**. Stay in sync with slides. | 1. Choose PowerPoint or a browser deck. 2. Connect the task pane or side panel. 3. Advance a slide to follow its points. | Set up slides |
| **Phone**. Follow along on your phone. | 1. Show the pairing code on this computer. 2. Scan the QR code with your phone. 3. Approve the phone and choose its controls. | Pair a phone |
| **OK Filow**. OK Filow points and draws. | 1. Select text or enable a screen-capable setup. 2. Open OK Filow and ask a question. 3. Read the answer beside your work. | Open OK Filow |
| **Whiteboard**. Step-by-step whiteboard. | 1. Open a whiteboard. 2. Ask for a diagram of your topic. 3. Step through the explanation. | Open the board |
| **Dictation**. Dictate into any app. | 1. Enable dictation and check your shortcut. 2. Place the cursor in a text field. 3. Hold the shortcut, speak, then release. | Set up dictation |
| **Day-by-day**. Daily tasks in Day-by-day. | 1. Choose today or tomorrow. 2. Type a task and add it to the list. 3. Mark the task complete when you finish. | Open my list |
| **Settings**. Choose how Filow works for you. | 1. Open Settings. 2. Choose your language and preferences. 3. Open advanced settings for local models. | Open settings |
| **Help**. Learn the controls at your own pace. | 1. Open the guided practice. 2. Follow the highlighted control. 3. Return Home when you are ready. | Open practice |

| Entry | Destination and action wiring | Ready, setup and explainer storyboard |
|---|---|---|
| Talking points | Navigate to existing `/`. Keep the current script and start handler. Recording starts only on Start take. | Show readiness for a take from selected speech backend, cached local STT or configured online service, selected decision mode and last mic result. An unchecked mic gets Check microphone. Clip shows editor points, Start take and first matched tick. Editing is available during setup. |
| Slides | New entry intent `/?entry=slides` mounts the existing prompter and opens a connector chooser. Desktop follow reads `slideshowState()` and subscribes via `onSlideshow`. For a task pane, the explicit Install action calls existing `installPowerPointAddin(win)` through the X-19-6 contextual install flow. Browser deck choice explains the installed extension's side panel. | A live slideshow or connected deck is ready. Otherwise name the missing connection. PowerPoint and the add-in are required only for the Office task pane. Clip shows deck choice, connection and slide 2 with its points. |
| Phone | New entry intent `/?entry=phone` opens the existing PairPanel after the session hook mounts. Give the panel a controlled initial-open prop. Reuse its QR/code, expiry, approve and revoke handlers. | No AI or mic. A connected approved mirror is ready. An unpaired device needs pairing, an offline relay needs reconnection. LAN needs reachability, remote access uses the user's sharing choice. Clip shows QR, scan, approve, with a synthetic code. |
| OK Filow | Call existing `openOkFilow(anchorOf(trigger))`. It invokes `okfilow:settings:openAsk`, or navigates to `/settings/local?okfilow=off#okfilow` if disabled. | Read enabled state, provider and selected plan. Text can be ready without vision or a mic. Show “Selected text only” for the Automatic low-memory tier. Screen needs a vision-capable provider and capture permission. Typed questions stay available when speech is unavailable. Clip shows a selection, typed question and answer. |
| Whiteboard | Use existing `openWhiteboard()`: `okfilow:settings:showWhiteboard` for desktop, `/okfilow/whiteboard` in a new browser tab for web. Preserve refusal on an unavailable desktop bridge. | Distinguish opening the board from generating lessons, which needs an available lesson provider and authorized engine session. Manual board access needs no microphone. Clip opens a board, requests a simple diagram and advances a step. |
| Dictation | Navigate to existing `/settings/local` with a new stable `#dictation` anchor around DictationSettings. Existing `dictation:settings:configure` writes explicit changes. The native hold/release hook runs in the target app. | Needs desktop input hook, permitted mic and ready speech backend. Inspect enabled, hookReady, selected chord and copy fallback from `dictation:settings:status`. Cleanup and punctuation are optional. Clip shows chord selection, text field and inserted words. Show the actual chord and allow reassignment for conflicts. |
| Day-by-day | Navigate to existing `/day-by-day`. Its page calls `daily.control("open")`. Typed create and complete stay on the existing session. | Ready for typing with a functioning desktop store. Mic/STT are optional for voice and a model grant is optional for assisted review. Clip shows Today, Add task and its checkbox. |
| Settings | Existing `/settings`, with the existing Advanced link to `/settings/local`. | Ready locally, independent of AI and permissions. Report download status in the relevant section. Clip changes locale and opens the model list. |
| Help | Slice 1 opens existing `/tour` with its current return. Slice 2 adds a Home return (§3). Offer About and Report through existing `about:open`. Web Help uses the inline capability guides when native practice is unavailable. | Reading guides requires no models, pairing or mic. Use the same capability checks for live practice as its target tool. Clip shows practice, highlighted control and Home. |

“Ready” describes the task named on the card. Display a reason beside “Needs setup” and keep the action enabled to reach recovery. “Downloading {n}%” applies only to entries that depend on the active job. If an optional model is downloading, keep the base task ready and label optional progress in its details. A missing desktop bridge explains desktop availability. Unknown, stale or failed probes must not appear as ready. §9 defines ownership.

## 3. Launch and return

Slice 1 changes only the ordinary fallback at `apps/desktop/main.js:2803` to `${APP_URL}/home`. Preserve the existing setup and pending-practice branches, including their stored return values: persist a practice setup destination only when there are accepted models (previously tested by comparing setupPage to APP_URL). Test both branches with and without pending practice. A new user who defers setup and practice, and a returning user without either, land on Home. Accepted setup still runs inside Local Settings.

Final contract (slice 3): after Welcome has persisted completion and queued any accepted work, show Home. Offer pending practice under Help and read the accepted job or deferred choice from X-19-6. Interrupted onboarding follows the existing retry rules. Slice 2 adds the exact literal `/home` to the tour return checks in both `apps/web/app/tour/page.tsx:23` and `apps/desktop/main.js:2808`. Keep the existing root and validated setup paths. Help can then use `/tour?next=%2Fhome`. Preserve existing deep links, QR parameters, compact mirror, account, task pane and extension URLs.

Slice 1 puts the Home link in the idle Teleprompter header. Hide it during a take or pending edits until slice 2 supplies the guarded return in every main workspace. From a recording or unsaved editor, offer the existing save/stop path and a cancel action before unmounting. Cancel retains the live take, script and phone session. Child utilities close back to their launching window. Add “Home” to the desktop and tray menus so a child opened by shortcut can raise the hub. Never draw Home over the audience mirror or an overlay. Returning from a capability restores focus to its row. The desktop currently registers neither a custom protocol nor a file association (`apps/desktop/single-instance.js:7`). A second instance restores the existing window and active work. Cold launch goes Home. Explicit tray OK Filow, screen capture, dictation, talk and emergency-stop shortcuts retain their current targets. Keep Quit last in the tray.

## 4. Guided onboarding V3

V2 measured a working mic cue in 1.8 s, Enter through the default steps, visible primary actions at 125% and 150%, and zero axe violations in its sampled states. Its recorded welcome-close to main interval was 10.3 to 15.9 s. Those historical runs used a different build. The 0.9.45 clean Windows observation used 8 GB and two cores and saw three unsolicited dialogs, a 6.9 GB offer alongside separately presented model sizes of roughly 0.5, 1.5 and 4.3 GB, and a download without percentage. Use a fresh profile with a missing firewall rule for the acceptance run. [V2 measurements and open items](../welcome/ONBOARDING-V2.md)

| Step | One decision and immediate outcome | Small explainer and how-to |
|---|---|---|
| Language | Accept system language or choose EN/IT/RU/RO/JA. Apply live. Keep appearance and startup collapsed. Enter continues. | Show the language list, current selection and Continue. |
| Explore Filow | Default Continue. All seven rows expose the same short how-to and playable scene as Home. Watching or choosing a tool is optional. | Keep the narrated intro primary. Expand the disclosure below it, select one row and play its guide. Offer practice from Home after onboarding. |
| Check microphone | Keep V2's meter, selected device name, heard cue, retry, OS privacy-settings action and skip. Stop every track when leaving. | Select the input, say a few words, watch the meter respond. No clip uses the real mic. |
| This computer | X-19-5 owns the screen-capable tier offer. X-19-6 owns download acceptance and progress. Read their selected tier and plan. | Inspect the offered size, continue, and find the same job on Home. |

Translate every visible step. Enter continues outside interactive controls and activates the focused control otherwise. Preserve Not now, microphone consent in the live test and the installer skip path.

X-19-6 owns the three first-start dialogs and their contextual alternatives for firewall, PowerPoint and cloud credentials. Home opens the pairing or Slides entry and hands off to those flows. X-19-2 owns speech model unpack, its failure reason and recovery. Home displays the state and recovery action supplied by the owner. X-19-6 supplies the shared download size, progress and remaining time to Welcome, Home and Settings.

## 5. Explainer production

Keep the existing Quick start intro MP4 and its localized audio, captions and English fallback under R295. R296 keeps it the main element at 560 px minimum width (1000×720) and 420 px (840×580), above a collapsed feature guide. Start muted and let the user enable narration on Play. The four supplementary walkthroughs and hub cards are interactive HTML instructions with three captioned states. They do not replace the onboarding video. R295 applies to every onboarding video and R296 to Quick start layout; supplemental DOM scenes have no video or spoken track. Use any optional muted WebM exception only on Home.

Ship scripted HTML/CSS scenes for the supplemental guides. Use the real Filow presentational controls with a synthetic, local view model. No capture of a user's desktop, external asset fetch, camera, audio track or inference. One poster and three beats, 2.2 seconds per beat (6.6 seconds total in the prototype). Keep an explicit Play/Pause/Replay and a visible ordered transcript. Mount one scene after Play. Unmount on card/route change and pause when the window is hidden. With reduced motion, render a still initially and cut between steps on explicit playback. No autoplay.

The existing English MP4 is 182,809 bytes plus a 16,809 byte PNG poster, before translated tracks. Nine clips at that size approach 1.8 MB. Target 12,000 incremental uncompressed bytes per scene including captions/poster, with a hard maximum of 250,000 bytes per independently usable clip including shared player cost. A CSS scene reuses existing glyphs and text across five locales and can grow with zoom. Use WebM only for an interaction that cannot be represented faithfully within the DOM. The same byte cap includes its poster and five VTT tracks.

Proposed `node scripts/make-home-guides.mjs --check`: consume versioned fixture states, action ids and the three caption keys from §8 in fixed order. Render presentational components with a fixed viewport, font set and deterministic clock at 0, 2200, 4400 and 6600 ms (completed frame). Emit the smallest lazy scene module or encoded muted exception plus still. Normalize timestamps and compare hashes across two runs. “Language”, “Explore”, “Mic” and “Setup” use the same producer. Pin renderer/encoder versions if rasterizing. Check scene byte size, three caption/visual pairs, locale parity, pause, replay, reduced-motion and zero media requests before activation. Existing `scripts/make-intro.mjs` and `scripts/intro-captions.mjs` provide the build precedent.

## 6. Components and tokens

Use Meta Astryx as a pattern reference. CLI/Core 0.7.17 `component Card`, `component Tooltip` and `docs tokens` describe discrete cards, 200 ms hover intent, keyboard/tap activation and semantic tokens. Keep the Filow React stack, shared Wordmark/Icon and existing theme/preference provider. Incremental Astryx runtime JS and CSS are **0 bytes**. The installed prebuilt core stylesheet alone is 314,582 bytes raw, 46,188 bytes at gzip level 9. This is the full distribution, not a measured tree-shaken import. No evidence here justifies a new runtime dependency. [Astryx source and MIT license](https://github.com/meta/astryx)

| Pattern | Filow implementation |
|---|---|
| List of actions and Card | A semantic nav of nine native buttons, grouped as seven tools and two utilities. One labelled adjacent article for the selected item. Reuse the Welcome order and existing icon names. Use a hairline around each frosted panel. |
| Tooltip triggers and disclosure | Pointer hover previews after 200 ms, keyboard focus immediately. Click, Space, Enter or touch pins the card and puts focus on its labelled region. Tab reaches its action without traversing every remaining row. The primary action is separate from selection. |
| Status, progress and button | Pair a state word with an icon and reason. Use native progress semantics and visible numeric text. Route links for navigation, buttons for IPC, play or retry. One primary action per card. |

### List and Dashboard

**Product build.** Ship Glass Gold in both themes and use Flat components. Home follows the existing theme preference, including Follow system theme. Settings owns that preference. Launch List for everyone (orchestrator default, owner may change). A fresh profile has no recent script or tasks. List opens with a guide and the prompter action already visible. Once the readiness, recent-script and task contracts exist, returning users can choose Dashboard in Settings. Both layouts use the same destinations.

The Prototype menu contains Layout, Scheme, Components and applicable Accent choices. The [archived schemes](archive.md), Tactile style, two-state theme and language previews, and Components demonstration strip are comparison tools only. Keep them out of product Home. Dashboard has one link per capability. Its chevron, name, promise and status share one hit area. Help sits beside Settings in the header.

| Home card | State and ownership in the app | Action and empty state |
|---|---|---|
| What do you want to do? | Reuse the seven capability predicates and localized reasons in §2. Join a downloading capability to its job ID in the §9 snapshot. Each row shows its promise, status and action. | Open uses the existing capability destination. Hover for 200 ms or focus for the three steps and explainer. Enter or click anywhere on the row to open its destination. Right Arrow or a touch tap focuses the guide, where the named primary action opens the destination. Close guide or Escape restores This computer. |
| This computer | Use the resolved setup tier from the accepted plan. Read microphone capture state and the current level only from an already active capture owner. Read percent and ETA from the same job revision as the affected row. Read phone connection from the current relay session. | Show the tier name, mic state with a level arc, model progress with a percentage ring, and paired/unpaired state. Hide the arc when idle and the ring when there is no job. Show estimating until rate and total are known. A missing relay snapshot displays an unknown state. |
| Continue | Add a small per-profile recent-script record on explicit script use, containing a display title and stable reference to the current script. The prompter owns the script today (`apps/web/app/api/script/route.ts`). Check that it still exists before offering resume. | Open the prompter with that script loaded and recording idle. For a fresh profile show “No recent script” and the Talking points action. |
| Today | Return a read-only count from the desktop daily store, scoped to the local calendar date, where `due` matches today and `done` is false. Refresh on task change, focus and local midnight. The task page already reads these fields through `DailyView`. | View tasks opens the existing Day-by-day page. Zero shows “All done for today”. An unavailable store shows an unavailable state. Opening Home must not create a daily capture session. |
| Tip | Use the localized Talking points guide, its three steps and its existing player state. No model call or activity history is needed. | Play guide opens the same preview and starts its clip. Keep subtitles and keyboard controls available. |

The greeting uses the device's local hour, with morning before noon, afternoon before 18:00 and evening thereafter. The prototype labels the illustrative script, count, device readings and row states as sample data. Destination dialogs illustrate where actions lead. Prompter, Whiteboard, Day-by-day and Settings in the top bar use the destinations in §2. Help opens practice from the same navigation bar.

| Decision factor | List | Dashboard |
|---|---|---|
| First-run clarity | The first capability already has an illustrated guide in view. | All seven promises and readiness states are visible together. The first guide requires hover, focus or tap. |
| Clicks from Home to start a ready take | Two with Talking points selected. Open the prompter, then choose Start. Selecting another row first adds one. | Two via the row's Open or the Prompter tab, then Start. Resume also opens the prompter idle. |
| Density | Two main panels. One capability's status and steps at a time. | Five cards, seven row states and six navigation destinations. Below 900 CSS pixels the cards stack and reaching Today or Tip requires more scrolling. |

### Glass Gold

Use the Filow action token `--accent: #FFB600` with `--on-accent: #111111` from `apps/web/app/theme-tokens.css`. Reserve the solid fill for one primary action per panel. Play guide and other secondary actions use ink and an outline. Hover deepens the fill to #EFAC00 and press to #DC9900. Use a #FFF0C8 selection tint in light, #463D29 in dark, with a gold leading bar. Keep body copy in ink. On light, bronze #745000 supplies the selected icon and completed check. Dark surfaces support gold icons or text.

The light ground grades from #E8F0F3 to #C9D8DF with translucent #F7FBFC panels. Dark grades from #30404C to #152431 with #20313F panels. Keep the broad soft shadows, quiet hairlines, serif tagline and titles, and system sans body. The gradient carries through the tinted panels without a live blur. Give functional gold marks a #604810 edge or track. Pair Ready with a dot, Downloading with a ring and numeric progress, and Needs setup with a hollow neutral marker. Use warm grey for status labels (#63594F light, #D4C8BB dark) and reserve red (#A43532 light, #FFB4AA dark) for errors.

Measured WCAG relative luminance ratios, rounded to two decimals. The illustration sheet was sampled from each rendered theme (#F0F6F8 and #273845). Other pairs use the opaque foreground and adjacent token colors.

| Gold use and contrast pair | Light | Dark |
|---|---:|---:|
| Primary ink on gold, resting / hover / pressed | 10.74 / 9.51 / 7.73 | 10.74 / 9.51 / 7.73 |
| Selected label ink on selection tint | 13.95 | 9.87 |
| Selected capability icon on tint, bronze / gold respectively | 6.42 | 6.09 |
| Completed check on illustration sheet, bronze / gold respectively | 6.66 | 6.87 |
| Gold focus ring against its outer edge | 4.91 | 4.91 |
| Gold progress ring, mic arc and slider fill against track | 4.91 | 4.91 |
| Gold Ready dot and Downloading segment against rim | 4.91 | 4.91 |
| Gold leading bar against edge / directly against selection tint | 4.91 / 1.55 | 4.91 / 6.09 |
| Decorative gold rule against illustration sheet | 1.61 | 6.87 |

The dark edge makes the bar and state indicators legible on light tints. The thin illustration rule carries no state. Gold-bearing text and icons reach at least 6.09:1 on the tested pairs.

Use a local system sans for body text and a local serif for headings. Use 4, 8, 12, 16, 24 and 32 px spacing steps, 8 px control corners and at least 40 px high capability links. Preserve an outlined current navigation pill with a bronze or gold underline. Reduce motion to immediate state changes. Use opaque panels for reduced transparency and system outlines in forced colors.

Implement WCAG 1.4.13: keep the preview across the gap and while pointer or focus is inside either region. Escape dismisses the transient selection and restores the pinned preview without requiring pointer movement or changing document.activeElement, including when focus is on the body, another control or the previewed row. Suppress re-open until a fresh entry. No timeout while reading. A new deliberate selection supersedes the previous one. The detail lives in document flow and remains reachable at high zoom. Expose its title, state and steps to assistive technology. Interactive actions belong in the article, never inside a tooltip role.

## 7. Baseline and performance budget

### Glass Gold hover timing

The earlier Glass light run recorded a single 166.7 ms interval. On the same headless Chromium build, DevTools LayerTree reported three backdrop-filter layers in the earlier List and zero in Glass Gold. Neither view loaded an image resource. Both draw the logo and previews inline. A replay of the earlier design peaked at 16.9 ms with blur enabled and 16.9 ms with blur disabled. Backdrop compositing was present and removable. The historical frame has no trace to establish its exact cause.

On Glass Gold the panels tint a static gradient directly. Hover updates the guide and selection without rebuilding header controls or Dashboard copy. At 1280 × 720, move the pointer over all seven capability rows twice, dwell 270 ms per row and record successive requestAnimationFrame timestamps from before the first move through the last dwell.

| Layout and theme | Intervals | Median ms | p95 ms | Maximum ms |
|---|---:|---:|---:|---:|
| List light | 243 | 16.7 | 16.8 | 16.9 |
| List dark | 242 | 16.7 | 16.8 | 16.9 |
| Dashboard light | 242 | 16.7 | 16.8 | 16.8 |
| Dashboard dark | 241 | 16.7 | 16.8 | 16.8 |

These timing samples predate the single-link Dashboard rows. Repeat the sweep on the product candidate. Check all seven guides and the three bottom-card actions at 1280 × 720, and check the header and row geometry from 900 px up.

### Desktop measurement

The tracked [desktop probe](../../tools/perf/home.cjs) runs the built production web app inside Filow's source Electron main process. The timer starts on the actual main window's native `show` event. It sends pointer input to Settings and stops when the visible Settings main landmark exists at `/settings`. Baseline clicks the prompter gear. Home selects the Settings row (`data-home-entry="settings"`) and activates its Settings link. Benchmark List as the default. Both arms use the same destination, clock, polling interval and fresh returning-user profile. A missing action, destination or sample fails the run.

From the repository root, prepare each disposable benchmark checkout with `npm ci`, `npm run build` and `npm run vendor -w apps/desktop`. Use the probe from the design revision for both arms. In PowerShell, set `$baseBuild` to the built baseline checkout and `$homeBuild` to the future built Home checkout. Use separate drives from the system profile for the checkout and temp/cache paths. Run sequentially with ports 4970 through 4972 free. Each command prints JSON and leaves a receipt under `tmp/home-perf`.

```powershell
1..20 | ForEach-Object { node tools/perf/home.cjs --baseline $baseBuild; if ($LASTEXITCODE) { throw "Baseline launch failed" } }
node tools/perf/home.cjs --baseline $baseBuild --sample
1..20 | ForEach-Object { node tools/perf/home.cjs --home $homeBuild; if ($LASTEXITCODE) { throw "Home launch failed" } }
node tools/perf/home.cjs --home $homeBuild --sample
```

Host baseline: 0.9.45 at `523badcc`, production build `O4CCzKNc2yrTVwxcnaX52`, Electron 45.3.2, 1280×820 window, fresh private profiles, offline, 32 logical processors. Use nearest-rank p95 (19th sorted launch of 20). Repeat **both arms** on the same Windows two-core, 8 GB VM with the same display at 60 Hz, GPU configuration and idle state before accepting slice 6. The host readings below establish the measurement procedure. VM and packaged Home results are pending.

| Metric | Observed baseline | Acceptance on paired hardware |
|---|---|---|
| Main window shown to Settings visible | p95 165.5 ms, range 76.1 to 181.9 ms, 20/20 launches | p95 ≤150 ms, 20/20 successful navigations. Run `node tools/autoloop/e2e/coldstart.mjs <qa-package> 5` on each package to check splash-to-main cost separately. |
| Input delay | p95 1.1 ms over 100 pointerdowns | p95 ≤max(16 ms, 3 × paired baseline p95). Measure renderer listener entry minus event timestamp, with click navigation suppressed for the sweep. |
| Long tasks | 0 tasks ≥50 ms in the sweep | 0 observed by PerformanceObserver during the same sweep. |
| Initial JS and CSS | JS 415,564 B; CSS 12,006 B | ≤230,000 B JS and ≤15,000 B CSS. Sum unique requested Next static files from navigation through the sweep, independently compressed at gzip level 9, including prefetches. Exclude HTML, fonts and media. |
| Renderer working set | 129,640 KiB at sweep end | ≤102,400 KiB at the same checkpoint, using the window renderer PID in `app.getAppMetrics()`. |
| Hover frames | rAF interval p95 16.8 ms, 1 of 642 intervals ≥33.4 ms | p95 ≤17 ms and ≥99% of intervals <33.4 ms. Sweep visible header controls on baseline and rail controls on Home. Dwell about 300 ms on each to exercise the hover delay. |

`--launch` measures the first row. `--sample` measures the other five on a separate fresh launch: it starts sampling at show and drives 100 pointer inputs about 100 ms apart. Repeat the interaction checks during a setup transfer in the packaged acceptance suite.

## 8. Accessibility and localization

Use a main landmark, navigation labelled Home, a single h1 and an h2 for the selected tool. In List, native buttons expose selected state and point to the detail region with aria-controls. Associate the selected trigger with its step text. The article's labelled heading receives focus when opened from a row. Tab and Shift+Tab traverse visible controls in reading order. Enter/Space select a row or activate a button. Enter follows a link. Escape closes an open dialog and returns focus to its opener. Otherwise it restores the pinned preview and preserves focus. No arrow-key navigation required for an ordinary list of buttons. Dashboard has one tab stop per capability. Enter follows its link, Right Arrow focuses its preview and Escape dismisses it. On touch a tap opens instructions before the separate action. Inline progress has a readable name/value. Announce completion, failure and meaningful milestones through one polite status. Never announce each byte. Forced colors uses system ink, border and focus colors. Preserve content and focus ordering when columns stack at 125%, 150% and narrow widths.

Gate the packaged views in light/dark, EN/IT/RU/RO/JA, at both zooms, keyboard-only and reduced motion. Require zero axe WCAG A/AA violations, zero horizontal overflow at 320 CSS px, visible focus, reachable Help and no clipped text. Verify touch and one Windows Narrator pass from the capability name to its steps and action. Decorative preview graphics are hidden from assistive technology when their text is already in the transcript. No clipped captions in Japanese or Russian.

**String contract.** Use the split dictionaries `packages/core/src/i18n/{en,it,ru,ro,ja}.ts` and typed keys. Reuse existing language names, `app.tagline`, names of model tiers, permission/recovery actions, V2 step headings, theme switches, About/Report, and existing short buttons wherever identical. Message formatting of numbers, units and remaining time uses Intl for the resolved locale. Preserve interpolation tokens in every translation. The following lists all proposed keys, including the three timed captions for each scene. The prototype's destination-dialog text is reference-only.

| Full key | English | Italiano |
|---|---|---|
| `home.points.name` | Talking points | Punti chiave |
| `welcome.featurePoints` (reuse) | Track your talking points | Tieni il filo dei tuoi punti |
| `home.points.action` | Open the prompter | Apri il gobbo |
| `home.points.step1` | Add the points you want to cover. | Aggiungi i punti da trattare. |
| `home.points.step2` | Start a take and speak naturally. | Avvia una prova e parla con naturalezza. |
| `home.points.step3` | Watch each point tick as you cover it. | Guarda i punti spuntarsi mentre li tratti. |
| `home.slides.name` | Slides | Diapositive |
| `welcome.featureSlides` (reuse) | Stay in sync with slides | Al passo con le tue slide |
| `home.slides.action` | Set up slides | Configura le diapositive |
| `home.slides.step1` | Choose PowerPoint or a browser deck. | Scegli PowerPoint o una presentazione nel browser. |
| `home.slides.step2` | Connect the task pane or side panel. | Collega il riquadro attività o il pannello laterale. |
| `home.slides.step3` | Advance a slide to follow its points. | Avanza di una diapositiva per seguirne i punti. |
| `home.phone.name` | Phone | Telefono |
| `welcome.featurePhone` (reuse) | Follow along on your phone | Segui i punti dal telefono |
| `home.phone.action` | Pair a phone | Abbina un telefono |
| `home.phone.step1` | Show the pairing code on this computer. | Mostra il codice di abbinamento sul computer. |
| `home.phone.step2` | Scan the QR code with your phone. | Scansiona il codice QR con il telefono. |
| `home.phone.step3` | Approve the phone and choose its controls. | Approva il telefono e scegli i suoi controlli. |
| `home.buddy.name` | OK Filow | OK Filow |
| `welcome.featureBuddy` (reuse) | OK Filow points and draws | OK Filow indica e disegna |
| `home.buddy.action` | Open OK Filow | Apri OK Filow |
| `home.buddy.step1` | Select text or enable a screen-capable setup. | Seleziona del testo o abilita una configurazione con visione. |
| `home.buddy.step2` | Open OK Filow and ask a question. | Apri OK Filow e fai una domanda. |
| `home.buddy.step3` | Read the answer beside your work. | Leggi la risposta accanto al tuo lavoro. |
| `home.board.name` | Whiteboard | Lavagna |
| `welcome.featureWhiteboard` (reuse) | Step-by-step whiteboard | Lavagna passo passo |
| `home.board.action` | Open the board | Apri la lavagna |
| `home.board.step1` | Open a whiteboard. | Apri una lavagna. |
| `home.board.step2` | Ask for a diagram of your topic. | Chiedi un diagramma sul tuo argomento. |
| `home.board.step3` | Step through the explanation. | Segui i passaggi della spiegazione. |
| `home.dictation.name` | Dictation | Dettatura |
| `welcome.featureDictation` (reuse) | Dictate into any app | Detta in qualsiasi app |
| `home.dictation.action` | Set up dictation | Configura la dettatura |
| `home.dictation.step1` | Enable dictation and check your shortcut. | Attiva la dettatura e controlla la scorciatoia. |
| `home.dictation.step2` | Place the cursor in a text field. | Posiziona il cursore in un campo di testo. |
| `home.dictation.step3` | Hold the shortcut, speak, then release. | Tieni premuta la scorciatoia, parla e rilasciala. |
| `home.daily.name` | Day-by-day | Giorno per giorno |
| `welcome.featureDaily` (reuse) | Daily tasks in Day-by-day | Lista Giorno per giorno |
| `home.daily.action` | Open my list | Apri la mia lista |
| `home.daily.step1` | Choose today or tomorrow. | Scegli oggi o domani. |
| `home.daily.step2` | Type a task and add it to the list. | Scrivi un’attività e aggiungila alla lista. |
| `home.daily.step3` | Mark the task complete when you finish. | Segna l’attività come completata quando hai finito. |
| `home.settings.name` | Settings | Impostazioni |
| `home.settings.promise` | Choose how Filow works for you | Scegli come usare Filow |
| `home.settings.action` | Open settings | Apri le impostazioni |
| `home.settings.step1` | Open Settings. | Apri le impostazioni. |
| `home.settings.step2` | Choose your language and preferences. | Scegli la lingua e le preferenze. |
| `home.settings.step3` | Open advanced settings for local models. | Apri le impostazioni avanzate per i modelli locali. |
| `home.help.name` | Help | Aiuto |
| `home.help.promise` | Learn the controls at your own pace | Scopri i comandi con i tuoi tempi |
| `home.help.action` | Open practice | Apri la guida pratica |
| `home.help.step1` | Open the guided practice. | Apri la guida pratica. |
| `home.help.step2` | Follow the highlighted control. | Segui il comando evidenziato. |
| `home.help.step3` | Return Home when you are ready. | Torna alla Home quando vuoi. |
| `home.title` | Home | Home |
| `home.how` | How it works | Come funziona |
| `home.ready` | Ready | Pronto |
| `home.setup` | Needs setup | Da configurare |
| `home.checking` | Checking availability | Verifica disponibilità |
| `home.progress` | Downloading {n}% | Download al {n}% |
| `home.eta` | About {time} left | Circa {time} rimanenti |
| `home.estimating` | Estimating time | Calcolo del tempo rimanente |
| `home.size` | Download size: {size} | Dimensione del download: {size} |
| `home.pending` | Waiting for connection | In attesa di connessione |
| `home.verify` | Verifying download | Verifica del download |
| `home.retry` | Retry download | Riprova il download |
| `home.desktop` | Open in the desktop app | Apri nell’app desktop |
| `home.textOnly` | Selected text only | Solo testo selezionato |
| `home.mic` | Check microphone | Controlla il microfono |
| `home.connection` | Connect a device | Collega un dispositivo |
| `home.provider` | Choose a provider | Scegli un fornitore |
| `home.model` | Set up local models | Configura i modelli locali |
| `home.hook` | Check the shortcut | Controlla la scorciatoia |
| `home.failed` | Setup interrupted | Configurazione interrotta |
| `home.play` | Play guide | Avvia guida |
| `home.pause` | Pause guide | Sospendi guida |
| `home.replay` | Replay guide | Rivedi la guida |
| `home.back` | Back to Home | Torna alla Home |
| `home.stopReturn` | End take and return Home | Concludi la prova e torna alla Home |
| `home.powerpoint` | Connect PowerPoint | Collega PowerPoint |
| `home.pptHint` | Install the Filow task pane for this computer. | Installa il riquadro attività di Filow su questo computer. |
| `home.guide.language.step1` | Open the language list. | Apri la lista delle lingue. |
| `home.guide.language.step2` | Choose a language. | Scegli una lingua. |
| `home.guide.language.step3` | Continue in that language. | Continua nella lingua scelta. |
| `home.guide.explore.step1` | Choose a capability. | Scegli una funzione. |
| `home.guide.explore.step2` | Play its guide. | Avvia la sua guida. |
| `home.guide.explore.step3` | Continue when ready. | Continua quando vuoi. |
| `home.guide.microphone.step1` | Check the selected input. | Controlla l’ingresso selezionato. |
| `home.guide.microphone.step2` | Say a few words. | Pronuncia qualche parola. |
| `home.guide.microphone.step3` | Look for the moving meter. | Guarda se l’indicatore si muove. |
| `home.guide.computer.step1` | Check the download size. | Controlla la dimensione del download. |
| `home.guide.computer.step2` | Choose Download or Not now. | Scegli Scarica o Non ora. |
| `home.guide.computer.step3` | Follow progress on Home. | Segui i progressi nella Home. |
| `home.sizeUnknown` | Download size unavailable | Dimensione del download non disponibile |
| `home.paused` | Download paused | Download in pausa |
| `home.deferred` | Set up later in Settings | Configura più tardi nelle impostazioni |
| `home.checkSetup` | Try the setup check again | Riprova la verifica della configurazione |
| `home.unavailable` | Currently unavailable | Al momento non disponibile |
| `home.micPermission` | Allow microphone access | Consenti l’accesso al microfono |
| `home.office` | Connect your presentation | Collega la presentazione |
| `home.boardProvider` | Choose a provider for lessons | Scegli un fornitore per le lezioni |
| `home.store` | Reopen the task list | Riapri la lista delle attività |
| `home.dash.layout` | Home layout | Disposizione Home |
| `home.dash.list` | List | Elenco |
| `home.dash.dashboard` | Dashboard | Panoramica |
| `home.dash.morning` | Good morning | Buongiorno |
| `home.dash.afternoon` | Good afternoon | Buon pomeriggio |
| `home.dash.evening` | Good evening | Buonasera |
| `home.dash.choose` | What do you want to do? | Cosa vuoi fare? |
| `home.dash.computer` | This computer | Questo computer |
| `home.dash.tier` | Setup tier | Profilo di configurazione |
| `home.dash.listening` | Listening · {level} dB | In ascolto · {level} dB |
| `home.dash.idle` | Idle | Inattivo |
| `home.dash.paired` | Paired | Abbinato |
| `home.dash.unpaired` | Unpaired | Non abbinato |
| `home.dash.resume` | Continue | Continua |
| `home.dash.noScript` | No recent script | Nessun copione recente |
| `home.dash.openScript` | Open script | Apri copione |
| `home.dash.today` | Today | Oggi |
| `home.dash.oneTask` | 1 task left | 1 attività da completare |
| `home.dash.tasks` | {n} tasks left | {n} attività da completare |
| `home.dash.allDone` | All done for today | Tutto completato per oggi |
| `home.dash.viewTasks` | View tasks | Vedi attività |
| `home.dash.tip` | Tip | Suggerimento |
| `home.dash.tipTitle` | Rehearse with talking points | Fai una prova con i punti chiave |
| `home.dash.closeGuide` | Close guide | Chiudi guida |
| `home.dash.open` | Open {name} | Apri {name} |

RU, RO and JA ship in the same slice as their corresponding EN/IT changes. Reject missing, empty or English fallback captions on these screens. Review terminology in context and preserve platform-specific key names.

Earlier List prototype checks: Playwright exercised all nine actions in EN and IT, the talking-points clip, pointer hover and keyboard selection. A 320 CSS px touch run tapped all nine rows, including the label inside the button, and reached the associated instructions with no horizontal overflow. Preserve the trigger and its descendants during focus-driven updates so a tap can finish on the original target. All seven screenshot states (four size/theme combinations, two Whiteboard hover previews and Italian Home) had zero axe A/AA violations. Escape restored the pinned preview with focus on the body, row or guide control. The clip held all three ticks at completion and Replay restarted at zero. CSS zoom checks at 125% and 150% found no horizontal overflow. Native scaling and a screen-reader pass remain packaged checks.

Round 3 Dashboard checks in Chrome covered both themes and EN/IT at 900, 950, 1000, 1090, 1100, 1280, 1451 and 1920 CSS px. All 32 states kept the header controls on one line with zero horizontal overflow or row-name collisions. All seven Italian Dashboard rows at 320 px opened their guides by touch and reached the destination dialog. The four Dashboard screenshot states and the open Prototype menu passed the sampled axe A/AA checks.

## 9. Minimal back-end contracts

**Snapshot.** New read-only IPC `home:state()` returns `{revision, capabilities: {[id]: {state, reason?, jobId?, mode?}}, job?}`. Use the predicates in §2 with existing speech, model, hook, slideshow, pairing and settings state. Return checking for unknown evidence. Refresh on Home focus and on relevant setting or connection changes. Web-only capabilities use their existing local state. A card never opens a mic, requests elevation or starts inference to determine readiness. Use allowlisted reason codes; keep device identifiers, keys, screenshots and pairing codes out of the snapshot.

**Download state, consumed in slice 3.** Project the X-19-6 job ID, revision, phase, byte counts, percent, ETA and recovery action into the snapshot. Subscribe before the initial read, discard older revisions, and refresh after reconnect. Use its formatted progress and X-19-2 unpack result in every affected card. Unknown totals show estimating. Setup actions open the existing owner's UI.

**Dashboard reads, slice 5.** Extend the snapshot with resolved tier, mic status and optional active level, and pairing status. Read the current profile's optional recent script as {ref, title} and today's optional daily summary as {localDate, incompleteCount}. Distinguish a successful empty lookup from an unavailable owner. Validate the reference on resume. Refresh on script or task changes, local midnight and focus. Keep only an explicit Dashboard choice in the existing preferences store. Missing or invalid preferences resolve to List.

## 10. Delivery slices and acceptance

Ship each slice as one reversible change. No experiment flag. For each candidate run CI-prepared typecheck, lint and Vitest, including legacy route and preference tests. Use isolated packaged fixtures via `tools/autoloop/e2e/test-launch.cjs`. Keep labeled screenshots with build SHA, viewport, locale, theme and zoom.

| Slice | Change and test | Pass bar |
|---|---|---|
| 1. Launch and links | Add the Glass Gold, Flat List at `/home` with nine destinations, an idle header link back and the fallback in §3. Points/Slides/Phone go to `/`, Dictation to `/settings/local`, and the other five use their existing destinations in §2. Unit-test fallback, pending practice and auto setup. In packaged e2e open each entry, take a screenshot and exercise the idle header link before starting a take. | 4/4 ordinary returning launches reach Home, 9/9 destinations respond, 0 lost takes. Both existing setup and practice branches pass. |
| 2. Contextual actions and returns | Add Slides and Phone intents that open the X-19-6 Office and firewall entry points, Dictation anchor, Home menu and tray item, save/stop/cancel guards and workspace returns. Extend tour and desktop allowlist tests for Home, root, setup and rejected near matches. Exercise cancel during a packaged take and capture the return to Home. | 2/2 contextual entries reach the requested flow, 2/2 tour allowlists pass, 0 interrupted takes on cancel. |
| 3. Readiness and setup progress | Implement the read-only capability snapshot. After Welcome, show Home for accepted or deferred setup and put pending practice under Help. Unit-test unknown, stale and out-of-order state. Replay X-19-6 events and the X-19-2 unpack outcome in packaged fixtures. Capture Welcome, Home and Settings at one revision. | 9/9 capability fixtures match; 3/3 views agree on bytes and percent; 0 stale revisions displayed after reconnect. |
| 4. Guided onboarding and clips | Ship captioned hub scenes and four supplemental step guides, using X-19-5's selected tier. Run intro-media and welcome-layout tests plus packaged onboarding with keyboard, fake mic, device failure and localized screenshots. | 9 hub and 4 supplemental guides ≤250,000 bytes each; 5/5 languages have captions and intro audio; 0 autoplay audio; Enter reaches Home in ≤4 default Continue actions. |
| 5. Dashboard opt-in | After slice 3, implement the Dashboard reads in §9 and ship the view, Settings choice and §8 strings together. Test missing and stale script refs, zero and unavailable task counts, local midnight and idle mic. In the package choose Dashboard, relaunch, open all seven links and return to List. Capture fresh and populated profiles. | 2/2 preferences survive restart, 100% of unset preferences open List, 7/7 links open their destination, 0 mic starts on Home. All five locales pass the single-row header and row-name checks in R443. |
| 6. Performance and accessibility | Run §7 paired probes and packaged checks in both layouts. Capture both themes and sizes. Check Escape with focus on the body and on a previewed row. Exercise touch and Narrator. | All §7 budgets on matched two-core runs, 2/2 Escape cases preserve focus, 0 axe violations and 0 clipped controls at either zoom, first point tick and phone pairing both succeed. |

## 11. Risks and boundaries

Moving launch changes when the engine starts. A phone must still pair when the Phone action opens the existing prompter session, and returning during a live take must respect its recording owner. Readiness can go stale between display and activation. Recheck at the action and preserve the user's input on failure. A shortcut may also belong to another app. Allow testing and changing the binding without claiming exclusive ownership. Keep the existing platform-specific privilege, capture, spend and private-profile restrictions.

Desktop Office integration, OS mic/firewall prompts, first matched speech, native return focus and the two-core performance budget require packaged candidate evidence. The prototype exercises layout and interactions with synthetic state. Product changes, installer changes, new models/providers, automatic shortcut reassignment, changing external deck/phone UIs and release are outside X-20a. A separate reviewer assesses this spec before implementation.
