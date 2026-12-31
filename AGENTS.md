# Project context

- The product is **MEDIA!**. **REEL** is its old internal name; do not introduce new REEL naming in UI, APIs, environment variables, docs, or code.
- Offline downloads were intentionally removed. Do not reintroduce download-for-offline UI or storage without an explicit request.
- Keep interfaces concise and polished. Reduce unnecessary copy, instructions, callouts, banners, and pills. Prefer visual cues over explanatory text.
- Do not use em dashes in user-facing responses or product copy. Use commas, colons, parentheses, or plain hyphens instead.
- Mobile inputs must use a font size that prevents browser zoom, normally at least 16px.
- Poster and artwork cards should fill their allotted space with intentional rounded corners. Do not show clipped, spilling, or partial cards in carousels.
- Missing or failed artwork must use a generated placeholder based on MEDIA!'s own visual language. Prefer CSS-colored SVGs and load image assets only when needed.
- For visual redesigns, new interaction patterns, or ambiguous design choices, provide mockups or a working preview and wait for approval before committing or publishing unless the user explicitly asks to implement directly.

# Local development and live systems

- The primary checkout can be on an older branch or contain unrelated work. Run `git worktree list` and check the current branch before assuming it is the right workspace. Make changes in the relevant worktree.
- The default shell Node can be too old for Vitest 5 and the prebuilt `better-sqlite3` binding. Use the installed Node 22 runtime when running workspace, server, web, and site tests, and do not rebuild native dependencies just to work around the wrong shell Node.
- Machine-specific checkout paths, runtime paths, live server access, log locations, and deployment addresses are recorded locally in `.secrets/local-agent-context.md`. Never commit that file or print credentials or tokens from `.secrets`.
- Use live server logs and databases read-only when server investigation is requested. The live server uses the slot supervisor; confirm the running process and cwd before relying on a log or database path.
- Production and demo deployments are separate. Publishing a release does not update either one. Update, reset, or deploy them only when requested.
- Use the Ego Lite browser for requested local previews and browser-based diagnosis when available. For Android TV issues, prefer the Android TV emulator; do not open or control the physical TV unless the user asks.

# Diagnostics and engineering defaults

- Diagnose reported playback, server, and TV failures from evidence first. Inspect the live server log, relevant database metadata, native logcat, and a VM reproduction before changing code. Do not guess or stack speculative fixes.
- Keep investigating until the root cause is demonstrated and the fix is verified at the layer where the problem occurs. Unit tests alone are not enough for player, WebView, network, or device behavior.
- When web UI or server playback behavior changes, build and test the local production bundle when practical. Leave the preview running only when the user wants to inspect it.
- Treat security, performance, memory use, crash resilience, and unnecessary bundle size as recurring review criteria. Remove dead code and avoid duplicate implementations when touching an area.
- Preserve proven playback guarantees. On Android TV, original 4K playback must remain direct progressive playback. Never automatically switch 4K to HLS, never fall back to CPU transcoding for 4K, and only offer 4K transcoding when the active hardware encoder passes a real 4K capability probe. Preserve the viewer's selected audio track across retries, quality changes, and stream rebuilds.

# TV experience

- Design TV screens for a remote and couch-distance viewing. Each D-pad press should move focus one predictable step and keep the focused item visible.
- Reserve the focus ring for the one control the remote will activate. Show the current season, setting, or page separately with a checkmark or status indicator. Moving focus alone must not change the active choice.
- Keep the viewport still while the target is visible. Scroll only far enough to reveal the next target. Show whole rows, tiles, and menu choices at the edges; never crop a focused control or add blank space to align the last row to the top.
- On Home, fit the hero and first full shelf on the initial screen, including on short Android TV WebView viewports.
- Use full resolution artwork for the Home hero on UHD displays. Keep title logos within their source pixels and show the text title when the logo is missing or too small.
- Preserve intentional returns to the top: when Up lands on the lone top control, reveal the page header too if that control stays visible. Up at the first row should also offer a way back to the top.
- Keep artwork and text readable while making space for useful content.
- Test TV changes in the Android TV emulator whenever possible. Use D-pad and Back input at 720p and 1080p, and add a 4K check when changing artwork or layouts that depend on resolution. Check a real TV when available, and say when emulator testing was unavailable.

# GitHub workflow

- `main` is protected. Never commit or push directly to `main`; create a working branch and open a pull request into `main`.
- The protection applies to admins, and force pushes and branch deletion are blocked. Do not bypass or weaken it.
- Never merge a pull request into `main` unless the user explicitly asks you to create a stable release. Cutting or publishing a beta does not authorize a merge into `main`. Leave other changes on their working branches or in open pull requests for the user to merge.
- `beta` is the prerelease branch. Beta release commits and tags may be pushed directly to `beta` using the release workflow below.

# Screenshots

- README and website screenshots must use only the rights-cleared demo library, MEDIA!'s own interface, and generated placeholder artwork. Never include commercial posters, title logos, episode stills, actor images, or other third-party copyrighted media.
- Before committing screenshot changes, inspect every visible title and image and confirm it comes from the rights-cleared demo library or MEDIA!'s generated fallbacks.

# Releases

- Do not create or publish a release unless the user explicitly asks to cut one. Do not merge beta work into `main` merely because a beta release was requested.
- Before cutting a stable release, audit `README.md` and the promotional site in `packages/site` against the changes being released. Update feature lists, screenshots, installation and update instructions, FAQ/docs content, release cards, and structured metadata so nothing is stale.
- Do the same README and website pass before a beta release whenever user-facing behavior, setup, settings, or screenshots have changed.
- Update the version in root `package.json` and the `packages/web`, `packages/server`, `packages/shared`, and `packages/site` package files. Prepend the matching section to `CHANGELOG.md` and update the latest release card in `packages/site/lib/og-image.tsx`.
- Commit the release prep and website updates before running `scripts/release.sh` so the tag includes them. Run the site test, typecheck, and production build checks in addition to the normal workspace validation.
- `scripts/release.sh` defaults to a stable release. For a beta release on the `beta` branch, invoke `bash scripts/release.sh --beta vX.Y.Z-beta.N`. The script runs the full test suite, creates and pushes the tag, pushes `beta`, and publishes the GitHub prerelease.
- A beta release does not automatically update production or the demo server, upload a new Google Play closed test, or update the physical Android TV. Treat each of those as a separate requested action.
- After an Android TV build passes, wait 10 minutes before updating the physical TV unless the user explicitly asks for an immediate update.
- Fix failing tests and real flakes before releasing. Do not bypass a failing validation step to publish.
