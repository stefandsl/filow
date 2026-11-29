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
| **OK Filow**. Ask about your selection or screen. | 1. Select text or enable a screen-capable setup. 2. Open OK Filow and ask a question. 3. Read the answer beside your work. | Open OK Filow |
| **Whiteboard**. Build a visual explanation step by step. | 1. Open a whiteboard. 2. Ask for a diagram of your topic. 3. Step through the explanation. | Open the board |
| **Dictation**. Dictate into any app. | 1. Enable dictation and check your shortcut. 2. Place the cursor in a text field. 3. Hold the shortcut, speak, then release. | Set up dictation |
| **Day-by-day**. Keep a daily list of tasks. | 1. Choose today or tomorrow. 2. Type a task and add it to the list. 3. Mark the task complete when you finish. | Open my list |
| **Settings**. Choose how Filow works for you. | 1. Open Settings. 2. Choose your language and preferences. 3. Open advanced settings for local models. | Open settings |
| **Help**. Learn the controls at your own pace. | 1. Open the guided practice. 2. Follow the highlighted control. 3. Return Home when you are ready. | Open practice |

| Entry | Destination and action wiring | Ready, setup and explainer storyboard |
|---|---|---|
| Talking points | Navigate to existing `/`. Keep the current script and start handler. Recording starts only on Start take. | Show readiness for a take from selected speech backend, cached local STT or configured online service, selected decision mode and last mic result. An unchecked mic gets Check microphone. Clip shows editor points, Start take and first matched tick. Editing is available during setup. |
| Slides | New entry intent `/?entry=slides` mounts the existing prompter and opens a connector chooser. Desktop follow reads `slideshowState()` and subscribes via `onSlideshow`. For a task pane, the explicit Install action calls existing `installPowerPointAddin(win)` through the proposed IPC in §9. Browser deck choice explains the installed extension's side panel. | A live slideshow or connected deck is ready. Otherwise name the missing connection. PowerPoint and the add-in are required only for the Office task pane. Clip shows deck choice, connection and slide 2 with its points. |
| Phone | New entry intent `/?entry=phone` opens the existing PairPanel after the session hook mounts. Give the panel a controlled initial-open prop. Reuse its QR/code, expiry, approve and revoke handlers. | No AI or mic. A connected approved mirror is ready. An unpaired device needs pairing, an offline relay needs reconnection. LAN needs reachability, remote access uses the user's sharing choice. Clip shows QR, scan, approve, with a synthetic code. |
| OK Filow | Call existing `openOkFilow(anchorOf(trigger))`. It invokes `okfilow:settings:openAsk`, or navigates to `/settings/local?okfilow=off#okfilow` if disabled. | Read enabled state, provider and selected plan. Text can be ready without vision or a mic. Show “Selected text only” for the Automatic low-memory tier. Screen needs a vision-capable provider and capture permission. Typed questions stay available when speech is unavailable. Clip shows a selection, typed question and answer. |
| Whiteboard | Use existing `openWhiteboard()`: `okfilow:settings:showWhiteboard` for desktop, `/okfilow/whiteboard` in a new browser tab for web. Preserve refusal on an unavailable desktop bridge. | Distinguish opening the board from generating lessons, which needs an available lesson provider and authorized engine session. Manual board access needs no microphone. Clip opens a board, requests a simple diagram and advances a step. |
| Dictation | Navigate to existing `/settings/local` with a new stable `#dictation` anchor around DictationSettings. Existing `dictation:settings:configure` writes explicit changes. The native hold/release hook runs in the target app. | Needs desktop input hook, permitted mic and ready speech backend. Inspect enabled, hookReady, selected chord and copy fallback from `dictation:settings:status`. Cleanup and punctuation are optional. Clip shows chord selection, text field and inserted words. Show the actual chord and allow reassignment for conflicts. |
| Day-by-day | Navigate to existing `/day-by-day`. Its page calls `daily.control("open")`. Typed create and complete stay on the existing session. | Ready for typing with a functioning desktop store. Mic/STT are optional for voice and a model grant is optional for assisted review. Clip shows Today, Add task and its checkbox. |
| Settings | Existing `/settings`, with the existing Advanced link to `/settings/local`. | Ready locally, independent of AI and permissions. Report download status in the relevant section. Clip changes locale and opens the model list. |
| Help | Desktop opens existing `/tour` with a Home return. Offer About and Report through existing `about:open`. Web Help uses the inline capability guides when native practice is unavailable. | Reading guides requires no models, pairing or mic. Use the same capability checks for live practice as its target tool. Clip shows practice, highlighted control and Home. |

