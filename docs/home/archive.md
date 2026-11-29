# Archived Home prototype studies

These measurements describe earlier comparison prototypes. The product contract is in [the Home specification](SPEC.md).

Frost uses a cool grey-blue backdrop (#EDF1F6 to #D3DFE8), near-white cards and #375FBF for the active navigation pill. Frost dark runs from #202C40 to #12151C with #222B39 surfaces and #A8C2FF active ink or fill. Onyx inherits its graphite surfaces and selected accent. Archived Dashboard card surfaces use 84% opacity and an 8 px blur. The guide uses 94%. Reduced transparency flattens these surfaces. The mic arc and job ring carry textual readings. Sample status, device and task labels are localized in the prototype.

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
