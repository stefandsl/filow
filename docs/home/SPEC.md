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
| Slides | New entry intent `/?entry=slides` mounts the existing prompter and opens a connector chooser. Desktop follow reads `slideshowState()` and subscribes via `onSlideshow`. For a task pane, the explicit Install action calls existing `installPowerPointAddin(win)` through the proposed IPC in §9. Browser deck choice explains the installed extension's side panel. | A live slideshow or connected deck is ready. Otherwise name the missing connection. PowerPoint and the add-in are required only for the Office task pane. Clip shows deck choice, connection and slide 2 with its points. |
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

Final contract (slice 3): after Welcome has persisted completion and queued any accepted work, show Home. Offer pending practice under Help and consume legacy setup choices only once after durable acceptance. Interrupted onboarding follows the existing retry rules. Slice 2 adds the exact literal `/home` to the tour return checks in both `apps/web/app/tour/page.tsx:23` and `apps/desktop/main.js:2808`. Keep the existing root and validated setup paths. Help can then use `/tour?next=%2Fhome`. Preserve existing deep links, QR parameters, compact mirror, account, task pane and extension URLs.

Slice 1 puts the Home link in the idle Teleprompter header. Hide it during a take or pending edits until slice 2 supplies the guarded return in every main workspace. From a recording or unsaved editor, offer the existing save/stop path and a cancel action before unmounting. Cancel retains the live take, script and phone session. Child utilities close back to their launching window. Add “Home” to the desktop and tray menus so a child opened by shortcut can raise the hub. Never draw Home over the audience mirror or an overlay. Returning from a capability restores focus to its row. The desktop currently registers neither a custom protocol nor a file association (`apps/desktop/single-instance.js:7`). A second instance restores the existing window and active work. Cold launch goes Home. Explicit tray OK Filow, screen capture, dictation, talk and emergency-stop shortcuts retain their current targets. Keep Quit last in the tray.

## 4. Guided onboarding V3

V2 measured a working mic cue in 1.8 s, Enter through the default steps, visible primary actions at 125% and 150%, and zero axe violations in its sampled states. Its recorded welcome-close to main interval was 10.3 to 15.9 s. Those historical runs used a different build. The 0.9.45 clean Windows observation used 8 GB and two cores and saw three unsolicited dialogs, a 6.9 GB offer alongside separately presented model sizes of roughly 0.5, 1.5 and 4.3 GB, and a download without percentage. Use a fresh profile with a missing firewall rule for the acceptance run. [V2 measurements and open items](../welcome/ONBOARDING-V2.md)

| Step | One decision and immediate outcome | Small explainer and how-to |
|---|---|---|
| Language | Accept system language or choose EN/IT/RU/RO/JA. Apply live. Keep appearance and startup collapsed. Enter continues. | Show the language list, current selection and Continue. |
| Explore Filow | Default Continue. All seven rows expose the same short how-to and playable scene as Home. Watching or choosing a tool is optional. | Keep the narrated intro primary. Expand the disclosure below it, select one row and play its guide. Offer practice from Home after onboarding. |
| Check microphone | Keep V2's meter, selected device name, heard cue, retry, OS privacy-settings action and skip. Stop every track when leaving. | Select the input, say a few words, watch the meter respond. No clip uses the real mic. |
| This computer | Show the resolved tier and what it can do. A two-core/8 GB text-only recommendation says so next to a screen-capable alternative with its cost. One decision accepts the complete missing set or defers it. Keep the installer-selected skip path. | Inspect the size, accept once, follow overall progress on Home. Back and retry reuse the same plan. |

Translate every visible step. Enter activates Continue with focus outside interactive controls. It must still operate the currently focused radio/button normally. Escape on the final offer selects Not now. OS mic consent is contextual to the live test. No first-start firewall probe or elevation: PairPanel's existing LAN action invokes `net:allowFirewall` after the person asks to allow the connection. Preserve private mode and OS restrictions. On Slides, offer Office setup only after selecting PowerPoint, keep the established registration of an already installed add-in. Cloud selection opens a localized credential form for the selected provider, saving through the protected secret store. Missing keys at startup produce no dialog. Keep cancellation and offline/local alternatives on that same screen.

