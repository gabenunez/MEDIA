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

- Before cutting a stable release, audit `README.md` and the promotional site in `packages/site` against the changes being released. Update feature lists, screenshots, installation and update instructions, FAQ/docs content, release cards, and structured metadata so nothing is stale.
- Do the same README and website pass before a beta release whenever user-facing behavior, setup, settings, or screenshots have changed.
- Commit the README and website updates before running `scripts/release.sh` so the release tag includes them, and run the site test, typecheck, and build checks in addition to the normal workspace validation.
