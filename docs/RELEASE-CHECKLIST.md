# Release checklist

## Verify, draft, smoke, then go live (R2)

Use `tools/release/release.ps1` with PowerShell 7, Node 22, the locked npm dependencies,
7-Zip on PATH (or `FILOW_RELEASE_7Z`), and the owner's stored `gh` login (`stefandsl`).
The full Vitest suite also requires PowerShell 7 (`pwsh` on PATH) for the release tests.
Keep release files, temporary data and caches on G:. The orchestrator copy is not updated;
do not use its publish/finish stages for the new release path.

For pointing changes, start the candidate web server on a private port and run
`python tools/autoloop/e2e/point-answer.py http://127.0.0.1:PORT` with Python Playwright and Chromium.
Require the panel cases and all 200 rendered card placements to pass.

1. Update the package versions, browser manifest and installer notes. From the source checkout,
   run `npm install --package-lock-only --ignore-scripts` and commit the reviewed bump and lockfile on main. Use a fresh evidence directory on G:.
2. Run the following block with the committed version. The first stage checks the clean commit,
   runs Vitest, typecheck and lint, rechecks HEAD and the tree, and records the full SHA in
   `verified.json` before pushing that SHA to main. Preflight checks the same SHA on remote
   main, the package version, feed Latest and the absence of a source or feed release.
3. The final stage compares both evidence files and pushes the verified SHA to the exact
   remote version tag. Keep both files for the rest of the release.

   ~~~powershell
   $ErrorActionPreference = 'Stop'
   $version = 'X.Y.Z'
   $sha = Read-Host 'Approved full main commit SHA'
   if ($sha -cnotmatch '\A[0-9a-f]{40}\z') { throw 'Invalid approved release SHA' }
   $work = "G:\release-$version"
   foreach ($stage in 'verify-main', 'preflight', 'tag') {
     pwsh tools/release/release.ps1 -Version $version -ExpectedSha $sha -Stage $stage -Work $work
     if ($LASTEXITCODE -ne 0) { throw "Release stage $stage failed" }
   }
   ~~~

   Continue only after the push succeeds. Wait for Desktop builds to finish successfully on all three platforms. CI attaches assets only
   to `stefandsl/filow`. CI has no feed credential. The owner copies the release assets to
   `stefandsl/filow-releases` through the draft and publish stages below. Include `latest.yml`,
   `latest-mac.yml` and `latest-linux.yml`. Exclude `builder-debug.yml`.
4. Run `-Stage draft` with the same version/work directory and `-Notes <reviewed-notes.md>`.
   The verifier checks CI identity/success, the unmoved tag, all 17 named assets, all manifest
   references/hashes/sizes, and the extracted Windows installer's version, sourceSha,
   accountOrigin and explicit `allowDowngrade = false`. A configured account origin is denied
   until the reviewed production origin is added to `allowedOrigins` in the verifier.
   Only then does the owner create a private feed draft. No Latest edit occurs here.
5. Manually dispatch Desktop builds at the release tag with `release_tag=vX.Y.Z` and
   `smoke_only=true`. This installs the source Windows installer silently on a clean runner,
   launches it once and uploads `smoke-result.json` to the source release using the default
   token. It is manual-only pending actual CI validation. The default token cannot read a
   different repository's private draft; publication instead requires this tested installer's
   SHA512 to equal the installer downloaded from the feed draft. No smoke evidence means no
   publication. The test proves startup, not onboarding completion or model inference.
6. Run `-Stage publish` with the same version/work directory. It downloads the draft afresh,
   compares all 17 files with the verified source download, checks each platform route,
   repeats verification, checks the smoke digest and tag again, publishes with Latest false,
   sets Latest LAST, then reads the feed URL's `latest.yml` and compares bytes by SHA512.
   On any failure stop; do not substitute a count check or hand-edit manifests.
   A readback failure happens after visibility changes and requires immediate recall below.

Historical read-only audit (no release writes):
`node tools/release/release-verify.mjs audit --version 0.9.38 --dir G:\FILOW\tmp\r2-verify\0.9.38 --work G:\FILOW\tmp\r2-verify\extract-new`.
Download all release assets first. Audit checks published bytes and CI/source identity; it
cannot retroactively assert prebuild absence, version monotonicity, tag immutability, or smoke.
Extraction directories must be new. Current verification inspects the Windows NSIS x64
installer; macOS/Linux bytes are hash-checked but their embedded metadata is not inspected.

### Recall a bad release

1. Stop publication and record the bad version, previous known-good tag, and affected users.
2. With the owner login, unset Latest on the bad feed release:
   `gh release edit vBAD -R stefandsl/filow-releases --latest=false`.
3. Explicitly repoint Latest to the previous known-good release:
   `gh release edit vGOOD -R stefandsl/filow-releases --latest`.
   Read the `/releases/latest/download/latest.yml` feed URL again and verify its version and
   hashes against that known-good release. Do not rely on GitHub's automatic Latest selection.