“Ready” describes the task named on the card. Display a reason beside “Needs setup” and keep the action enabled to reach recovery. “Downloading {n}%” applies only to entries that depend on the active job. If an optional model is downloading, keep the base task ready and label optional progress in its details. A missing desktop bridge explains desktop availability. Unknown, stale or failed probes must not appear as ready. §9 defines ownership.

## 3. Launch and return

First launch on a new profile opens Welcome. Completing, skipping or normally closing it persists the existing completion semantics and opens Home. Closing early means defer the unanswered setup. Shutdown/crash before completion preserves the existing retry rules. A completed V2 profile goes straight to Home on every ordinary cold launch. Keep splash and server health checks. Replace the firstPage choice with Home after scheduling the accepted setup. Slice 1 reuses the existing transfers from an app-shell runner. Slice 3 replaces that runner with a durable queue. Opening Settings is optional in both slices.

Migrate pending practice into a Help invitation. Migrate validated legacy model choices into one pending setup job, consume once and acknowledge after durable acceptance. Never restore a saved arbitrary URL. Allowlisted old `/tour?next=...` links still complete their explicit flow. Use `/home` as the return for newly launched practice. Preserve ordinary `/` bookmarks, deep links, QR query parameters, task-pane, mirror, compact overlay, account and extension URLs. Maintain the existing origin and IPC guards.

Place a visible Home link at the head of every main workspace. From a recording or unsaved editor, offer the existing save/stop path and a cancel action before unmounting. Cancel retains the live take, script and phone session. Child utilities close back to their launching window. Add “Home” to the desktop and tray menus so a child opened by shortcut can raise the hub. Never draw Home over the audience mirror or an overlay. Returning from a capability restores focus to its row. The desktop currently registers neither a custom protocol nor a file association (`apps/desktop/single-instance.js:7`). A second instance restores the existing window and active work. Cold launch goes Home. Explicit tray OK Filow, screen capture, dictation, talk and emergency-stop shortcuts retain their current targets. Keep Quit last in the tray.

## 4. Guided onboarding V3

V2 measured a working mic cue in 1.8 s, Enter through the default steps, visible primary actions at 125% and 150%, and zero axe violations in its sampled states. Its recorded welcome-close to main interval was 10.3 to 15.9 s. Those historical runs used a different build. The 0.9.45 clean Windows observation used 8 GB and two cores and saw three unsolicited dialogs, a 6.9 GB offer alongside separately presented model sizes of roughly 0.5, 1.5 and 4.3 GB, and a download without percentage. Use a fresh profile with a missing firewall rule for the acceptance run. [V2 measurements and open items](../welcome/ONBOARDING-V2.md)

| Step | One decision and immediate outcome | Small explainer and how-to |
|---|---|---|
| Language | Accept system language or choose EN/IT/RU/RO/JA. Apply live. Keep appearance and startup collapsed. Enter continues. | Show the language list, current selection and Continue. |
| Explore Filow | Default Continue. All seven rows expose the same short how-to and playable scene as Home. Watching or choosing a tool is optional. | Open one row, play its scene, continue. Offer practice from Home after onboarding. |
| Check microphone | Keep V2's meter, selected device name, heard cue, retry, OS privacy-settings action and skip. Stop every track when leaving. | Select the input, say a few words, watch the meter respond. No clip uses the real mic. |
| This computer | Show the resolved tier and what it can do. A two-core/8 GB text-only recommendation says so next to a screen-capable alternative with its cost. One decision accepts the complete missing set or defers it. Keep the installer-selected skip path. | Inspect the size, accept once, follow overall progress on Home. Back and retry reuse the same plan. |