Welcome, Home and Settings render one persisted plan, with the same rounded decimal GB and byte denominator (§9). Accept once to queue every missing selected asset, including the runtime where needed. Show aggregate percent, remaining time once measurable, retry on failure, Stop and resume. Continue to Home immediately. No installation depends on keeping Settings visible.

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

**Design decision, 29 November 2026.** Both layouts use Glass Gold with Flat components. The prototype opens in List. The product launch default remains open. Recommend List for first launch because it puts the first guide and its action beside the seven familiar Welcome entries, even on a fresh profile. Dashboard gives returning users direct access to recent work, tasks and device status.

Layout, Scheme and Components stay together in the header in both views. Theme and language buttons name their destination. Earlier schemes live under Other schemes. Dashboard aligns each name, promise, state and Open action across the seven rows. Hairlines separate the rows. At 1280 × 720 the three smaller cards show their actions together.

| Home card | State and ownership in the app | Action and empty state |
|---|---|---|
| What do you want to do? | Reuse the seven capability predicates and localized reasons in §2. Join a downloading capability to its job ID in the §9 snapshot. Each row shows its promise, status and action. | Open uses the existing capability destination. Hover for 200 ms or focus for the three steps and explainer. Tap the row name to focus the guide. Close guide or Escape restores This computer. |
| This computer | Use the resolved setup tier from the accepted plan. Read microphone capture state and the current level only from an already active capture owner. Read percent and ETA from the same job revision as the affected row. Read phone connection from the current relay session. | Show the tier name, mic state with a level arc, model progress with a percentage ring, and paired/unpaired state. Hide the arc when idle and the ring when there is no job. Show estimating until rate and total are known. A missing relay snapshot displays an unknown state. |
| Continue | Add a small per-profile recent-script record on explicit script use, containing a display title and stable reference to the current script. The prompter owns the script today (`apps/web/app/api/script/route.ts`). Check that it still exists before offering resume. | Open the prompter with that script loaded and recording idle. For a fresh profile show “No recent script” and the Talking points action. |
| Today | Return a read-only count from the desktop daily store, scoped to the local calendar date, where `due` matches today and `done` is false. Refresh on task change, focus and local midnight. The task page already reads these fields through `DailyView`. | View tasks opens the existing Day-by-day page. Zero shows “All done for today”. An unavailable store shows an unavailable state. Opening Home must not create a daily capture session. |
| Tip | Use the localized Talking points guide, its three steps and its existing player state. No model call or activity history is needed. | Play guide opens the same preview and starts its clip. Keep subtitles and keyboard controls available. |

The greeting uses the device's local hour, with morning before noon, afternoon before 18:00 and evening thereafter. The prototype labels the illustrative script, count, device readings and row states as sample data. Destination dialogs illustrate where actions lead. Prompter, Whiteboard, Day-by-day and Settings in the top bar use the destinations in §2. Help remains available below the Dashboard cards.

| Decision factor | List | Dashboard |
|---|---|---|
| First-run clarity | The first capability already has an illustrated guide in view. | All seven promises and readiness states are visible together. The first guide requires hover, focus or tap. |
| Clicks from Home to start a ready take | Two with Talking points selected. Open the prompter, then choose Start. Selecting another row first adds one. | Two via the row's Open or the Prompter tab, then Start. Resume also opens the prompter idle. |
| Density | Two main panels and a component demonstration strip. One capability's status and steps at a time. | Five cards, seven row states and five navigation destinations. Below 900 CSS pixels the cards stack and reaching Today or Tip requires more scrolling. |