4. Withdraw the bad download by changing that release back to draft (or deleting it after
   preserving evidence). Recheck the feed pointer. Source releases and feed releases are
   separate: recalling only the source release does not recall the feed.
5. With `allowDowngrade: false`, clients already running BAD do not downgrade automatically.
   Clients that have not downloaded BAD see GOOD on the next check. Clients that already
   downloaded BAD recheck the feed before installing on Restart or on quit (10-second timeout);
   if the downloaded version and SHA512 no longer match the live feed, or if the feed cannot be
   reached, Filow does not install it, discards a recalled download, and tells the user on
   Restart. Recall cannot erase already installed copies.
   Publish a fixed version strictly above BAD for recovery; arrange manual reinstall/support
   for affected clients, and test data compatibility before suggesting any manual downgrade.

### First paid release: manual installer upgrade gate

On a clean Windows VM, install the previous public installer, create realistic settings,
scripts and an account session, then install the candidate over it. Confirm one Installed
Apps entry, preserved settings/scripts/account state, working shortcuts and launch, About's
version/source commit, and an actual updater-driven upgrade. Repeat with a non-admin account;
record installer hashes, OS, results and screenshots in the release evidence. Signing,
SmartScreen and account/subscription flows require human acceptance, not just the smoke job.
Set `publisherName` to the exact certificate subject on the day the code-signing certificate
lands (owner item D6), then test signature verification and upgrade from the last unsigned
installer. Do not invent a publisherName before that decision.

What has to be true before Filow is offered to the public, and what is still open. Decisions that only
the owner can take are in docs/OWNER-DECISIONS.md; this file says what each one blocks. Started
2026-11-10 (feat-release track); platform details are in docs/PLATFORMS.md.

## Before any public release

| Item | State | Blocked by |
|---|---|---|
| Privacy policy in the app (About and privacy, offline) and in the repo (docs/PRIVACY.md, PRIVACY.it.md) | written from the code; the publisher's name, address, contact, report retention and supervisory authority are placeholders `[[...]]` | D33 |
| Children and classroom section of the policy confirmed by a legal adviser | placeholder in the policy | D33 |
| Problem reports | the app shows a masked report and sends nothing by itself; the user saves it to a file or presses "Open an issue on GitHub", which opens a public issue on the project's page (`SUPPORT` in apps/desktop/about.js), after a notice | done (GitHub issue #5) |
| Public link (Cloudflare) off by default or noticed | on by default, stated plainly in the policy | D31 |
| Phone mirror server on every network card | unchanged | D3 |
| One Filow per profile | done: a second launch brings the running window forward and starts nothing | - |
| Windows code signing | not signed | D6 |
| macOS signing, notarization, a Mac to test on | unsigned builds; the zip target for the updater is in the config | D7 |
| App ID still `com.intelliprompter.app` | unchanged on purpose; see below | D32 |
| Every `[[...]]` placeholder gone from docs/PRIVACY*.md | `grep -n "\[\[" docs/PRIVACY*.md` must print nothing | D33 |

## App ID (`com.intelliprompter.app`): what changing it would take

The app ID is `build.appId` in apps/desktop/package.json and `app.setAppUserModelId(...)` at the end of
apps/desktop/main.js. It is left from the Intelliprompter name. Users rarely see it (Windows shows the
product name "Filow"; on a Mac it shows in Activity Monitor and `defaults`). It is cheap to change before
the first signed and store release and expensive after. Nothing has been changed.

What depends on it, platform by platform:

| Where | What the ID does | What a change does | What it would take |
|---|---|---|---|
| Settings and data (all systems) | nothing: the config folder comes from the package name `@filow/desktop` (`%APPDATA%\@filow\desktop`), not from the app ID | settings, keys, script and models stay where they are | nothing |
| Windows installer (NSIS) | the uninstall registry key is a GUID made from the app ID: `01135e23-bb60-5e72-98b2-e306ae908617` (computed with electron-builder's UUID v5; not checked against an installed copy) | the next installer would not recognise the old install: two entries in "Installed apps", and the old uninstaller can delete the new files | set `build.nsis.guid` to the old GUID above in the same release, and test an upgrade from the last released installer |
| Windows taskbar, Start menu, notifications (AUMID) | `app.setAppUserModelId` and the shortcut the installer writes carry the ID | pinned taskbar icons stop matching the running app; notification settings the user changed are lost; jump lists reset | change both places together; the installer rewrites its shortcut; tell users to re-pin |
| Windows auto-update | electron-updater runs the new installer | works only with `nsis.guid` pinned (see above) | as above |
| Microsoft Store (MSIX), if chosen | the Store identity name is reserved in Partner Center, separate from the app ID | none for the Store itself | pick the Store identity when the listing is reserved |
| macOS bundle ID | the app ID is the bundle ID | macOS treats it as another app: Microphone, Screen Recording, Accessibility, Input Monitoring and Apple Events permissions must be granted again; the keychain asks again before Filow can read the item its saved keys are encrypted with; the updater (Squirrel.Mac) refuses an update whose code requirement changed, so users reinstall by hand | free today: macOS builds are unsigned and cannot auto-update anyway (D7). After the first signed release it costs every Mac user a manual reinstall and new permissions |
| Mac App Store, Google Play | the bundle ID / package name is fixed forever once a listing exists | cannot be changed after the first submission | decide before any store listing |
| Linux (AppImage, deb) | the deb package name comes from the package name; the desktop entry uses the product name | none expected | check the desktop entry and AppImage self-update once on a real Linux desktop |
| PowerPoint add-in | has its own ID in its manifest | none | nothing |

Options for the owner (D32):
1. Keep `com.intelliprompter.app` for good. Cost: none; the old name stays visible in a few technical places.
2. Change it now, before signing and stores: one release with the new ID, `nsis.guid` pinned to the old
   GUID, AUMID changed in the same release, an upgrade test from the last released Windows installer.
   macOS users of the unsigned builds reinstall (they would anyway once builds are signed).
3. Change it later: same work as option 2 plus a manual reinstall and new permissions for every signed
   macOS user, and impossible for any store listing that already exists.

## Windows packaging checks

Before committing the version bump, update the installer’s “What’s new” text in all five files under `apps/desktop/build/`: `info_en.txt`, `info_it.txt`, `info_ru.txt`, `info_ja.txt` and `info_ro.txt`. Preserve the UTF-8 BOM and CRLF. Before tagging, run `npm run desktop:build:win` from the repository root. Its desktop `predist:win` step prepares the vendor bundles, llama runtime and UI Automation helper before packaging.

- Launch `release/win-unpacked/Filow.exe` with a throwaway profile. Confirm its `startup.log` reaches “main window shown” and `release/win-unpacked/resources/app/node_modules/next` exists.
- Check the installer and portable executable with `ExtractIconEx(path, -1, ...)`. Each must have one icon group. Repeat on the CI artifacts before feed publication.
- Revert incidental build changes to `apps/desktop/build/license_en.txt`, `apps/desktop/build/license_it.txt` and `apps/powerpoint/manifest.xml`.

## Release candidate checks (each release)

For an independent release replay, place the authorized brief and its sealed-case and candidate identifiers in a fresh private G: folder as `brief.md`. Run `node tools/release/review-packet.mjs prepare <folder>`, then run the printed dispatch. Verify its receipt with `node tools/release/review-packet.mjs verify <folder> <assignment> <full-sha> <blind-file> <seal-file>`. Preserve a failed receipt with its packet.

1. `npx vitest run`, `npm run typecheck`, `npm run lint` clean.
2. Package for Windows, launch it, open "About and privacy" with the network off: the policy shows.
3. Launch the packaged app twice on the same profile (same FILOW_USER_DATA_DIR and ports): the second
   process exits within a second or two with code 0, the ports stay with the first one, and the first
   window comes to the front.
   On Windows, record the main window handle after startup and verify it is minimized. Reopen Filow
   from a foreground launcher. Record visibility, minimized state and whether `GetForegroundWindow()`
   equals that same handle. Repeat with the main window hidden. For a background automation failure,
   repeat from a verified foreground launcher before judging activation.
4. "Report a problem": the report window lists everything, "Save to a file" writes it, and no browser opens.
5. The release notes say what changed in what Filow sends or keeps; if anything did, docs/PRIVACY*.md and
   docs/okfilow/OUTBOUND.md changed in the same release.

Run checks 2 and 4 on an interactive Windows desktop with Node 22 and the candidate checkout's locked dependencies.
Set `$candidate` to the verified full SHA and `$packageDir` to the exact unpacked directory containing `Filow.exe`.
Keep the G: work directory private. Each run creates its own Windows profile and saves its logs, saved report and screenshot there. The result.json receipt identifies the candidate, records the report and screenshot hashes, and points to the startup log.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools/release/about-and-save.ps1 `
  -Checkout (Get-Location).Path -PackageDir $packageDir -Work $work -Version $version -SourceSha $candidate
if ($LASTEXITCODE -ne 0) { throw 'Packaged About and Save acceptance failed' }
```

Use `-BasePort` to select five consecutive free ports (default 17443 through 17447). Keep other browser windows
and tabs idle during Save so the before/after accessibility inventories can be compared.

## Explicit account-origin gate

Only after the owner approves a live account release, pass `--require-account-origin <exact-HTTPS-origin>` to `tools/release/release-verify.mjs verify` (and any audit of that policy). Multiple approved origins can be comma-separated. This option requires installer metadata to contain an exact member of that list; absent origin fails. Without the option, existing behavior holds: absent origin passes and origins outside the default empty allowlist fail. An empty list, non-HTTPS URL, credentials, path, query or fragment is rejected. No production origin is configured by this change, and `release.ps1` does not yet forward this policy or set build metadata. Do not treat that wrapper as a live-account release gate until wired.

Offline policy fixture example (test hostname only):

```powershell
node tools/release/release-verify.mjs fixture --input tools/release/test/fixtures/good.json --require-account-origin https://accounts.example.test
```

This fixture intentionally fails because its installer has no account origin.