Translate every visible step. Enter activates Continue with focus outside interactive controls. It must still operate the currently focused radio/button normally. Escape on the final offer selects Not now. OS mic consent is contextual to the live test. No first-start firewall probe or elevation: PairPanel's existing LAN action invokes `net:allowFirewall` after the person asks to allow the connection. Preserve private mode and OS restrictions. On Slides, offer Office setup only after selecting PowerPoint, keep the established registration of an already installed add-in. Cloud selection opens a localized credential form for the selected provider, saving through the protected secret store. Missing keys at startup produce no dialog. Keep cancellation and offline/local alternatives on that same screen.

Welcome, Home and Settings render one persisted plan, with the same rounded decimal GB and byte denominator (§9). Accept once to queue every missing selected asset, including the runtime where needed. Show aggregate percent, remaining time once measurable, retry on failure, Stop and resume. Continue to Home immediately. No installation depends on keeping Settings visible.

## 5. Explainer production

Ship scripted HTML/CSS scenes. Use the real Filow presentational controls with a synthetic, local view model. No capture of a user's desktop, external asset fetch, camera, audio track or inference. One poster and three beats, 2.2 seconds per beat (6.6 seconds total in the prototype). Keep an explicit Play/Pause/Replay and a visible ordered transcript. Mount one scene after Play. Unmount on card/route change and pause when the window is hidden. With reduced motion, render a still initially and cut between steps on explicit playback. No autoplay.

The existing English MP4 is 182,809 bytes plus a 16,809 byte PNG poster, before translated tracks. Nine clips at that size approach 1.8 MB. Target 12,000 incremental uncompressed bytes per scene including captions/poster, with a hard maximum of 250,000 bytes per independently usable clip including shared player cost. A CSS scene reuses existing glyphs and text across five locales and can grow with zoom. Use WebM only for an interaction that cannot be represented faithfully within the DOM. The same byte cap includes its poster and five VTT tracks.

Proposed `node scripts/make-home-guides.mjs --check`: consume versioned fixture states, action ids and the three caption keys from §8 in fixed order. Render presentational components with a fixed viewport, font set and deterministic clock at 0, 2200 and 4400 ms. Emit the smallest lazy scene module or encoded muted exception plus still. Normalize timestamps and compare hashes across two runs. “Language”, “Explore”, “Mic” and “Setup” use the same producer. Pin renderer/encoder versions if rasterizing. Check scene byte size, three caption/visual pairs, locale parity, pause, replay, reduced-motion and zero media requests before activation. Existing `scripts/make-intro.mjs` and `scripts/intro-captions.mjs` provide the build precedent.

## 6. Components and tokens