Frost uses a cool grey-blue backdrop (#EDF1F6 to #D3DFE8), near-white cards and #375FBF for the active navigation pill. Frost dark runs from #202C40 to #12151C with #222B39 surfaces and #A8C2FF active ink or fill. Onyx inherits its graphite surfaces and selected accent. Archived Dashboard card surfaces use 84% opacity and an 8 px blur. The guide uses 94%. Reduced transparency flattens these surfaces. The mic arc and job ring carry textual readings. Sample status, device and task labels are localized in the prototype.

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

### Archived palette candidates

The switcher preserves the earlier studies. Their original tokens and measurements follow.

| Scheme | Gradient start / end | Solid surface | Selected row | Ink / muted | Primary / on primary | Accent | Setup | Control edge |
|---|---|---|---|---|---|---|---|---|
| Glass light | #E4EFF3 / #C1D6E5 | #F7FBFC | #D1E4F5 | #142433 / #445963 | #125CA4 / #FFFFFF | #205D93 | #723C37 | #627783 |
| Glass dark | #304356 / #162639 | #1E3041 | #304C67 | #F2F7FA / #C2CED9 | #99CAFF / #102537 | #A0CEFF | #FFBDAC | #8BA0B0 |
| Royal light | #F4EFE3 / #C7CEDC | #FFFAF0 | #E2E7F5 | #182344 / #47536B | #233F89 / #FFFFFF | #78591D | #7C3E39 | #727882 |
| Royal dark | #263458 / #10172E | #1C2743 | #323E62 | #F8F5EB / #CBCDDC | #B1C7FF / #132246 | #E8C882 | #FFC1AD | #949BAD |

Glass and Royal use a 125-degree sRGB gradient. Mix the solid surface with transparency at 60% opacity for navigation, 86% for the article and 68% for the header. Blur the backdrop by 8 px. The preview card is opaque (46% gradient start mixed with surface). Under `@supports not (backdrop-filter: blur(1px))`, reduced transparency or forced colors, all three frosted elements use the solid surface. Both media preferences disable filtering. Forced colors also delegates colors to the system and outlines the selected row.

Use the local body stack `system-ui, "Segoe UI Variable", "SF Pro Text", sans-serif` and `ui-serif, Georgia, Cambria, serif` for the tagline and card title. The 152 × 56 px inline wordmark comes from `brand/svg/filow-wordmark-currentcolor.svg`. The Glass light comparison screenshot substitutes plain 700-weight system text in the same 56 px line box. Space the layout in 8 px increments, with 48 px rows, 16 px panel corners, 12 px preview corners and 8 px selection corners. Use one soft shadow for each elevation (panels 0/8/24 at 14% and preview 0/4/12 at 12%). Update ink and fill together after the 200 ms hover intent. Ease the selection shadow over 180 ms. With reduced motion both settle immediately.

#### Earlier comparison palettes

| Scheme and theme | Ground | Surface | Selected row | Ink | Muted ink | Primary | Metallic accent | Alert | Border |
|---|---|---|---|---|---|---|---|---|---|
| Club light | `#F6F3EA` | `#FDFBF5` | `#EAE7DF` | `#17283B` | `#505760` | `#203750` | `#786030` | `#78363E` | `#837E71` |
| Club dark | `#111E2D` | `#19293A` | `#233548` | `#EFEDE5` | `#B6BFC8` | `#B8CADC` | `#CEAD72` | `#E6A3AB` | `#84909B` |
| Estate light | `#F6F0E4` | `#FCF8EF` | `#ECE6D9` | `#25372D` | `#515B50` | `#254936` | `#805E39` | `#763448` | `#827B69` |
| Estate dark | `#14261E` | `#1B3026` | `#283D31` | `#F2EDE1` | `#BCC5B7` | `#B6CDBB` | `#D3B28B` | `#E3A5B2` | `#859485` |
| Library light | `#F2EBDD` | `#FAF6EC` | `#E9E1D4` | `#322923` | `#60534A` | `#693845` | `#765D2E` | `#783C42` | `#807769` |
| Library dark | `#241E1B` | `#302824` | `#40332D` | `#F3E9DB` | `#C8BBB0` | `#DDB4BD` | `#CCB079` | `#E8AAAC` | `#97897E` |

For these three comparison palettes the body stack is `system-ui, "Segoe UI", sans-serif`. Headings use `"Palatino Linotype", Palatino, "Book Antiqua", "Times New Roman", serif`. Both resolve locally. Keep the base body size, 3xl headings, 10 px card and 8 px control radii, 4/8/12/16/24/32 px spacing and rows at least 42 px tall. Selection updates immediately after the 200 ms pointer intent delay, on keyboard focus or on tap.

### Contrast measurements

For Glass and Royal, resolve the browser's CSS tokens to sRGB and composite each panel opacity over both endpoints of the gradient. All three channels vary monotonically between the endpoints in each theme, and the blur averages only the page gradient. Include the solid fallback and preview fill. Values below are conservative minima across the sampled surfaces, with both row ink colors checked against the opaque selection and panel during the transition. Ink includes the inverted guide caption. Accent covers the offset focus ring and selected-row stripe. The last two columns require 3:1 and all text columns require 4.5:1.

| Scheme | Ink | Muted | Setup | Selected ink | Button/check text | Accent | Control edge |
|---|---:|---:|---:|---:|---:|---:|---:|
| Glass light | 10.54 | 6.13 | 7.24 | 5.21 | 6.79 | 4.60 | 3.90 |
| Glass dark | 8.26 | 7.54 | 7.54 | 5.20 | 9.13 | 5.42 | 4.45 |
| Royal light | 9.75 | 6.32 | 6.59 | 7.92 | 9.80 | 4.10 | 3.63 |
| Royal dark | 9.62 | 8.73 | 8.85 | 6.24 | 9.28 | 6.50 | 4.96 |

For Club, Estate and Library, ratios use WCAG sRGB relative luminance from the resolved CSS tokens in Chromium, rounded to two decimals. Each column reports the lowest ratio over its listed uses. Small text requires 4.5:1, including step markers and the check glyph. Control edges and focus indicators require 3:1.

| Scheme and theme | Ink | Muted | Alert | Primary | Accent | Control edge |
|---|---:|---:|---:|---:|---:|---:|
| Club light | 12.11 | 7.06 | 8.47 | 11.77 | 4.84 | 3.65 |
| Club dark | 10.70 | 7.94 | 7.18 | 8.82 | 5.88 | 4.54 |
| Estate light | 10.15 | 6.69 | 8.41 | 9.50 | 4.72 | 3.71 |
| Estate dark | 9.98 | 7.89 | 6.87 | 8.31 | 5.83 | 4.39 |
| Library light | 10.96 | 6.87 | 7.71 | 8.64 | 4.79 | 3.72 |
| Library dark | 10.11 | 7.69 | 7.41 | 7.79 | 5.81 | 4.26 |

Ink includes headings, controls and row names on surface or selection, and the reversed caption (ground on ink). Muted copy and ready status use surface. Setup status uses alert on surface. Buttons and completed checks use surface on primary. Accent covers step numbers, icons, the selected-row edge, the sheet rule and the offset focus ring against ground, surface and selection. Neutral control edges use border against ground and surface. The primary fill itself has the primary/surface boundary ratio.

### Tactile component tokens

Component style and palette are independent. Glass light uses the cool grey surface `#EFF2F5` over `#E9EEF3` to `#D2DBE4`. Onyx uses ground `#17181B`, raised surface `#202226`, ink `#EEEDEB` and muted ink `#BEC0C4`. Onyx fixes the theme to dark and restores the previous theme on exit. Glass offers Blue and Ember (Ember is `#AC381C` in light and `#FFA184` in dark). Onyx offers Ember `#FF976E` and Violet `#C0A4FF`. The prototype remembers each accent during the visit.

| Token | Construction |
|---|---|
| Edge | Solid 1 px line, 75% scheme border mixed with 25% text in sRGB. Use the scheme accent on a selected edge. |
| Raised | Light at (-2, -2), blur 5 px. Shade at (+2, +3), blur 6 px. Inset 1 px light top edge. Light mode mixes 16% surface with white for the highlight and uses the border at 44% opacity for shade. |
| Pressed | Inset (+1, +2), blur 4 px in shade, and inset (-1, -1), blur 2 px in light. Translate a pressed button by 1 px. |
| Dark relief | Use the same offsets. Mix 93% surface with white for the highlight and black at 38% opacity for shade. |
| Shape and type | Panel radius 28 px, preview 15 px, pills 24 to 40 px, round player and slider thumbs. Instrument labels are 10 to 12 px uppercase with letter spacing of 0.11 to 0.15 em. Numeric readings use tabular figures. |
| State | Reserve accent for selection, focus, on-state and measured progress. Keep idle glyphs, headings, dividers and shadows neutral. |

| Component | Interaction and states |
|---|---|
| Capability and utility rows | The previewed row raises, with a leading mark and accented icon. Hover waits 200 ms. Focus previews immediately. Click or tap pins and focuses the instructions. Escape restores the pinned preview. |
| Primary, secondary and icon buttons | Solid ink identifies the primary action. Secondary and circular player controls use the surface fill. Hover strengthens the edge, press insets the face, and keyboard focus draws a 3 px offset ring. Disabled buttons use muted ink and a dashed edge. |
| Palette, theme and language | Three adjoining segments. Each has its own hit area. Native selects expose component style and the available accent choices. The disabled theme segment identifies dark-only Onyx. |
| Status chip | Ready and Needs setup pair text with distinct marks. The chip is a readout. |
| Guide | The circular button and detail action operate one player. The thin arc follows its three beats. Scrubbing pauses and selects a beat. Completion holds the final frame until replay. |
| Microphone and download | The microphone arc has 17 ticks and a numeric dB readout. Gain drives the simulated level. The download fixture displays 68% and 24 seconds remaining. Bind the product readout to the job contract in §9. |
| Switch and slider | The caption switch exposes its checked state and moves the thumb. Gain and scrub use native range keyboard input and a 40 px tall hit area around the thin track. The gain percentage and meter update together. |

Reduced motion removes transitions. Forced colors removes elevation and restores system control boundaries. On the 1280 × 720 Chromium prototype, all visible buttons, selects and ranges met 40 × 40 CSS px. Across 28 style, scheme and accent combinations the lowest sampled control edge was **3.27:1** (Flat, Club light) and **4.27:1** within Tactile (Glass dark). These lower bounds use resolved edge and accent colors against surface, current-row fill and the composited panel endpoints. The lowest body, muted or status text ratio on the sampled panel grounds was **5.64:1**. Axe returned zero A/AA violations across those combinations.

### Applying the chosen palette

A separate app-wide slice can transfer the approved light/dark pair into `apps/web/app/theme-tokens.css`. Map ground, surface, selection, ink, muted ink, alert and border to `--bg`, `--surface`, `--row-current`, `--text`, `--muted`, `--warn` and `--border`. Alias `--panel` and `--sidebar` to surface, and `--surface-2`, `--panel-2` and `--control-hover` to selection. Map primary to `--action-background` and the corresponding on-primary ink to `--action-foreground`. Use the scheme accent for selected edges and `--accent-ring`. Preserve the distinct brand gold in Glass. Audit existing accent-filled controls and their `--on-accent` before switching them. Add `--display` for headings and keep `--font` for body text. Exercise semantic success/error states, focus rings and existing accent/gradient consumers on each app surface before rollout. The candidate selector belongs to the comparison prototype.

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

In the English 1280 × 720 Dashboard, the bottom actions ended at 644 CSS px in the resting view. Every capability preview kept the actions within 711 px in English and 692 px in Italian. Playwright found matching x coordinates for the four columns across all seven rows. The two themes passed the sampled axe WCAG A/AA checks in both layouts. Packaged two-core timing and physical display latency remain open.

### Archived prototype hover timing

On Windows, headless Chromium 156.0.8078.4 at 1280 × 720, use Playwright to move the mouse across all seven rows in order three times. Hold each hover for 430 ms to include the 200 ms intent and 180 ms transition. Verify the detail title after each move. Collect consecutive `requestAnimationFrame` timestamp differences throughout each sweep with all three backdrop filters active. Report nearest-rank p95 and frames divided by elapsed seconds.

| Scheme | Frame intervals | Median ms | p95 ms | Longest ms | Mean fps |
|---|---:|---:|---:|---:|---:|
| Glass light | 574 | 16.7 | 16.8 | 34.6 | 59.84 |
| Glass dark | 573 | 16.7 | 16.8 | 17.0 | 59.94 |
| Royal light | 577 | 16.7 | 16.8 | 16.9 | 59.94 |
| Royal dark | 573 | 16.7 | 16.8 | 17.0 | 59.94 |

The first Glass light sweep averaged 59.94 fps at 12 px blur. The archived Glass and Royal candidates use 8 px. The host still measured slightly below 60 fps, including one 34.6 ms Glass light interval. Physical display presentation and two-core packaged performance remain open.

### Tactile hover and press timing

Headless Chromium 156.0.8078.4, Windows, 1280 × 720. Sample consecutive `requestAnimationFrame` timestamps while Playwright moves through the seven capability rows twice (270 ms dwell), then during 14 caption switch presses (90 ms down and 90 ms released). The intervals include input, rendering and host scheduling.

| Palette | Interaction | Frames | Median ms | p95 ms | Max ms |
|---|---|---:|---:|---:|---:|
| Glass light | hover | 233 | 16.7 | 16.8 | 166.7 |
| Glass light | press | 181 | 16.7 | 16.9 | 17.1 |
| Glass dark | hover | 244 | 16.7 | 16.9 | 17.1 |
| Glass dark | press | 181 | 16.7 | 16.9 | 17.7 |
| Royal light | hover | 243 | 16.7 | 16.9 | 17.1 |
| Royal light | press | 178 | 16.7 | 16.9 | 17.0 |
| Onyx dark | hover | 246 | 16.7 | 16.9 | 18.4 |
| Onyx dark | press | 181 | 16.7 | 16.8 | 17.0 |

The slowest sampled interval was 166.7 ms in the Glass light hover run. These figures describe browser frame cadence on this host. Native input-to-display latency and the packaged two-core budget still require measurement.

### Dashboard measurements

At 1280 × 720 in headless Chromium, Playwright moved the mouse through all seven rows twice, dwelling 265 ms per row to trigger the 200 ms preview. All five cards used their translucent surfaces, including the guide replacing This computer. A continuous requestAnimationFrame sampler recorded these presentation intervals in milliseconds.

| Tactile scheme | Intervals | Median | 95th percentile | Longest |
|---|---:|---:|---:|---:|
| Frost light | 238 | 16.7 | 16.8 | 34.2 |
| Frost dark | 238 | 16.7 | 16.8 | 16.9 |
| Onyx | 239 | 16.7 | 16.8 | 17.2 |
| Glass light | 238 | 16.7 | 16.8 | 34.0 |

A computed-color sweep composited Dashboard surfaces over both gradient endpoints, with the device card and the guide visible in turn. Across 64 combinations of scheme, theme, accent, component style and guide visibility, the lowest text ratio was 4.89:1 (Royal light subtitle) and the lowest control boundary was 3.81:1 (Royal light Help against the gradient). Every visible button and selector measured at least 40 × 40 CSS pixels. The Frost, Glass and Onyx guide views passed automated axe A/AA checks in both component styles. At 320 CSS pixels all seven guide triggers responded to touch in EN and IT. Browser checks also exercised Escape, keyboard focus, zoom at 125% and 150%, forced colors, reduced motion and solid cards with reduced transparency. Packaged compositor timing, screen readers and live device readings still require product integration.

### Desktop measurement

The tracked [desktop probe](../../tools/perf/home.cjs) runs the built production web app inside Filow's source Electron main process. The timer starts on the actual main window's native `show` event. It sends pointer input to Settings and stops when the visible Settings main landmark exists at `/settings`. Baseline clicks the prompter gear. Home selects the Settings row (`data-home-entry="settings"`) and activates its Settings link. Both arms use the same destination, clock, polling interval and fresh returning-user profile. A missing action, destination or sample fails the run.

From the repository root, prepare each disposable benchmark checkout with `npm ci`, `npm run build` and `npm run vendor -w apps/desktop`. Use the probe from the design revision for both arms. In PowerShell, set `$baseBuild` to the built baseline checkout and `$homeBuild` to the future built Home checkout. Use separate drives from the system profile for the checkout and temp/cache paths. Run sequentially with ports 4970 through 4972 free. Each command prints JSON and leaves a receipt under `tmp/home-perf`.

```powershell
1..20 | ForEach-Object { node tools/perf/home.cjs --baseline $baseBuild; if ($LASTEXITCODE) { throw "Baseline launch failed" } }
node tools/perf/home.cjs --baseline $baseBuild --sample
1..20 | ForEach-Object { node tools/perf/home.cjs --home $homeBuild; if ($LASTEXITCODE) { throw "Home launch failed" } }
node tools/perf/home.cjs --home $homeBuild --sample
```

Host baseline: 0.9.45 at `523badcc`, production build `O4CCzKNc2yrTVwxcnaX52`, Electron 45.3.2, 1280×820 window, fresh private profiles, offline, 32 logical processors. Use nearest-rank p95 (19th sorted launch of 20). Repeat **both arms** on the same Windows two-core, 8 GB VM with the same display at 60 Hz, GPU configuration and idle state before accepting slice 5. The host readings below establish the measurement procedure. VM and packaged Home results are pending.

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

Use a main landmark, navigation labelled Home, a single h1 and an h2 for the selected tool. Native buttons expose selected state and point to the detail region with aria-controls. Associate the selected trigger with its step text. The article's labelled heading receives focus when opened from a row. Tab and Shift+Tab traverse visible controls in reading order. Enter/Space select a row or activate a button. Enter follows a link. Escape closes an open dialog and returns focus to its opener. Otherwise it restores the pinned preview and preserves focus. No arrow-key navigation required for an ordinary list of buttons. On touch a tap opens instructions before the separate action. Inline progress has a readable name/value. Announce completion, failure and meaningful milestones through one polite status. Never announce each byte. Forced colors uses system ink, border and focus colors. Preserve content and focus ordering when columns stack at 125%, 150% and narrow widths.

Gate the packaged views in light/dark, EN/IT/RU/RO/JA, at both zooms, keyboard-only and reduced motion. Require zero axe WCAG A/AA violations, zero horizontal overflow at 320 CSS px, visible focus, operable footer and no clipped text. Verify touch and one Windows Narrator pass from the capability name to its steps and action. Decorative preview graphics are hidden from assistive technology when their text is already in the transcript. No clipped captions in Japanese or Russian.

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
| `home.extracting` | Extracting speech model | Estrazione del modello vocale |
| `home.extractFailed` | Could not extract the speech model. Retry setup. | Impossibile estrarre il modello vocale. Riprova la configurazione. |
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

RU, RO and JA ship in the same slice as their corresponding EN/IT changes. Reject missing, empty or English fallback captions on these screens. Review terminology in context and preserve platform-specific key names.

Prototype verification on the design candidate: Playwright exercised all nine actions in EN and IT, the talking-points clip, pointer hover and keyboard selection. A 320 CSS px touch run tapped all nine rows, including the label inside the button, and reached the associated instructions with no horizontal overflow. Preserve the trigger and its descendants during focus-driven updates so a tap can finish on the original target. All seven screenshot states (four size/theme combinations, two Whiteboard hover previews and Italian Home) had zero axe A/AA violations. Escape restored the pinned preview with focus on the body, row or guide control. The clip held all three ticks at completion and Replay restarted at zero. CSS zoom checks at 125% and 150% found no horizontal overflow. Native scaling and a screen-reader pass remain packaged checks.

## 9. Minimal back-end contracts

**Snapshot.** New read-only IPC `home:state()` returns `{revision, capabilities: {[id]: {state, reason?, jobId?, mode?}}, job?}`. Use the predicates in §2 with existing speech, model, hook, slideshow, pairing and settings state. Return checking for unknown evidence. Refresh on Home focus and on relevant setting or connection changes. Web-only capabilities use their existing local state. A card never opens a mic, requests elevation or starts inference to determine readiness. Use allowlisted reason codes; keep device identifiers, keys, screenshots and pairing codes out of the snapshot.

**One job stream.** Accept the existing setup offer once by plan id and persist the job before opening Home. Each of Welcome, Home and Settings subscribes to `home:changed(snapshot)` before fetching the snapshot; render the newest revision. Aggregate the selected missing bytes from the existing download owners. Job fields: `{id, revision, phase, receivedBytes, totalBytes?, etaSeconds?, errorCode?}`. Phases: queued, downloading, extracting, verifying, paused, failed, complete. Keep the accepted denominator across views. Display floor(100 × received/total) capped at 99 until all selected assets are usable. A zero-byte plan is ready. Display estimating while the total or rate is unknown. Use a rolling 10 s rate for ETA. On extraction failure publish the translated reason, retain completed assets and expose retry for the same job. The Server 2022 fixture (F7) exercises a missing bzip2 decoder after a complete transfer.

**User actions.** Scope setup retry/stop to the current job. Use the existing download owners and cancellation paths. The explicit Office request validates desktop main-frame sender and platform before calling the existing installer. The explicit cloud key form saves via the protected secret store and returns configured status only.

## 10. Delivery slices and acceptance

Ship each slice as one reversible change. No experiment flag. For each candidate run CI-prepared typecheck, lint and Vitest, including legacy route and preference tests. Use isolated packaged fixtures via `tools/autoloop/e2e/test-launch.cjs`. Keep labeled screenshots with build SHA, viewport, locale, theme and zoom.

| Slice | Change and test | Pass bar |
|---|---|---|
| 1. Launch and links | Add only `/home` with nine destinations, an idle header link back and the fallback in §3. Points/Slides/Phone go to `/`, Dictation to `/settings/local`, and the other five use their existing destinations in §2. Unit-test fallback, pending practice and auto setup. In packaged e2e open each entry, take a screenshot and exercise the idle header link before starting a take. | 4/4 ordinary returning launches reach Home, 9/9 destinations respond, 0 lost takes. Both existing setup and practice branches pass. |
| 2. Contextual actions and returns | Add Slides/Phone intents, Dictation anchor, guarded Office install, Home menu/tray item, guarded save/stop/cancel and all workspace returns. Ship Help's Home return with both allowlist changes. Extend `apps/web/app/tour/first-use.test.tsx` and desktop route tests for Home, root, setup and rejected external/near-match URLs. Wire readiness and prompt only in the relevant capability. Remove the startup firewall call at main.js:2791, first-use Office prompt at 2820-2836 (retain existing-install registration), and cloud key dialog at 2838-2845. Capture setup reasons and exercise native triggers, canceled install and active-take cancel. | 0 unsolicited dialogs in 5 clean starts, 3/3 contextual triggers work, 9/9 status fixtures and both allowlists pass, 0 interrupted takes on cancel. |
| 3. Setup across navigation | Persist the accepted job and move all subsequent default launches to Home, including pending V2 choices and practice invitations. Unit-test idempotent migration, unknown totals, extraction failure and retry. Packaged setup fixture streams fixed bytes. Capture Welcome, Home and Settings at one revision. | 1 acceptance schedules every missing asset; all 3 views agree to the byte and percent; 0 duplicate jobs on relaunch. 100% only after verification, ETA within 20% at constant rate after 10 s. Failed extraction produces 1 visible localized error with retry. |
| 4. Guided onboarding and clips | Ship captioned hub scenes and four supplemental step guides. Preserve the localized narrated intro, Quick start dimensions and disclosure (§5). Run intro-media and welcome-layout tests plus packaged onboarding, keyboard, fake mic, device failure and localized screenshots. | 9 hub and 4 supplemental guides ≤250,000 bytes each; all 5 languages have captions and intro audio; 0 autoplay audio; Enter reaches Home in ≤4 default Continue actions. |
| 5. Performance and accessibility | Run §7 paired probes, packaged a11y and Narrator. Capture both themes and sizes. Hover Whiteboard with body focused and press Escape; Tab to Whiteboard and press Escape again. Check the pinned content and active element in both cases. Verify tapping a row exposes the same steps before opening a tool. | All §7 budgets on matched two-core runs, 2/2 Escape cases preserve focus, 0 axe violations and 0 clipped controls at either zoom, first point tick and phone pairing both succeed. |

## 11. Risks and boundaries

Moving launch changes when the engine starts. A phone must still pair when the Phone action opens the existing prompter session, and returning during a live take must respect its recording owner. Readiness can go stale between display and activation. Recheck at the action and preserve the user's input on failure. A shortcut may also belong to another app. Allow testing and changing the binding without claiming exclusive ownership. Keep the existing platform-specific privilege, capture, spend and private-profile restrictions.

Desktop Office integration, OS mic/firewall prompts, first matched speech, native return focus and the two-core performance budget require packaged candidate evidence. The prototype exercises layout and interactions with synthetic state. Product changes, installer changes, new models/providers, automatic shortcut reassignment, changing external deck/phone UIs and release are outside X-20a. A separate reviewer assesses this spec before implementation.