Use Meta Astryx as a pattern reference. CLI/Core 0.7.17 `component Card`, `component Tooltip` and `docs tokens` describe discrete cards, 200 ms hover intent, keyboard/tap activation and semantic tokens. Keep the Filow React stack, shared Wordmark/Icon and existing theme/preference provider. Incremental Astryx runtime JS and CSS are **0 bytes**. The installed prebuilt core stylesheet alone is 314,582 bytes raw, 46,188 bytes at gzip level 9. This is the full distribution, not a measured tree-shaken import. No evidence here justifies a new runtime dependency. [Astryx source and MIT license](https://github.com/meta/astryx)

| Pattern | Filow implementation |
|---|---|
| List of actions and Card | A semantic nav of nine native buttons, grouped as seven tools and two utilities. One labelled adjacent article for the selected item. Reuse the Welcome order and existing icon names. Only the detail needs a border. |
| Tooltip triggers and disclosure | Pointer hover previews after 200 ms, keyboard focus immediately. Click, Space, Enter or touch pins the card and puts focus on its labelled region. Tab reaches its action without traversing every remaining row. The primary action is separate from selection. |
| Status, progress and button | Pair a state word with an icon and reason. Use native progress semantics and visible numeric text. Route links for navigation, buttons for IPC, play or retry. One primary action per card. |

Use scoped Home aliases of Filow's semantic theme roles. Light/dark values in prototype order: body `#f6f5ef/#171b18`, surface `#fffefa/#222722`, primary text `#20231f/#f1f2e9`, secondary `#596056/#b4bdb0`, divider `#c9cdc1/#454c43`, selection `#e4eadb/#324035`, accent text `#38563b/#c0d7ac`, focus `#2b7047/#b9e1a3`. Ochre illustration ground `#eac87e` carries dark text in both themes. Respect explicit theme and existing contrast-corrected system accent. Use system UI 16 px/1.45, Georgia display headings 32 to 64 px, native fallbacks and rem equivalents in production. Spacing steps 4/8/12/16/24/32/48 px. Control radius 8 px, preview 12 px, card 18 px, focus outline 3 px with 3 px offset. Keep rows at least 42 px tall. Use instantaneous state swaps. Any opacity transition ≤120 ms and zero with reduced motion.

Implement WCAG 1.4.13: keep the preview across the gap and while pointer or focus is inside either region. Escape dismisses the transient selection and restores the pinned preview without requiring pointer movement or stealing another window's focus. Suppress re-open until a fresh entry. No timeout while reading. A new deliberate selection supersedes the previous one. The detail lives in document flow and remains reachable at high zoom. Expose its title, state and steps to assistive technology. Interactive actions belong in the article, never inside a tooltip role.

## 7. Baseline and performance budget

Measure the working page people receive now before evaluating Home. Sampled the release workspace's production Next output at the pinned SHA (build ID `O4CCzKNc2yrTVwxcnaX52`). Isolated Windows desktop host, 1280×720, one cold Chromium context, service workers blocked, scripted same-origin delivery of the built HTML/static chunks, no API or WebSocket traffic. A second probe loaded those same bytes in a 1280×720 isolated Electron 45.3.2 BrowserWindow. These are renderer measurements, not full Filow cold-start results or measurements on the two-core VM.

| Metric | Current production renderer sample | Home acceptance target and measurement command |
|---|---|---|
| Interactive after native window show | 29 ms to open the pairing dialog after showing the isolated Electron window. Load finished 400 ms before show. Separate headless browser observed the Settings control 1,811 ms from navigation start, including harness latency. | p95 ≤150 ms from actual main-window show to a successful navigation action, 20 fresh launches. Run proposed `node tools/autoloop/e2e/home.mjs --perf --runs 20` with the candidate package. Record process start, window show, first action and destination. Run `node tools/autoloop/e2e/coldstart.mjs <qa-package> 5` alongside it to catch work moved behind the splash. |
| Input delay | Twenty real pointerdowns on Settings (navigation prevented), p95 1.0 ms, max 2.3 ms. | p95 ≤35 ms, max ≤100 ms across 100 clicks/key presses during cold load, setup progress and idle. Same perf command, event timestamp to listener start. Also save Event Timing interaction-to-paint. Exclude deliberate hover intent. |
| Long tasks | Zero observed tasks ≥50 ms in the browser sample through the 20 clicks. | Zero ≥50 ms from show through first 5 seconds and through a ten-second hover sweep. Same command, buffered PerformanceObserver in renderer init script. |
| First-view JS and CSS | Sum of unique loaded files: JS 1,329,789 raw / 405,817 gzip bytes, CSS 55,105 / 12,002. HTML and fonts excluded. | Total initial JS ≤230,000 gzip bytes, CSS ≤15,000. Home-specific JS ≤18,000, CSS ≤4,000 of those totals. `node tools/autoloop/e2e/home.mjs --assets` (proposed): collect request URLs at cold launch through idle, sum file sizes and independent gzip level 9, include prefetches, also report inline bytes. No engine, model loader, editor or media prefetch on Home. |
| Memory | Electron renderer working set 93,588 KiB after opening the dialog. Browser sample's JS heap was 8,983,708 bytes. | Renderer working set ≤100 MiB after 10 s idle, ≤5 MiB retained growth after 30 Home/tool cycles and return to idle. Same perf command, `app.getAppMetrics()` matched to renderer PID and CDP heap metrics. Report whole process tree separately. |
| Hover frames | Frame interval p95 16.8 ms over 120 frames, both idle and during a separate header sweep (12 alternating passes, 12 Playwright pointer moves per pass, zero frames ≥33.4 ms). Current prompter has no Home hover card. | At 60 Hz target p95 ≤17 ms and ≥99% of frames <33.4 ms through ten sweeps of the rail, at rest and while downloading. Same command, CDP pointer movements and rAF timestamps during preview changes. |

Baseline reproduction: run `python -B probe.py` with Playwright in an isolated profile (private measurement driver, described here for reimplementation). Intercept the navigation to serve `.next/server/app/index.html`, resolve `/_next/static/*` in `.next/static`, and reject all outbound requests. Wait for `a.settings-link`, record `performance.now()`, capture `performance.now() - event.timeStamp` in a pointerdown listener, and use 20 Playwright clicks. Sum `len(data)` and `len(gzip.compress(data,9))` per unique JS/CSS URL. For working set and native show timing run `electron window.cjs` (private probe): serve the same static assets on an ephemeral loopback port, await loadURL and 400 ms, timestamp immediately before showInactive, activate PairPanel, await a frame and assert `.pairmodal`. Sample `app.getAppMetrics()` for `webContents.getOSProcessId()`. Retain the sample count with each result. Full packaged baseline and candidate must run on the same Windows VM, 8 GB/two cores, same display, no GPU acceleration difference, fresh profiles, fixed model fixture and isolated ports. Compare time to first demonstrated action as well as the first paint.

## 8. Accessibility and localization

Use a main landmark, navigation labelled Home, a single h1 and an h2 for the selected tool. Native buttons expose selected state and point to the detail region with aria-controls. Associate the selected trigger with its step text. The article's labelled heading receives focus when opened from a row. Tab and Shift+Tab traverse visible controls in reading order. Enter/Space select a row or activate a button. Enter follows a link. Escape restores the pinned preview, closes a dialog first, and returns focus to its opener. No arrow-key navigation required for an ordinary list of buttons. On touch a tap opens instructions before the separate action. Inline progress has a readable name/value. Announce completion, failure and meaningful milestones through one polite status. Never announce each byte. Forced colors uses system ink, border and focus colors. Preserve content and focus ordering when columns stack at 125%, 150% and narrow widths.

Gate the packaged views in light/dark, EN/IT/RU/RO/JA, at both zooms, keyboard-only and reduced motion. Require zero axe WCAG A/AA violations, zero horizontal overflow at 320 CSS px, visible focus, operable footer and no clipped text. Verify touch and one Windows Narrator pass from the capability name to its steps and action. Decorative preview graphics are hidden from assistive technology when their text is already in the transcript. No clipped captions in Japanese or Russian.

**String contract.** Use the split dictionaries `packages/core/src/i18n/{en,it,ru,ro,ja}.ts` and typed keys. Reuse existing language names, `app.tagline`, names of model tiers, permission/recovery actions, V2 step headings, theme switches, About/Report, and existing short buttons wherever identical. Message formatting of numbers, units and remaining time uses Intl for the resolved locale. Preserve interpolation tokens in every translation. The following lists all proposed keys, including the three timed captions for each scene. The prototype's destination-dialog text is reference-only.

| Full key | English | Italiano |
|---|---|---|
| `home.points.name` | Talking points | Punti chiave |
| `home.points.promise` | Track your talking points | Tieni il filo dei tuoi punti |
| `home.points.action` | Open the prompter | Apri il gobbo |
| `home.points.step1` | Add the points you want to cover. | Aggiungi i punti da trattare. |
| `home.points.step2` | Start a take and speak naturally. | Avvia una prova e parla con naturalezza. |
| `home.points.step3` | Watch each point tick as you cover it. | Guarda i punti spuntarsi mentre li tratti. |
| `home.slides.name` | Slides | Diapositive |
| `home.slides.promise` | Stay in sync with slides | Al passo con le tue slide |
| `home.slides.action` | Set up slides | Configura le diapositive |
| `home.slides.step1` | Choose PowerPoint or a browser deck. | Scegli PowerPoint o una presentazione nel browser. |
| `home.slides.step2` | Connect the task pane or side panel. | Collega il riquadro attività o il pannello laterale. |
| `home.slides.step3` | Advance a slide to follow its points. | Avanza di una diapositiva per seguirne i punti. |
| `home.phone.name` | Phone | Telefono |
| `home.phone.promise` | Follow along on your phone | Segui i punti dal telefono |
| `home.phone.action` | Pair a phone | Abbina un telefono |
| `home.phone.step1` | Show the pairing code on this computer. | Mostra il codice di abbinamento sul computer. |
| `home.phone.step2` | Scan the QR code with your phone. | Scansiona il codice QR con il telefono. |
| `home.phone.step3` | Approve the phone and choose its controls. | Approva il telefono e scegli i suoi controlli. |
| `home.buddy.name` | OK Filow | OK Filow |
| `home.buddy.promise` | Ask about your selection or screen | Fai una domanda sulla selezione o sullo schermo |
| `home.buddy.action` | Open OK Filow | Apri OK Filow |
| `home.buddy.step1` | Select text or enable a screen-capable setup. | Seleziona del testo o abilita una configurazione con visione. |
| `home.buddy.step2` | Open OK Filow and ask a question. | Apri OK Filow e fai una domanda. |
| `home.buddy.step3` | Read the answer beside your work. | Leggi la risposta accanto al tuo lavoro. |
| `home.board.name` | Whiteboard | Lavagna |
| `home.board.promise` | Build a visual explanation step by step | Segui una spiegazione visiva passo passo |
| `home.board.action` | Open the board | Apri la lavagna |
| `home.board.step1` | Open a whiteboard. | Apri una lavagna. |
| `home.board.step2` | Ask for a diagram of your topic. | Chiedi un diagramma sul tuo argomento. |
| `home.board.step3` | Step through the explanation. | Segui i passaggi della spiegazione. |
| `home.dictation.name` | Dictation | Dettatura |
| `home.dictation.promise` | Dictate into any app | Detta in qualsiasi app |
| `home.dictation.action` | Set up dictation | Configura la dettatura |
| `home.dictation.step1` | Enable dictation and check your shortcut. | Attiva la dettatura e controlla la scorciatoia. |
| `home.dictation.step2` | Place the cursor in a text field. | Posiziona il cursore in un campo di testo. |
| `home.dictation.step3` | Hold the shortcut, speak, then release. | Tieni premuta la scorciatoia, parla e rilasciala. |
| `home.daily.name` | Day-by-day | Giorno per giorno |
| `home.daily.promise` | Keep a daily list of tasks | Tieni un elenco delle attività quotidiane |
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
| `home.credential` | Add your OpenRouter key | Aggiungi la tua chiave OpenRouter |
| `home.cloudHint` | Use this key for cloud requests. | Usa questa chiave per le richieste cloud. |
| `home.powerpoint` | Connect PowerPoint | Collega PowerPoint |
| `home.pptHint` | Install the Filow task pane for this computer. | Installa il riquadro attività di Filow su questo computer. |
| `home.screenTier` | For pictures, choose a setup with screen support. | Per le immagini, scegli una configurazione che supporti lo schermo. |
| `home.sample1` | The problem | Il problema |
| `home.sample2` | The proposal | La proposta |
| `home.sample3` | The next step | Il prossimo passo |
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
| `home.restart` | Restarting this download | Riavvio di questo download |
| `home.paused` | Download paused | Download in pausa |
| `home.deferred` | Set up later in Settings | Configura più tardi nelle impostazioni |
| `home.checkSetup` | Try the setup check again | Riprova la verifica della configurazione |
| `home.unavailable` | Currently unavailable | Al momento non disponibile |
| `home.micPermission` | Allow microphone access | Consenti l’accesso al microfono |
| `home.office` | Connect your presentation | Collega la presentazione |
| `home.boardProvider` | Choose a provider for lessons | Scegli un fornitore per le lezioni |
| `home.store` | Reopen the task list | Riapri la lista delle attività |

RU, RO and JA ship in the same slice as their corresponding EN/IT changes. Reject missing, empty or English fallback captions on these screens. Review terminology in context and preserve platform-specific key names.

Prototype verification on the design candidate: Playwright exercised all nine actions in EN and IT, the talking-points clip, pointer hover and keyboard selection. A 320 CSS px touch run tapped all nine rows, including the label inside the button, and reached the associated instructions with no horizontal overflow. Preserve the trigger and its descendants during focus-driven updates so a tap can finish on the original target. The four requested screenshot states had zero axe A/AA violations. CSS zoom checks at 125% and 150% found no horizontal overflow. Native scaling and a screen-reader pass remain packaged checks.

## 9. Minimal back-end contracts

**Readiness.** Provide a read-only local desktop IPC endpoint `home:state()` returning `{revision, capabilities: { [id]: {state, reason?, jobId?, mode?} }, job?}`. State is one of checking, ready, setup, downloading, unavailable or failed. Reason and mode are allowlisted codes translated in the renderer. Return the cached snapshot immediately. A refresh runs asynchronously, with a timeout and no microphone, hardware scan, model warm-up, pairing session, network elevation or inference triggered by a hover. Subscribe via `home:changed(snapshot)` before the initial fetch, keep the highest revision, unsubscribe on unmount. Refresh after relevant settings/permission/session changes and when Home regains focus. Plain web builds derive their limited states from existing web status and supported actions. Never expose desktop details to the public relay.

Build the snapshot in the main process using `stt:status`, `models:status`, `localai:status`, selected plan/provider availability, OK Filow status, dictation hook state, known mic permission/device evidence, Office registration, slideshow state, latest relay/paired-device state and daily store availability. Inputs that live in a renderer (browser STT, current device permission, browser deck connection) contribute scoped **observations**, expire when their owning session closes, and cannot authorize an action. Use capability-specific predicates from §2. A mic permission grant alone does not prove a connected input. Probe again in the capability on user action. Send no device identifiers, keys, captured content, pairing codes or URLs in these snapshots.

**Plan and progress.** Extend existing `welcome:setupOffer` / `welcome:chooseSetup` (`apps/desktop/main.js:434`) with a versioned plan id. Resolve a deduplicated missing asset list once from the selected profile, optional choices, cache, confirmed lengths and resumable bytes. Show a revised offer before acceptance if the user changes choices or the manifest changes. Existing installs and resumed bytes do not count toward the displayed remaining download size. Use one denominator throughout the accepted job. The shell persists the accepted plan and owns one queue independent of web-page lifetime. A duplicate acceptance returns the existing job. Validate trusted sender/main frame, known catalog ids, current plan and explicit consent. A stale plan refreshes the offer. Reuse the engine-authorized Ollama pull path, sherpa download, runtime installer, cleanup and punctuation owners. Move renderer-only browser jobs into a persistent origin-bound worker where selected. Keep integrity checks and each backend's cancellation semantics.

Job snapshot: `{id,revision,phase,totalBytes,receivedBytes,etaSeconds,errorCode?}`. Phases queued, downloading, verifying, paused, failed, complete. Total and ETA nullable. Before lengths resolve show checking size, not a fabricated percent. For consent show known bytes, or “size unavailable” with explicit defer/retry. Track deltas by asset and layer digest across parallel streams, deduplicate shared layers and reconcile Range responses on resume. Bytes in this contract count the accepted missing transfer. Publish at most 4 Hz. Percent is floor(100 × received / total), capped at 99 until all artifacts verify. A zero-byte plan is ready. Compute ETA from a rolling 10 s aggregate byte rate after at least two positive samples. A stalled or unknown rate displays estimating or waiting for connection. During verification display that phase. Only verified completion reaches 100. Resumed/restarted transfers use authoritative persisted offsets: explicitly report restart if previous bytes were discarded. For a failed item keep completed assets, expose retry on the same job, and persist terminal state before notification.

Feed native partial-byte events from `apps/desktop/stt-download.js:27` and equivalent download owners before rounding, and aggregate NDJSON layers from `apps/web/app/api/local/pull/route.ts:12`. Welcome, Home and Advanced subscribe to the same revision stream. Existing `models:cancel` remains the backend stop primitive. Proposed setup retry/stop IPC accepts only the owned job id and action enum. Separately expose a guarded, platform-checked PowerPoint install request backed by the existing installer. For OpenRouter add a narrowly scoped set-key handler that saves via `apps/desktop/secrets.js:69`, refreshes the provider runtime and returns only success/configured status. Probe the existing protected-secret path before adding another writer. No secret values in the readiness store or logs.

## 10. Delivery slices and acceptance

Ship each slice as one reversible change. No experiment flag. For each candidate run CI-prepared typecheck, lint and Vitest, including legacy route and preference tests. Use isolated packaged fixtures via `tools/autoloop/e2e/test-launch.cjs`. Keep labeled screenshots with build SHA, viewport, locale, theme and zoom.

| Slice | Change and test | Pass bar |
|---|---|---|
| 1. Home at launch and navigation | Add `/home`, wire nine actions and Home returns, including the narrow Slides/Phone entry intents, stable Dictation anchor and guarded Office action. Keep accepted downloads alive: extract the current Settings auto-start effect to a single app-shell setup runner using the existing saved choices. Acknowledge once after scheduling. Renderer-dependent transfers live above route changes. Show pending practice under Help. Unit-test launch precedence and legacy paths. New packaged `home.mjs` checks fresh, returning, deferred and migrated profiles, tray and active-take cancel. Capture Home in both themes/sizes. | 4/4 default launches land on Home, 9/9 desktop destinations respond, 0 duplicate transfers across navigation/relaunch, existing mirror/compact/Office links pass, 0 lost active takes. |
| 2. Readiness and contextual setup | Add state snapshot, OS-specific probes, three contextual permission/provider flows, translated reasons and text-only mode. Verify all status branches with fixtures and actual low-memory tier. Test card-to-settings recovery and a canceled install. Use packaged onboarding and native dialog observer. | 0 of the three unsolicited dialogs in 5 clean starts. All three actions appear only after their explicit triggers. Every capability has ready/setup or platform coverage. No capture or egress from preview. |
| 3. One download plan | Replace the transitional setup runner with the persisted queue and aggregate progress. Test partial files, shared layers, pause/restart, unknown totals, failure, retry and two subscribers. Packaged setup fixture streams fixed bytes at a controlled rate. Capture Welcome/Home/Settings. | 1 acceptance queues every selected asset, all three views agree to the byte and displayed percent at the same revision, 0 duplicate downloads, 100% only after verification, ETA within 20% on a constant-rate fixture after 10 s. |
| 4. Guided onboarding and explainers | Reuse the Home card and scenes in the four-step guide, ship locale-complete captions and generator. Keep the mic/error/skip flows. Run onboarding.mjs with keyboard, fake mic and missing device. Inspect reduced-motion and touch. | 9 capability/utility and 4 onboarding guides, each ≤250,000 bytes. 5/5 locales have every cue, 0 autoplay audio, Enter reaches Home with no mandatory clip and no more than four default Continue actions. |
| 5. Performance and accessibility gate | Measure the same package and baseline using §7, trim shared imports/prefetch and validate focus, zoom and slow devices. Run packaged a11y.mjs plus home.mjs and Narrator. Capture both screenshot sizes in both themes. | All §7 budgets on the two-core profile, 0 axe violations and 0 clipped actions at both zooms, successful first point tick and phone pairing after Home. |

## 11. Risks and boundaries

Moving launch changes when the engine starts. A phone must still pair when the Phone action opens the existing prompter session, and returning during a live take must respect its recording owner. Readiness can go stale between display and activation. Recheck at the action and preserve the user's input on failure. A shortcut may also belong to another app. Allow testing and changing the binding without claiming exclusive ownership. Keep the existing platform-specific privilege, capture, spend and private-profile restrictions.

Desktop Office integration, OS mic/firewall prompts, first matched speech, native return focus and the two-core performance budget require packaged candidate evidence. The prototype exercises layout and interactions with synthetic state. Product changes, installer changes, new models/providers, automatic shortcut reassignment, changing external deck/phone UIs and release are outside X-20a. A separate reviewer assesses this spec before implementation.
