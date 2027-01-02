# Changelog

> **Release channels:** Stable releases are shown by default. Enable **Beta releases** in Settings → System → Updates to include prereleases.

## 1.1.11-beta.2 - 2027-01-01

> **Beta release.** Home no longer flashes an empty-library or onboarding state after login, subtitles default to Small, sideload TV builds are clearly labeled, and ThemerrDB lookups use the new host.

### Home, subtitles, and themes

- Home stays on its loading skeleton until the first live catalog response confirms the active profile, preventing a brief “No media yet” or library-onboarding flash after login. Failed Home loads no longer render an empty library.
- Subtitles now default to Small. Existing untouched defaults migrate once, while custom font, color, opacity, background, and edge settings remain unchanged.
- Android TV sideload and debug builds are labeled **MEDIA! (sideloaded)**. The Google Play build remains **MEDIA!**.
- Theme-music lookups now use the migrated ThemerrDB endpoint at `https://themerr.lizardbyte.dev/ThemerrDB`, and the README and API-key settings links point to the new host. Verified the migrated movie lookup returns 200 while the legacy host returns 404.
- Added regression coverage for catalog confirmation, empty-state and onboarding suppression, subtitle-default migration, and the migrated ThemerrDB lookup URL.

Android TV app **1.5.69** remains the matching build. Server and web updates require no database or configuration changes.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.11-beta.2`.

## 1.1.11-beta.1 - 2027-01-01

> **Beta release.** Android TV native playback now preserves signed profile authorization, fixing 404 failures for 4K and other titles under PIN-protected profiles.

### Android TV playback

- Android TV app **1.5.69** (version code 85) reads the signed `media_profile` cookie from the WebView and sends it with native direct play, HLS fallback, subtitle downloads, and watch-progress updates. Previously the native player rebuilt an unsigned profile ID, so a PIN-protected Owner profile was rejected and the server fell back to the most restrictive configured profile. PG-13 and R movies on that profile could fail with a 404, including 4K titles.
- The server's signed-profile requirement and PIN protection are unchanged. Unsigned profile cookies still default to the most restrictive configured profile.
- Verified with Android TV unit tests, live-server requests showing the signed Owner profile returned 206 while the unsigned cookie returned 404, and Android TV emulator playback requests at 720p and 1080p carrying the signed profile cookie.

Install Android TV app **1.5.69** for the native playback fix. Server and web updates require no database or configuration changes.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.11-beta.1`.

## 1.1.10 - 2026-12-31

MEDIA! 1.1.10 brings the full 1.1.10 beta line to stable, with TV-native profile sign-up, playback that rides through brief interruptions, Owner-only updates, instant dashboard skeletons, and a refreshed website.

### Android TV profiles

- Android TV can create the first Owner profile and add Adult or Kids profiles with a D-pad friendly form, including optional PINs and current-profile PIN confirmation when required. Creating a profile selects it and opens Home, and successful PIN unlocks always route to Home.
- Four profiles plus **Add profile** fit on one row across TV widths. Additional profiles wrap into whole rows, and D-pad focus scrolls the chooser so every profile stays reachable.
- Returning focus to the episode list or season picker restores the TV page to the top, keeping the **Episodes** heading and season picker visible with the list.

### Playback and connection recovery

- During playback, the TV keeps the watch view mounted while buffered media remains. The reconnect overlay waits until the buffer drops below 0.25 seconds, so playback continues uninterrupted if the server returns first.
- Automatic reconnect probes continue during an outage. If the buffer runs out first, the existing **Try again** and **Server settings** recovery flow appears.
- Buffer-hold state clears on playback errors, completion, stream restarts, and watch exit so stale state cannot suppress recovery controls.

### Updates and loading

- Update notifications, update checks, progress, failure dismissal, beta channel selection, and in-app upgrades are limited to the server Owner. Other profiles receive no update controls, and the server rejects update requests with HTTP 403.
- Dashboard refreshes show route-specific loading skeletons from the first paint, while authentication and profile checks load in parallel. Real catalog content stays gated until both checks complete.

### Phone pairing and website

- projectmedia.app/link accepts the four-character code manually when the QR camera is unavailable, fits the full pairing flow on narrow phones, and centers the card within Safari's visible viewport.
- The public website has a refreshed homepage and projector opening, an updated MEDIA! wordmark and app icon, and updated docs, FAQ, privacy, and install pages for encrypted Android TV pairing.

Update MEDIA! from **Settings → System → Updates**, or use `ghcr.io/gabenunez/media:v1.1.10` for Docker and keep your existing data and configuration mounts. Android TV app **1.5.66** remains the matching TV build.

## 1.1.10-beta.5 - 2026-12-31

> **Beta release.** Dashboard refreshes now show their loading skeletons immediately instead of an empty screen.

### Dashboard loading

- Auth and profile checks now display the matching page skeleton from the first paint instead of empty background overlays. Each dashboard keeps its own shape while Home, Settings, Playback sessions, Search, Watch, Media, Profiles, and catalog routes load.
- Auth status and profile data now load in parallel instead of waiting for one request before starting the other.
- The security gates still withhold real catalog content until authentication and profile state are resolved.
- Added regression coverage for the startup loading screen, route-specific skeletons, and the auth and profile loading states.

No Android TV app update is required. Android TV app **1.5.66** loads the updated web interface.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.10-beta.5`.

## 1.1.10-beta.4 - 2026-12-31

> **Beta release.** Android TV now supports quick profile sign-up, and PIN unlocks go straight to Home.

### TV profiles

- **Add profile** on Android TV now opens a D-pad friendly form instead of directing viewers to the web app. The form covers name, color, Owner, Adult, or Kids permissions, optional profile PINs, and current-profile PIN confirmation when required.
- The TV Profiles page can create the first Owner profile. Owner profiles can create Adult or Kids profiles, and non-owner adults can create Kids profiles.
- Creating a profile selects it automatically and opens Home. Successful PIN unlocks now always route to Home, including when the TV opened from a non-Home URL.
- The compact dialog keeps every control visible without scrolling at 720p and 1080p.
- Added regression coverage for TV PIN routing, first Owner sign-up, Adult and Kids sign-up, validation, and current-profile PIN confirmation.

No Android TV app update is required. Android TV app **1.5.66** loads the updated web interface.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.10-beta.4`.

## 1.1.10-beta.3 - 2026-12-31

> **Beta release.** Server updates are now limited to the server Owner, and the encrypted TV pairing page fits cleanly on phones.

### Server updates

- Update notifications, update checks, progress, failure dismissal, beta channel changes, and in-app upgrades now require the Owner profile.
- Other Adult and Kids profiles receive no update notifications, modal, progress button, or Settings update controls. The server rejects update requests from those profiles with HTTP 403.
- Switching away from the Owner profile clears update state, stops polling, and discards in-flight update responses. Update controls return when the Owner profile is selected again.
- Added server and web regression coverage for owner authorization, profile switching, notifications, and update controls.

### Phone pairing

- projectmedia.app/link now centers the pairing card within Safari's visible viewport instead of extending beneath the bottom toolbar.
- Tightened card, heading, form, and privacy-note spacing on narrow phones so the full pairing page fits a 375×548 viewport without scrolling.

No Android TV app update is required. Android TV app **1.5.66** loads the updated server and web interface.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.10-beta.3`.

## 1.1.10-beta.2 - 2026-12-31

> **Beta release.** TV playback now rides through brief server or network interruptions using its existing buffer instead of immediately replacing the video with the reconnect page.

### TV playback resilience

- The auth gate and connection overlay now keep the TV watch view mounted while the active player still has buffered media.
- The reconnect page and native WebView overlay wait until playback buffer drops below 0.25 seconds. If the server returns first, playback continues without showing an error page.
- Automatic reconnect probes continue during the outage. If the buffer runs out first, the existing Try again and Server settings recovery flow appears.
- Cleared the buffer hold on playback errors, completion, stream restarts, and watch exit so stale state cannot suppress the reconnect page.
- Added regression coverage for buffer deferral, recovery before drain, watch-view mounting, and the auth gate.

No Android TV app update is required. Android TV app **1.5.66** loads the updated server and web interface.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.10-beta.2`.

## 1.1.10-beta.1 - 2026-12-31

> **Beta release.** TV profile choosers now fit larger households, TV series keep the episode header visible when returning from related titles, and phone pairing supports manual code entry.

### TV profiles

- Four profiles plus Add profile fit on one row across TV widths. Profile cards flex within the page gutters instead of clipping at the screen edges.
- Additional profiles wrap into whole rows, and D-pad focus scrolls the chooser so every profile remains reachable.
- Added regression coverage for TV profile sizing, chooser scrolling, and PIN focus trapping.

### TV series

- Returning focus to the episode list or season picker restores the outer TV page to the top, keeping the Episodes heading and season picker visible with the list.
- Updated split-view navigation coverage and added a regression for the scrolled-page state.

### Pairing and site

- projectmedia.app/link now accepts the four-character code manually when the QR camera is unavailable, with a streamlined desktop flow and a clean headerless pairing page.
- The marketing site now uses the official MEDIA! wordmark logo.

No Android TV app update is required for the TV profile and episode fixes. Android TV app **1.5.66** loads the updated server and web interface.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.10-beta.1`.

## 1.1.9 - 2026-12-31

MEDIA! 1.1.9 restores QR setup on Google Play Android TV builds, adds encrypted pairing at projectmedia.app/link, and brings the full MEDIA! launcher icon to Android TV app 1.5.66.

### Android TV setup

- Android TV app **1.5.66** (version code 82) shows the QR setup card in Play builds again. The TV generates a one-use pairing ID, an ephemeral P-256 key pair, and a fixed four-character code, with the pairing secret kept in the QR URL fragment.
- The phone opens projectmedia.app/link, confirms the four-character code, and encrypts the server address and optional password with P-256 ECDH and AES-256-GCM for that TV. The site stores only opaque ciphertext in private Vercel Blob storage, deletes each message after delivery, and falls back to a one-day expiry.
- Play builds continue to require HTTPS server addresses and keep cleartext traffic disabled. Sideload builds keep LAN HTTP pairing. Older `/pair` links redirect to `/link`.
- Android TV app **1.5.65** also restores the full MEDIA! launcher icon and vector mark across density assets.

### Documentation and privacy

- The privacy policy, docs, README, and install page describe the encrypted pairing relay, private ciphertext storage, and HTTPS-only Play setup.
- Added an Android TV pairing FAQ and refreshed Android TV quality and Play readiness notes for version 1.5.66.

Update MEDIA! from **Settings → System → Updates**, or use `ghcr.io/gabenunez/media:v1.1.9` for Docker and keep your existing data and configuration mounts. Android TV app **1.5.66** is the matching TV build for encrypted QR setup on Play and LAN pairing on sideload builds.

## 1.1.8 - 2026-12-31

MEDIA! 1.1.8 brings the full 1.1.8 beta line to stable, with Android TV app 1.5.64, native bitmap subtitles, steadier 4K playback, immediate subtitle search results, profile default languages, safer profile boundaries, and more resilient downloads, scans, and server updates.

### Android TV playback

- Android TV app **1.5.64** (version code 80) renders embedded PGS, VobSub, and DVB bitmap subtitles directly in Media3 without leaving Direct Play. Wrapped Media3 cue tracks keep their original codec so bitmap selection works across files with many subtitle tracks.
- Original 4K playback stays on Direct Play after decoder or buffer errors. Cropped and scope 4K sources at least 3800 pixels on the long side use the UHD buffer and read-ahead path.
- Compatible embedded audio is selected before playback starts, unsupported overrides are rejected without interrupting playback, and audio choices survive stream rebuilds.
- Skip theme remains a high-contrast focused action, and the first Browse shelf card keeps its full rounded focus edge.

### Subtitle search and languages

- Each profile can choose a default language for audio and online subtitle search. Android TV uses a D-pad friendly language picker and reruns search immediately after a language change.
- Subtitle results focus the first option immediately when they arrive, even on WebViews that pause animation frames until the next input. Result cards keep a consistent 6px gap, remain visible when clipped, and fit multiple complete cards on 720p TVs.
- Ranking uses file hash, release name, source, resolution, codec, edition, release group, and frame rate. Weak matches remain selectable under **No strong match found**, provider failures retry and fall back safely, and downloaded subtitles warn when their runtime conflicts with the video.

### Profiles, libraries, and playback

- Profile selection cookies are signed, PIN-protected profiles cannot be entered by editing cookies, and unselected clients fall back to the most restrictive profile. Kids profiles cannot call library-wide subtitle download or delete routes.
- Cached pages stay scoped to the active profile, and profile switches clear previous account state immediately.
- Multi-episode files group under one series card, and pending downloads use matched artwork when TMDB is available.
- Episode titles prioritize release filenames, season metadata stays aligned when specials are inserted, and the next-episode preview, auto-play, and manual next action share one ordered episode list.
- Poster artwork fills rounded cards without inset bars. Home refresh, background job polling, playback activity, and subtitle overlays avoid duplicate work and pause while hidden.

### Reliability and updates

- Slot and runtime locks are acquired and released atomically, stale partial locks recover after restart, duplicate service loops exit, and release promotion retires orphaned inactive supervisors.
- Large batch imports and rescans use asynchronous file I/O, unchanged files skip ffprobe, and embedded subtitle extraction is deferred until a track list is requested.
- HLS manifest startup holds delayed stop requests so encoders are not killed before segments arrive. Successful API requests are no longer logged, and managed logs default to 7-day retention with a 20 MB cap.
- Updates pin the exact requested release tag. Failed candidates keep the current release online, and database backups and preflight migrations remain part of the staged update flow.

Update MEDIA! from **Settings → System → Updates**, or use `ghcr.io/gabenunez/media:v1.1.8` for Docker and keep your existing data and configuration mounts. Android TV app **1.5.64** is the matching TV build for bitmap subtitles, UHD buffering, audio switching, profile languages, and subtitle search.

## 1.1.8-beta.21 - 2026-12-31

> **Beta release.** Android TV subtitle search now keeps every result card visible with consistent spacing, including on 720p screens.

### TV subtitle search

- Subtitle result lists no longer use whole-row edge hiding. Cards that cross the drawer edge stay rendered instead of leaving blank gaps or a single visible card.
- Result cards now use a fixed 6px gap with no rest-state shrink, so changing focus no longer changes the spacing between cards.
- Short Android TV viewports up to 400px tall use the compact search layout with reduced header, control, and result padding. Two complete result cards stay visible at 720p while scrolling.
- Added regression coverage for list visibility, gap and scale rules, and the compact short-screen layout.

No Android TV app update is required. Android TV app **1.5.64** loads the updated server and web interface.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.8-beta.21`.

## 1.1.8-beta.20 - 2026-12-31

> **Beta release.** Android TV now uses its UHD buffer path for cropped scope 4K, HLS startup no longer races with delayed stop requests, and server logs stay compact.

### Android TV playback

- Android TV app **1.5.64** (version code 80) classifies cropped and scope 4K sources as UHD using the same 3800-pixel long-side threshold as the server. A 3835x1632 HEVC file now gets the UHD buffer and read-ahead path instead of the HD profile.
- HD and QHD sources continue to use the non-UHD buffer profile. Original 4K playback remains direct progressive playback.

### Server playback reliability

- HLS manifest requests now hold scheduled close stops while the transcode is still starting. A delayed `/api/stream/:id/stop` no longer kills the encoder before the first segments arrive, removing the transient 500 responses seen when playback restarted.
- Added regression coverage for in-flight playlist startup and delayed close stops.

### Logging

- Successful API requests are no longer logged. Failed requests log once with route context; 4xx responses stay compact and 5xx responses include the error.
- Managed log files now default to 7-day retention with a 20 MB size cap (`MEDIA_LOG_RETENTION_DAYS`, `MEDIA_LOG_MAX_MB`). Pruning rewrites active files in place so running slot and gateway writers keep appending to the trimmed file.
- Added coverage for active append descriptors, retention, and byte-capped tail trimming.

Install Android TV app **1.5.64** for the UHD buffer classification fix. The server reliability and logging changes are included in the server and web release.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.8-beta.20`.

## 1.1.8-beta.19 - 2026-12-31

> **Beta release.** Slot and runtime lock cleanup is now atomic, closing the shutdown race that could strand an incomplete lock and send the gateway to a dead port after reboot.

### Reliability

- Releasing a slot or runtime lock now moves the owned lock directory off the live path before deleting it, so a restarting supervisor cannot observe a directory whose pid file was already removed.
- Lock acquisition publishes a complete lock atomically and safely replaces stale or partial lock directories.
- Duplicate service loops exit when another runtime supervisor already owns the process lock instead of retrying during shutdown.
- Added regression coverage for atomic lock release, concurrent slot starts, partial lock recovery, and duplicate service-loop startup.

No Android TV app update is required. Android TV app **1.5.63** loads the updated server and web interface.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.8-beta.19`.

## 1.1.8-beta.18 - 2026-12-31

> **Beta release.** Android TV subtitle search now shows and selects results immediately when they arrive, without needing another D-pad press.

### TV subtitle search

- TV subtitle results now scroll to the top and focus the first available option as soon as the response renders, even when the WebView has not produced another animation frame.
- Removed a duplicate menu focus handoff that could leave results waiting for remote input before becoming ready.
- Added regression coverage for result focus and scroll position with animation frames disabled.

No Android TV app update is required. Android TV app **1.5.63** loads the updated server and web interface.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.8-beta.18`.

## 1.1.8-beta.17 - 2026-12-31

> **Beta release.** Server restarts now recover cleanly even when a previous slot left an incomplete lock behind.

### Reliability

- Startup now replaces stale or incomplete slot lock files atomically and keeps only one active slot supervisor.
- Duplicate service loops exit cleanly when another runtime supervisor already owns the process lock.
- Added regression coverage for concurrent slot starts, empty lock recovery, and duplicate service-loop startup.

No Android TV app update is required. Android TV app **1.5.63** loads the updated server and web interface.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.8-beta.17`.

## 1.1.8-beta.16 - 2026-12-30

> **Beta release.** TV subtitle search and 4K playback are more reliable, and every profile can now choose its own default language.

### Playback

- Android TV now keeps 4K retries on the direct source stream instead of requesting an HLS transcode.
- 4K transcoding is offered only when the active hardware encoder passes a real 4K encode probe. A failed 4K hardware encode no longer falls back to CPU encoding.
- Native TV audio switches now stay selected when playback rebuilds after a retry, quality change, or subtitle burn-in.
- Downloading a subtitle from TV search now selects it immediately, and the subtitle list refreshes without racing back to the previous track.

### Profiles and languages

- Each profile now has a default language selector during onboarding and in profile settings. Existing profiles default to English.
- MEDIA! uses the profile language to choose the best available audio track on web and Android TV, while keeping direct-compatible audio on TV.
- Subtitle search uses the profile language for its initial request. Both the server and client restrict returned results to the selected language.
- The subtitle search language field is now a readable language picker. Android TV uses a D-pad friendly grid with language names, and selecting a language reruns the search immediately.

### Reliability

- TV subtitle search results remain visible and focusable even when the whole result list is taller than the drawer.
- Library scanning is hardened against stalls and crashes, and pending episode cards use deterministic ordering.

No Android TV app update is required. Android TV app **1.5.63** loads the updated server and web interface.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.8-beta.16`.

## 1.1.8-beta.15 - 2026-12-30

> **Beta release.** Large TV downloads stay grouped together, activity messages name the work accurately, and cached pages no longer flash another profile.

### Library organization

- Multi-episode filenames such as `S01E04E05`, `S01E04-E05`, and `1x04x05` now classify as TV episodes and group under their series.
- Existing download aliases mistakenly added to Movies are removed during the next scan. Regular files and unrelated symlinks remain untouched.

### Downloads and activity

- Pending episodes from the same TV series now share one download card with the combined episode count in Home, Recently Added, library grids, Browse counts, and download settings.
- Scan activity now distinguishes `Scanning library`, `Fetching metadata`, `Fetching artwork`, and `Refreshing catalog` across web and TV.
- Release promotion now retires orphaned inactive slot supervisors even when their status and lock files are missing, preventing older slots from triggering scans or changing the active catalog.

### Profile rendering

- Server-rendered Home and media payloads now forward the selected profile cookie and cache data per profile.
- The client rejects cached server data produced for a different profile, removing the brief kids-profile flash when opening the owner account.

No Android TV app update is required. Android TV app **1.5.63** loads the updated server and web interface.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.8-beta.15`.

## 1.1.8-beta.14 - 2026-12-30

> **Beta release.** Large download batches now import without blocking the API or triggering a false restart.

### Import stability

- Replaced synchronous download, pending-download, and library-tree walks with asynchronous filesystem I/O so thousands of episodes cannot freeze the Node event loop.
- Download auto-import now schedules its next sweep only after the previous sweep settles. Already-linked files are detected with one lightweight link check instead of repeatedly statting the source and every incomplete-download marker.
- Newly aliased files are queued directly for import. They no longer schedule a full library rescan after every batch, and library scans run one at a time.
- Library rescans skip ffprobe for unchanged files, so repeat scans or duplicate watcher events no longer reprocess the whole library.
- Embedded text subtitle extraction is deferred until a subtitle list or track is requested instead of running FFmpeg for every newly discovered episode.
- Interrupted scan jobs are marked failed during startup instead of remaining as misleading running jobs.
- The slot health monitor now tolerates a longer transient event-loop pause before restarting the API, while runtime failover remains bounded.

No Android TV app update is required. Android TV app **1.5.63** loads the updated server and web interface.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.8-beta.14`.

## 1.1.8-beta.13 - 2026-12-30

> **Beta release.** Profile PIN boundaries and public gateway request handling are hardened, and the production dependency audit is clean.

### Security

- Profile selection cookies are now signed with HMAC-SHA256 using a random `profile_secret` stored with `0600` permissions in the data directory. Editing a numeric cookie can no longer enter a PIN-protected profile.
- Legacy numeric profile cookies remain accepted only for profiles without a PIN. After updating, PIN-protected profiles require choosing the profile once more to receive a signed selection cookie.
- When profiles are configured but no valid profile is selected, MEDIA! now falls back to the most restrictive configured profile instead of the owner. Clearing cookies cannot bypass profile restrictions.
- Kids profiles can no longer call the library-wide subtitle download or delete endpoints. Subtitle listing and read access remain available for media the profile can view.
- The public gateway now enforces a bounded timeout for receiving complete request headers while keeping long-lived media and HLS responses free of request timeouts.
- Upgraded the transitive `minimatch` dependency to `11.0.25`. `pnpm audit --prod` reports no known vulnerabilities.

No Android TV app update is required. Android TV app **1.5.63** loads the updated server and web interface.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.8-beta.13`.

## 1.1.8-beta.12 - 2026-12-30

> **Beta release.** Less background polling and smoother subtitle rendering on web and TV.

### Performance

- Settings Studio no longer polls hidden Playback or Background Jobs panels. Top-level settings refresh every 5 seconds only on Libraries, back off to 30 seconds on other tabs, and pause while the browser is hidden.
- Background jobs poll every 2.5 seconds while running, 5 seconds while waiting, and 15 seconds when idle. Playback sessions keep their active and idle cadence.
- Added a shared visibility-aware poller that prevents overlapping requests, resumes immediately when the page returns, and stops loops that have completed.
- Playback marker polling and Android TV cast availability now pause in hidden tabs and avoid overlapping requests.
- The web subtitle overlay no longer rerenders React every 100 ms when the active cue set has not changed, and it stops its 100 ms poll while hidden.
- The site release fallback test now derives the expected version from `CHANGELOG.md`, preventing future release bumps from breaking CI.

No Android TV app update is required. Android TV app **1.5.63** loads the updated web interface.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.8-beta.12`.

## 1.1.8-beta.11 - 2026-12-30

> **Beta release.** Repository workflow guidance now keeps merges into `main` behind explicit stable-release approval.

### Repository workflow

- Updated `AGENTS.md` so agents do not merge pull requests into `main` unless the user explicitly requests a stable release. Cutting or publishing a beta does not authorize a `main` merge.

## 1.1.8-beta.10 - 2026-12-29

> **Beta release.** Pending downloads now show matched artwork, and Android TV focus styling is cleaner on Skip theme and the first Browse card.

### Pending download artwork

- Pending movie and episode cards now match through TMDB before rendering, so Home, Recently Added, and library download cards use real poster and backdrop artwork instead of generated placeholders.
- Episode batches from the same show share one metadata lookup. MEDIA! waits briefly for the initial match, retries misses in the background, and keeps generated fallback artwork visible until a match succeeds.
- Without a TMDB key, parsed pending downloads still appear immediately with generated artwork.

### Android TV focus

- Focused Skip theme now keeps the lime accent fill instead of falling back to the generic gray TV focus paint.
- The first card in the horizontal Browse shelf no longer clips its rounded focus edge. A responsive focus inset keeps the card aligned to the page gutter across 4K, 1080p, 720p, and 540p layouts.
- Added regression coverage for the Skip theme color stack and the Browse focus inset.

### Repository workflow

- Agent guidance now keeps pull requests open unless the user explicitly requests a stable release. Cutting a beta does not authorize merging into `main`.

No Android TV app update is required. Android TV app **1.5.63** loads the updated web interface.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.8-beta.10`.

## 1.1.8-beta.9 - 2026-12-29

> **Beta release.** Poster artwork now fills every rounded card completely, including posters whose aspect ratio differs from the 2:3 frame.

### Poster artwork

- Switched every poster image to `object-cover`, so web and TV catalog cards, home shelves, and Continue Watching fill the full rounded frame without muted pillarbox or letterbox bars.
- Removed the unused `artworkFit` and `fillArtwork` branches. Focus zoom still expands the artwork inside the clipped frame without moving the card or its caption.
- Added a regression test that rejects `object-contain` and the old fit branches returning to poster cards.

No Android TV app update is required. Android TV app **1.5.63** loads the updated web interface.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.8-beta.9`.

## 1.1.8-beta.8 - 2026-12-29

> **Beta release.** Bitmap subtitles now render on Android TV, and the inset border around poster frames is removed.

### Android TV bitmap subtitles

- Android TV app **1.5.63** (version code 79) fixes embedded PGS, VobSub, and DVB bitmap subtitle selection under Media3 1.6. Media3 wraps parsed tracks as `application/x-media3-cues` and keeps the original codec in `Format.codecs`, so the native selector now reads both places.
- Selecting a bitmap track now applies the native Media3 override and displays the subtitle during playback, including files with many embedded PGS tracks.
- Native playback diagnostics now record bitmap track discovery, selection results, and first bitmap cue delivery.

### Poster artwork

- The poster frame now rests at full size on web and TV instead of shrinking to expose an inset border.
- Focused artwork zooms to 104% inside the clipped frame, keeping the poster, caption, and neighboring cards fixed.
- Applies to poster images, episode stills, episode sprite art, and generated placeholders.

Install Android TV app **1.5.63** for the bitmap subtitle fix. The remaining full-card poster fit is fixed in v1.1.8-beta.9.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.8-beta.8`.

## 1.1.8-beta.7 - 2026-12-29

> **Beta release.** The next-episode preview and auto-play now stay on the same correct episode.

### Next episode and metadata

- Release filenames now take priority for episode titles. TMDB metadata is matched by title instead of copying episode N into file N, which fixes seasons where inserted specials shifted the whole season.
- Existing offset titles, overviews, and stills are repaired during startup and library scans using the stored title and artwork pairs. Media detail responses apply the same alignment immediately.
- The preview, auto-play, Home progress, and manual Play next action now share one canonical series order. Duplicate rows for the same episode number can no longer become the next episode.
- The watch page loads fresh media details, clears the previous preview as soon as the episode changes, and rejects stale playback-ended events from the outgoing stream.
- The native Android TV player now includes its playback epoch in ended events for future TV builds. The server and web fixes work with Android TV app **1.5.62**.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.8-beta.7`.

## 1.1.8-beta.6 - 2026-12-29

> **Beta release.** Refreshes Home faster without flashing stale content.

- Home now uses one catalog invalidation path, so a scan or library-count change triggers one `/api/home` request instead of several simultaneous refreshes.
- Expired client data no longer replaces a fresh server seed. Home starts refreshing before paint and waits for fresh data when returning to a stale cache.
- Background refreshes that return identical data no longer repaint Home.
- Home client cache now refreshes after 15 seconds and server catalog revalidation runs every 30 seconds.
- The notification center only rerenders when its available tasks change.

No new Android TV app build is required. Android TV app **1.5.62** loads these web improvements.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.8-beta.6`.

## 1.1.8-beta.5 - 2026-12-29

> **Beta release.** Faster API, polling, artwork, and update checks.

- Playback session monitoring reads only the recent activity window and keeps open paused devices visible. Live playback polls quickly, idle pages back off, and hidden pages stop polling.
- Health checks cache release metadata and stop writing verbose logs for every probe.
- Initial update checks reuse the 15-minute cache instead of forcing a remote request. Explicit refresh actions still check immediately.
- Idle status polls with unchanged data avoid rerendering the app shell.
- Processed Home logos are reused from memory instead of repeating disk and encoding work.

No new Android TV app build is required. Android TV app **1.5.62** loads these server and web improvements.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.8-beta.5`.

## 1.1.8-beta.4 - 2026-12-29

> **Beta release.** Android TV 1.5.62 publishes the beta.3 fixes with a fresh Google Play version code.

- Android TV app **1.5.62** uses version code 78 and contains the embedded PGS and VobSub visibility fix, reliable focused Skip theme state, and complete subtitle search result list from v1.1.8-beta.3.
- Google Play closed testing now uses version code 78 after version code 77 was reserved by an incorrect draft upload.
- Web, server, and configuration behavior is unchanged from v1.1.8-beta.3.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.8-beta.4`.

## 1.1.8-beta.3 - 2026-12-29

> **Beta release.** Android TV embedded subtitles, Skip theme focus, and weak subtitle search results now behave reliably.

### Android TV playback

- Android TV app **1.5.61** (version code 77) keeps embedded PGS and VobSub subtitles visible after ExoPlayer becomes ready. Embedded bitmap tracks can also be selected without enabling transcoding when the TV can decode them natively.
- The focused Skip theme action keeps the current lime filled design even when Android WebView leaves DOM focus on the document body. Its ring and glow are no longer removed by the global TV focus reset.
- The TV app build is required for the native embedded bitmap visibility fix. Android TV app 1.5.60 can still load the web interface fixes after the server updates.

### Subtitle search

- The web and TV subtitle pickers now render every returned result in one list, even when none is a strong match. Weak-only responses show a compact count such as `No strong match found · 10 options available`.
- Android TV resets the subtitle result list to the top and focuses the first option whenever results arrive. Stale requests from an earlier search or a reopened dialog can no longer clear newer results.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.8-beta.3`.

## 1.1.8-beta.2 - 2026-12-28

> **Beta release.** The web Skip intro prompt now looks unmistakably active.

- The web Skip intro action fills with the lime intro accent, flips its label and icon disc to dark ink, and adds an outer accent ring plus soft glow.
- The prompt shows its destination time beside the label, such as `0:42`, using tabular numerals and a subtle divider.
- Skip credits inherits the same treatment automatically in the cyan primary accent.
- The Android TV prompt and its existing focus behavior are unchanged.

Includes every visual consistency fix from v1.1.8-beta.1. No new Android TV app build is required. Android TV app **1.5.60** loads the web interface updates from the server.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.8-beta.2`.

## 1.1.8-beta.1 - 2026-12-28

> **Beta release.** A visual consistency pass for web, phones, and TV mode.

- Web poster titles now wrap across two full lines on phones instead of clipping mid-word, and the hover marquee is disabled on touch layouts.
- TV episode lists sit on an opaque backing plate so bright backdrops no longer show through row gaps as a stray progress bar.
- Web player 10 and 30 second controls now use the same circular time arrows as TV mode.
- Count labels use singular and plural grammar across Home, Browse, Library lists, Decks, and Settings. Browse also names TV libraries consistently as **TV Shows**.
- Phone profile colors use a balanced three-column grid, and the first-run layout no longer leaves one color orphaned on its own row.
- Update cards show the release name once, summarize the top three outcomes, and move the complete notes behind the existing **Release notes** action instead of using a nested scrollbar.

No new Android TV app build is required. Android TV app **1.5.60** loads these web interface updates from the server.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.8-beta.1`.

## 1.1.7 - 2026-12-28

MEDIA! 1.1.7 brings the full 1.1.7 beta line to stable, with steadier Android TV playback, native embedded bitmap subtitles, cleaner profile switching, stronger subtitle search, and mobile settings fixes.

### Android TV playback

- Android TV app **1.5.60** (version code 76) keeps up to three ranges of original 4K video in flight and refills the pipeline continuously. Native playback stays on Direct Play after decoder or buffer errors instead of switching to HLS mid-playback.
- MEDIA! chooses a compatible embedded audio track before original playback starts, hides tracks the TV cannot switch to directly, and rejects unsupported overrides without changing the current audio or video path.
- Embedded PGS and VobSub subtitles render directly in Media3 on the existing Direct Play stream. Selecting an embedded bitmap track no longer starts a slow burn-in transcode.
- Skip theme is a high-contrast focused action that shows its destination time and never opens hidden playback controls. Profile switches clear the previous account immediately, restore D-pad navigation, and send the active profile with native requests.

### Subtitle search

- Online subtitle search ranks candidates with file-hash, release-name, source, resolution, codec, edition, release-group, and frame-rate evidence. Weak results remain selectable under **No strong match found**, and downloaded subtitles warn when their last cue conflicts with the video runtime.
- Provider failures retry once and still fall back to results from the other provider. Search and track-list responses bypass browser and service-worker caches so fresh results are never hidden behind an empty response.

### Web, profiles, and reliability

- Every text-entry control stays at 16px on phones to prevent automatic browser zoom. Settings Studio uses a two-column tab grid on mobile, one-column cards at narrow widths, larger touch targets, and stacked actions.
- Updates pin the exact requested release tag. Automatic failover remains on immutable staged releases, and server health probes tolerate brief host stalls without overlapping or restarting active playback.
- Theme and subtitle downloads connect only to verified public HTTPS addresses. Authenticated API responses stay out of browser cache storage, and unused helpers and dependencies were removed.

Update MEDIA! from **Settings → System → Updates**, or use `ghcr.io/gabenunez/media:v1.1.7` for Docker and keep your existing data and configuration mounts. Android TV app **1.5.60** is the matching TV build for native playback, embedded bitmap subtitles, audio selection, and profile switching.

## 1.1.7-beta.16 - 2026-12-28

> **Beta release.** Android TV profile switches now clear the previous account immediately and keep native playback tied to the active profile. Phone inputs stay at 16px so they do not zoom when focused, and Settings fits small screens without horizontal overflow.

### Android TV profiles

- Switching profiles now invalidates cached profile data, stops playback from the previous account, ignores hidden focus traps, preloads the selected profile, and refreshes Home and library status. The previous account's titles no longer flash after a switch.
- Android TV app **1.5.60** uses version code 76 and sends the active profile with native direct play, HLS, and subtitle requests. Native playback now follows the selected profile's restrictions and watch status after a switch.
- Verified in the Android TV emulator: switching from an adult profile to a Kids profile removed adult titles immediately, restored D-pad navigation, and opened allowed native playback for the new profile.

### Mobile web

- Every text-entry control is at least 16px on phones to prevent automatic browser zoom. This covers shared inputs, onboarding API keys, settings selects, profile title search, watch-party links, and site search.
- Settings Studio uses a two-column tab grid on phones, one-column cards at narrow widths, larger touch targets, and stacked actions for libraries, decks, profiles, updates, API keys, aliases, playback sessions, and passwords.
- Added regression coverage for profile state clearing, profile-scoped native cookies, hidden focus-trap filtering, mobile input sizing, and the responsive Settings tabs.

Install Android TV app **1.5.60** for profile-aware native playback and embedded PGS and VobSub rendering.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.7-beta.16`.

## 1.1.7-beta.15 - 2026-12-28

> **Beta release.** Android TV's Skip theme prompt is now a high-contrast focused action that stays visible over any scene without opening hidden playback controls.

- Restyled the TV skip prompt with a larger focused label and destination time, solid accent fill, dark separation gap, and thick outer ring. When focus moves elsewhere, it remains a clear dark glass card.
- Skipping an intro now keeps the player chrome in its prior state. Hidden controls stay hidden, and visible controls remain open.
- Added regression coverage for the target time, hidden-control skipping, visible-control skipping, and button click propagation.

No new Android TV app build is required. Install Android TV app **1.5.59** separately for the native bitmap subtitle renderer.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.7-beta.15`.

## 1.1.7-beta.14 - 2026-12-27

> **Beta release.** Packaging alignment for Android TV 1.5.59 on Google Play.

- Android TV app **1.5.59** uses version code 75, Google Play application ID `app.projectmedia.tv`, and minimum SDK 24 for Play builds. Debug and sideload builds keep `com.media.app` and API 21 support.
- Includes the embedded PGS/VobSub Direct Play renderer, native subtitle switching, and safer burn-in fallback from beta.13.
- The signed Play bundle has been uploaded and submitted to Google Play closed beta review. The physical TV was not modified.

## 1.1.7-beta.13 - 2026-12-27

> **Beta release.** Embedded bitmap subtitles now render directly in the Android TV player at original 4K quality instead of starting a slow CPU burn-in transcode.

### Embedded bitmap subtitles

- Android TV app **1.5.59** enables Media3's built-in PGS and VobSub renderers and selects the requested embedded bitmap track directly. Rocky Horror's 4K HEVC HDR video can remain on Direct Play while subtitles appear.
- Switching between embedded bitmap, text, and off uses the existing native player bridge without restarting the stream. External bitmap files and older app versions keep the burn-in fallback.
- Burn-in fallback now starts from the first verified segment and allows a longer startup window for CPU encoding. It also captures FFmpeg diagnostics before removing a failed transcode directory.
- Added web and Android tests for subtitle ordinal mapping, Direct Play selection without an HLS request, unsupported tracks, and the payload field.

Install Android TV app **1.5.59** for native embedded bitmap subtitles. The server update also improves fallback burn-in for older TV builds.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.7-beta.13`.

## 1.1.7-beta.12 - 2026-12-27

> **Beta release.** Android TV subtitle search now recovers from transient provider failures and keeps alternative-provider results that could previously be discarded as empty.

### TV subtitle search

- Wyzie aggregates results from several subtitle sites, including OpenSubtitles. MEDIA! was dropping those Wyzie results whenever an OpenSubtitles key was configured, even if the direct OpenSubtitles search returned nothing. Duplicate files are already removed during merge, so valid provider results now remain available as a fallback.
- An HTTP 200 payload containing a provider error is now treated as a failure instead of an empty result list. A failed provider search retries once, and the server records each provider's outcome and result count without logging credentials.
- When every available provider returns no usable result and one of them failed, the TV shows the provider error instead of the misleading "No subtitles found" message.
- Long-running TV pages now check the server version once a minute and when the app becomes visible. After a server update they reload the current web bundle once, unless native playback or a TV menu is active. A guard prevents reload loops if an old document is still being served.

Verified in the Android TV emulator against production: The Rocky Horror Picture Show returned 66 selectable results, with focus on the first strong match. Automated coverage also verifies House S2E16 returns results, provider retry recovery, error reporting, and the TV version refresh guard.

No new Android TV app build is required. Install Android TV app **1.5.58** separately for the native audio decoder guard from beta.10.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.7-beta.12`.

## 1.1.7-beta.11 - 2026-12-27

> **Beta release.** Outbound artwork and subtitle downloads are pinned to verified public HTTPS addresses, and browser cache storage no longer retains authenticated account responses.

### Security and cleanup

- Theme and subtitle downloads now validate every DNS result at connection time and connect to the address that passed the check. Redirects are not followed, responses remain size-limited, and IPv4-mapped, NAT64, 6to4, private, loopback, link-local, documentation, and other non-public IPv6 destinations are rejected.
- The service worker now bypasses every authenticated API route, including favorites, continue watching, recently added, libraries, decks, recommendations, and profile exclusions. Only public poster artwork is eligible for CacheStorage, while profile pictures always stay network-only. This prevents one profile or signed-in session from seeing cached data from another after a switch or sign-out.
- Removed unused media, FFmpeg, hardware, subtitle, and TV interface helpers plus the obsolete FFmpeg progress module. Deck path matching and route error responses now share their existing utilities, and the TypeScript configs enforce unused locals and parameters so dead code is caught before release.
- Production dependency audit reports no known vulnerabilities.

No new Android TV build is required. Install Android TV app **1.5.58** separately for the native audio decoder guard from beta.10.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.7-beta.11`.

## 1.1.7-beta.10 - 2026-12-27

> **Beta release.** Android TV audio switching no longer attempts formats the TV cannot decode directly, preventing the immediate player failure when choosing a TrueHD track.

### Android TV audio tracks

- Original direct-play audio menus now show only tracks the TV can decode without transcoding. On a file with TrueHD 7.1, AC3 5.1, and an AC3 commentary track, TrueHD is omitted while the compatible tracks remain selectable.
- The native player now checks Media3's decoder capability before applying any audio override. If an older web interface requests an unsupported track, the TV rejects it and keeps the current audio playing.
- A rejected native audio switch stays on the current Direct Play stream. It never falls back to HLS, which avoids changing HDR color output mid-playback.
- Added web and Android TV regressions for hiding TrueHD, switching to compatible commentary audio, and keeping playback stable when a selection is rejected.

Install Android TV app **1.5.58** for the native decoder guard. The server update immediately filters the TV audio menu for existing app versions.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.7-beta.10`.

## 1.1.7-beta.9 - 2026-12-27

> **Beta release.** In-app beta updates now install the release you requested instead of rebuilding the version pinned to the active server slot.

### Update reliability

- An in-app update request now gives `MEDIA_RELEASE_TAG` priority over any `MEDIA_RELEASE_REF` inherited from the running slot. Previously, a server launched from a pinned beta ref rebuilt that same ref when asked to install a newer beta and could report success without changing versions.
- The update trigger also pins both the release tag and source ref to the requested version, preventing stale slot environment values from overriding future beta installs.
- Added regression coverage for the exact beta.7-to-beta.8 failure case while preserving explicit refs for manual deploys.

Includes every subtitle search fix from v1.1.7-beta.8 and the continuous Android TV 4K prefetch pipeline from v1.1.7-beta.7.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.7-beta.9`. This update changes the server updater. Android TV playback improvements continue to use app version **1.5.57**.

## 1.1.7-beta.8 - 2026-12-27

> **Beta release.** Online subtitle searches now show every available result, even when none of them is a strong match for the video.

### Subtitle search

- When a search returns only weak matches, the web and Android TV pickers show all of them under **No strong match found** instead of hiding the list. TV automatically focuses the first result so the remote can select and adjust it.
- Subtitle searches and downloaded-track lists now bypass browser and service worker caches, and the server marks both responses `no-store`. A previous empty search or an older track list can no longer hide fresh results or a newly downloaded subtitle.
- Results with missing or older confidence metadata are treated as **Unverified** instead of losing their visible status.

Includes the continuous Android TV 4K prefetch pipeline from v1.1.7-beta.7.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.7-beta.8`. This update changes the server and web interface. Android TV playback improvements continue to use app version **1.5.57**.

## 1.1.7-beta.7 - 2026-12-27

> **Beta release.** Android TV now keeps original 4K playback continuously supplied with parallel range downloads, preventing repeated pauses on high-bitrate movies.

### Android TV 4K playback

- Original UHD streams keep up to three adjacent byte ranges in flight. As one prefetched range moves into the player buffer, both queued ranges refill immediately instead of leaving the network idle while cached bytes drain.
- The range pipeline stays ordered across normal boundaries, partial responses, seeks, and closes. A partial network failure retries from the exact first missing byte so playback cannot skip or replay video.
- The TV reserves 24 MiB outside ExoPlayer's allocator for cached and in-flight ranges. The extra parallelism stays inside the existing memory profile, including the tighter limits under memory pressure and on low-RAM devices.
- Original playback remains on native Direct Play throughout. The player never switches to HLS to recover a buffer underrun.

Install Android TV app **1.5.57** to receive this playback fix. Updating the server alone does not change the native range pipeline on an older TV build.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.7-beta.7`. This release also includes every server and web fix from v1.1.7-beta.6 and earlier betas.

## 1.1.7-beta.6 - 2026-12-27

> **Beta release.** Server supervision is more resistant to temporary host stalls and avoids piling up health probes while the API is busy.

### Server supervision

- The slot API monitor now tolerates up to eight missed probes over roughly a minute before restarting the same slot. This covers the longest event-loop pauses observed on loaded servers while still recovering from a genuinely unresponsive API.
- The runtime supervisor runs one health pass at a time. Previously, a slow probe could overlap later ticks and accumulate parallel health checks during the same stall.
- Version failover now waits 120 seconds by default, giving same-slot recovery time to restore service before another release is considered. `MEDIA_FAILOVER_TIMEOUT_SECONDS` and `MEDIA_FAILOVER_COOLDOWN_SECONDS` still override the defaults, and invalid values fall back safely.

Includes the Android TV Direct Play and audio-selection fixes from v1.1.7-beta.5 and the failover improvements from v1.1.7-beta.4.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.7-beta.6`. This update changes server supervision only; no new Android TV build is needed.

## 1.1.7-beta.5 - 2026-12-27

> **Beta release.** Android TV keeps original movies on native Direct Play, and the server tolerates brief API stalls without restarting active playback.

### Android TV original playback

- Pick a compatible embedded audio track before starting original playback on Android TV. When a file offers TrueHD as its primary track and an English AC3 5.1 track as an alternative, the TV uses AC3 so the original video stays on the native decoder path.
- Native original playback no longer switches to HLS after a decoder error or stalled buffer. If Direct Play cannot continue, the player shows an error so another audio track or retry can be chosen without changing HDR or color handling mid-playback.

### Server reliability

- The slot supervisor now allows a sustained run of failed API health probes before restarting a slot. A brief event-loop pause no longer kills the API and web processes during an active stream and triggers 502 responses on HLS segments.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.7-beta.5`. This update changes the web player and server supervision; no new Android TV build is needed.

## 1.1.7-beta.4 - 2026-12-26

> **Beta release.** Update failover now stays on immutable versioned releases and can no longer land on stale build files in the install checkout after a crash or failed health check.

### Update reliability

- When the active versioned release becomes unhealthy, MEDIA! first restarts that exact release in the opposite slot. A fresh process and ports can recover a transient crash without changing versions.
- If the retry still fails, failover rolls back to the previous healthy staged release instead of touching the install root. Older staged releases remain available as recovery candidates.
- Once an install is running a versioned release, automatic failover never uses the mutable root checkout. Its compiled files can lag behind synced source and previously pointed the recovery process at the wrong database after an update.
- Added blue/green coverage for a transient crash that recovers on retry, a persistent failure that rolls back to the previous staged release, and confirmation that neither path uses the install root.

Also includes the shorter homepage feature copy from main and all improvements from v1.1.7-beta.3, including subtitle matching and the mobile header search fix.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.7-beta.4`. This update changes the server, updater, and web interface; no new Android TV app build is needed.

## 1.1.7-beta.3 - 2026-12-26

> **Beta release.** The Browse shelf heading on Home is now text only.

- Removed the stacked-layers icon beside **Browse** on Home so its heading matches the other shelves. The icons on the Browse shortcut cards are unchanged.

Includes the release-matched subtitle search and post-download timing warnings from v1.1.7-beta.2, plus the mobile header search zoom fix from v1.1.7-beta.1.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.7-beta.3`. This update changes the web interface only; no new Android TV app build is needed.

## 1.1.7-beta.2 - 2026-12-26

> **Beta release.** Online subtitle search now recommends releases that match your video and flags downloaded subtitles whose timing looks wrong.

### Subtitle matching

- Ranks OpenSubtitles and Wyzie results by evidence that the subtitle fits the actual video file. An OpenSubtitles file-hash match comes first, followed by matching release names, source, resolution, video codec, edition, release group, and frame rate. Downloads only break close ties.
- Groups the picker into **Recommended for this video** and **Other results**. Each subtitle shows why it was recommended, with labels for exact file matches, strong matches, possible matches, unverified results, and conflicting frame rates. Works in the web player and Android TV interface.
- Checks the downloaded subtitle's last timed cue against the video runtime. If the subtitle ends far too early or runs well past the video, the picker stays open with a warning so another result can be chosen. The check allows for normal end-credit gaps; small timing offsets still use the subtitle timing controls.

Also includes the mobile header search zoom fix from v1.1.7-beta.1.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.7-beta.2`. This update changes the server and web interface; no new Android TV app build is needed.

## 1.1.7-beta.1 - 2026-12-26

> **Beta release.** Header search stays at a steady scale when tapped on mobile.

- Search fields in the mobile and tablet header now use 16px text, preventing iOS Safari from zooming the page while you type. The full Search page already uses 16px.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.7-beta.1`. This update changes the web interface only; no new Android TV build is needed.

## 1.1.6 - 2026-12-26

MEDIA! 1.1.6 brings the Android TV playback improvements from both v1.1.6 betas to stable.

- **Buffer more original 4K video.** Android TV reads the next part of the stream in parallel and uses available device memory to size the forward buffer. The startup threshold and limits for low-memory devices stay the same. If a read ends early, playback retries from the first missing byte.
- **Show Skip theme automatically.** Skip theme appears when the detected intro starts and takes focus when the seek bar is hidden. Press OK to skip.
- **See what plays next when the credits start.** The animated next-episode card appears in place of Skip credits. Press Back or choose Cancel to keep watching. If a scene follows the credits, the card offers Play now without automatically skipping the scene.

Update the server from **Settings → System → Updates**, or use `ghcr.io/gabenunez/media:v1.1.6` for Docker and keep your existing data and configuration mounts. The original 4K buffering changes require Android TV app **1.5.47**. Build and install it from this tag with `pnpm tv-deploy:release`.

## 1.1.6-beta.2 - 2026-12-25

> **Beta release.** Android TV uses available device memory to keep more original 4K video ready while you watch.

- The TV app can fetch the next part of an original 4K stream in parallel. If that request ends early, playback retries from the first missing byte.
- TVs with enough free memory build a longer forward buffer without waiting longer to start. Low-RAM devices and devices under memory pressure keep their existing limits.

Use Android TV app **1.5.47** to get the playback changes. Build and install it from this tag with `pnpm tv-deploy:release`. A server update alone does not update the TV app.

## 1.1.6-beta.1 - 2026-12-25

> **Beta release.** Android TV now shows Skip theme automatically when a detected intro starts, even with the seek bar hidden. Press OK to skip when the button is focused.

- When episode credits start, the animated next-episode card replaces Skip credits. Choose Play now or Cancel, or press Back to keep watching.
- If there is a scene after the credits, the card offers Play now without starting an automatic countdown. The usual end-of-episode countdown still works when there are no credits markers.

Enable **Beta releases** in **Settings → System → Updates**, or pin Docker to `ghcr.io/gabenunez/media:v1.1.6-beta.1`. These playback prompts come from the server update; no new Android TV app install is required.

## 1.1.5 - 2026-12-25

Android TV no longer makes you wait for the full 4K buffer before resuming a movie. Once there is enough video to start, the player waits only briefly for extra data and continues filling the buffer during playback at the original quality.

Use Android TV app **1.5.45** for the faster resume. This fix is in the TV app, so updating the server alone does not change startup behavior on an older TV build.

## 1.1.4 - 2026-12-25

MEDIA! 1.1.4 brings the Android TV 4K playback fixes from v1.1.4-beta.1 to the stable channel.

- Original 4K refills earlier within the same memory limit. On slower connections, the TV builds a larger reserve before starting to help the stream play through short drops in download speed.
- The player stays on the original stream while playable video is arriving. Short refills no longer trigger unnecessary restarts or a switch to HLS.
- Updated Media3 to fix the HEVC segment error that could cause HLS playback to restart repeatedly.

The same 4K movie passed all previous failure points on a Hisense at original quality. Use Android TV app **1.5.44** for the native fixes. Update the server from **Settings → System → Updates**, or pull `ghcr.io/gabenunez/media:v1.1.4` if you use Docker. Keep your existing data and configuration mounts.

## 1.1.4-beta.1 - 2026-12-25

> **Beta release.** Original 4K playback on Android TV builds more buffer on slower connections and recovers from short drops without restarting in another format.

- Refill original 4K earlier without raising the memory limit. When a connection barely keeps up, the TV builds a larger startup reserve at the saved position before playing.
- Keep fetching the original stream while each refill is adding playable video. The TV and web backup watchdog no longer treat those refills as stalled playback.
- Update Android TV to Media3 1.6.1 to fix duplicate HEVC samples at the end of HLS segments. The previous player could throw a source error and restart repeatedly after a remux.
- Verified the original 4K movie on a Hisense through all previous stall points, with 19 seconds buffered at the old crash point. The same 4K HLS remux also crossed the segment boundary that previously failed.

Use Android TV app **1.5.44** for the native playback fixes. Enable **Beta releases** under **Settings → System → Updates** for the server and web changes, or pin Docker to `ghcr.io/gabenunez/media:v1.1.4-beta.1`.

## 1.1.3 - 2026-12-25

MEDIA! 1.1.3 brings web watch parties, live download cards, and smoother original 4K playback on Android TV to the stable channel.

- **Watch together in the browser.** Share a movie or episode with guests who can access your MEDIA! server. Guests follow the host’s play, pause, and seeks, and the host can see how many people have joined.
- **See downloads as soon as they begin.** Downloads from a configured folder appear on Home, Recently Added, and the matching library. Completed files are linked and scanned automatically. Incomplete downloads are hidden from child profiles.
- **Keep original 4K quality on Android TV.** The TV app builds a reserve at your saved position and lets the buffer refill without treating a normal loading pause as a network timeout. There is no automatic fallback to 1080p.
- **Bring back poster focus.** Posters and episode art expand on Android TV focus and web hover without moving neighboring cards or captions.

Get the Android TV playback changes with app version **1.5.43**. For server updates, use **Settings → System → Updates** on Linux or source installs, or pull `ghcr.io/gabenunez/media:v1.1.3` and recreate your Docker container. Keep your existing data and configuration mounts.

## 1.1.3-beta.3 - 2026-12-25

> **Beta release.** Downloads now appear while they are active and enter the library automatically when finished, while 4K Android TV playback can use a deeper source-quality buffer.

### Downloads

- Automatically links completed files from the configured download folder, starts the matching library scan, and retires the temporary download card once the real title is available.
- Shows active movies and episodes immediately on Home, Recently Added, and their matching movie or TV library as non-playable generated-art cards with downloading, unpacking, or finishing status.
- Keeps incomplete files hidden from child profiles and refreshes open catalog views when a scan finishes.
- Added an end-to-end download promotion check covering pending visibility, automatic linking, scanning, and final library visibility.

### Android TV playback

- Let the full 4K ExoPlayer memory budget fill for up to 60 seconds instead of stopping at the previous roughly 24 second time band, while retaining the allocator byte ceiling for high-bitrate sources.
- Original 4K playback builds up to 8 seconds of video at the saved position before starting and up to 10 seconds after a stall, depending on available memory.
- Progressive HTTP ranges have a 20 second socket read timeout and a 25 second budget across active reads. Pausing requests while the playback buffer is full no longer counts toward that budget.
- Added regression coverage that prevents native UHD playback failures from automatically changing quality or selecting 1080p.

### Documentation and website

- Updated the README, playback guide, Android TV quality checklist, website highlights, and release artwork for immediate download cards and the deeper 4K buffer.

## 1.1.3-beta.2 - 2026-12-24

> **Beta release.** Restored the TV poster focus animation and fixed recurring 4K Android TV buffering caused by an undersized native buffer.

### Android TV playback

- Restored a 160 MB UHD ExoPlayer allocator floor and an 8 second UHD minimum buffer when memory allows, enough for multiple keyframe-aligned 4K HLS segments that can reach roughly 50 MB each.
- Kept the 24 MB ceiling for low-RAM devices and the tighter HD policy under active memory pressure.
- Stopped superseded native HLS sessions before recovery starts a new stream at the current position, preventing competing remux processes from accumulating during recovery.

### Artwork

- Restored the 96 percent to 100 percent poster and episode artwork expansion on Android TV focus and web hover while keeping captions and neighboring cards in place.
- Added regression coverage for the restored focus scale and the 4K multi-segment buffer requirement.

### Documentation and website

- Updated the README, promotional site, playback guide, and Android TV quality checklist for poster focus growth and 4K buffering behavior.
- Included the latest main documentation, privacy, and rights-cleared screenshot updates in the beta line.

## 1.1.3-beta.1 - 2026-12-24

> **Beta release.** Optional prerelease build.

- Added watch parties for movies and episodes in the web player. Share an invite so guests on the same server can join and follow the host’s play, pause, and seeks.
- Guests use their existing server access and profile, and can choose their own volume, subtitles, and quality.
- Hosts see how many guests are connected in the invite dialog and player toolbar.

To try it, open a movie or episode in the web player and select **Watch party**. Guests need access to the same MEDIA! server.

- **Linux and source installs:** Enable **Beta releases** under **Settings → System → Updates**, or run `MEDIA_RELEASE_TAG=v1.1.3-beta.1 bash scripts/update.sh`.
- **Docker:** Set the image to `ghcr.io/gabenunez/media:v1.1.3-beta.1`, then run `docker compose pull && docker compose up -d`.

## 1.1.2 - 2026-12-24

MEDIA! 1.1.2 brought the complete 1.1.2 beta line into the default stable channel, adding IntroDB playback markers, resumable background analysis, more reliable playback and subtitles, sharper artwork, and a clearer web season picker.

### Playback and markers

- Added anonymous IntroDB lookups for intros, recaps, outros, and movie post-credits scenes ahead of embedded chapters and local analysis, with automatic fallback when a submission is missing or unavailable.
- Split marker work into a durable IntroDB pass followed by local fallback analysis, preserved completed work across restarts and upgrades, and kept compatible existing markers instead of rechecking the whole library.
- Batched up to five IntroDB requests at a time and showed IntroDB and remaining local queues in **Settings → Playback → Background jobs**, including current title, stage, and progress.
- Backfilled missing IMDb IDs from TMDB for existing matched movies and shows so IntroDB coverage applies to libraries that were scanned earlier.
- Stopped closed HLS remux sessions after a short grace period while protecting quick returns and resumed playback.
- Made Skip intro and Skip credits remote-focusable actions on TV, auto-focused them when playback chrome was hidden, and kept them reachable alongside the seek bar and next episode prompt.
- Hardened the TV seek bar against stale ExoPlayer callbacks and stream-restart timeline lag.
- Hardened subtitle timing across player replacements, HLS offset changes, and manual delays, and stored downloaded or extracted subtitles on the durable data volume.
- Moved web theme music controls out of the media page and into **Settings → Playback → Theme music**, with a device-persisted enable switch and default volume that controls the fade-in level.

### Artwork and web app

- Made posters and episode artwork fill their rounded frames at rest instead of shrinking inward, while keeping the full image visible.
- Removed the episode-artwork placeholder flash by calculating the timeline-sprite frame on the first render and confirming the cached sprite before keeping it visible.
- Added a themed scrollbar and gutter to overflowing web episode lists, moved season arrows outside the selector strip, and paged season pills in whole groups without partial controls.
- Added checkmarks to every fully watched season for the active profile, including unselected seasons, using a cyan selected-season pill and a lime watched check so the two states stay distinct.
- Added a multi-resolution favicon and cleared stale profile-image references and service-worker cache entries that caused 404s.

### Documentation and website

- Updated the README, playback guide, Docker, FAQ, privacy, promotional copy, structured metadata, release cards, and screenshots for the 1.1.2 release.
- Updated the stable release fallback to report MEDIA! 1.1.2 and refreshed the web series screenshot with distinct selected and watched season states.

### Installing or upgrading

- **Docker:** Use `ghcr.io/gabenunez/media:latest`, or pin `ghcr.io/gabenunez/media:v1.1.2` for reproducible deploys.
- **Docker updates:** Run `docker compose pull && docker compose up -d`. Config, catalog data, profile pictures, marker work, and settings remain in the mounted volumes.
- **Linux and source installs:** Run `./update.sh` or use **Settings -> System -> Updates**. Updates stage beside the running server, preserve durable catalog and profile data, and keep the previous release available for rollback and automatic failover.
- **Beta releases:** Enable **Beta releases** in **Settings -> System -> Updates** to include prerelease builds.

## 1.1.2-beta.12 - 2026-12-24

> **Beta release.** Separated selected and watched season states in the web series picker so they no longer share the same checkmark.

### Web app

- Gave the currently selected web season pill a cyan tint and outline.
- Reserved the lime checkmark for fully watched seasons, while a season that is both selected and fully watched shows both cues.
- Kept TV season controls and other selected controls unchanged.
- Refreshed the web series screenshot to show selected Season 6 and fully watched Season 7.

### Documentation and website

- Updated the README and promotional feature copy with the distinct selected-season and watched-season styling.
- Updated the website release card for the new beta.

## 1.1.2-beta.11 - 2026-12-24

> **Beta release.** Marked every fully watched season in the web series picker and kept season pills from clipping between pages.

### Web app

- Added a checkmark to every fully watched season pill, including seasons that are not currently selected, with an accessible fully watched label.
- Scoped episode watch progress to the active profile so completed-season markers reflect that profile's viewing.
- Sized season pills to exact whole-pill pages and aligned arrow navigation to those page boundaries so no pill is partially shown.

### Documentation and website

- Updated the README and promotional feature copy with completed-season checks and whole-pill season paging.
- Updated the website release card for the new beta.

## 1.1.2-beta.10 - 2026-12-24

> **Beta release.** Backfilled missing IMDb IDs from TMDB so IntroDB lookups run reliably for existing movies and TV shows.

### Metadata and IntroDB

- Requested TMDB external IDs for every movie and TV detail or search response and persisted the normalized IMDb ID for new and existing matches.
- Added a one-time TMDB backfill for matched titles with missing IMDb IDs, including a persisted check timestamp and retry after failed lookups.
- Reset only the IntroDB pass when a missing IMDb ID is discovered, removing stale IntroDB markers and re-queuing the title without discarding valid local marker analysis.
- Added migration coverage for the IMDb backfill state and verification that House S01E01 maps IntroDB's `173000ms` to `181000ms` intro and `2606000ms` to `2654000ms` credits spans.

### Documentation and website

- Documented that TMDB supplies and backfills the IMDb IDs used for IntroDB lookups.

### Web app

- Moved the web season navigation arrows outside the selector strip so season pills can use the full row width without sitting underneath the controls.
- Added a clear 1rem gutter between episode cards and the web scrollbar, with TV keeping its existing hidden-scrollbar spacing.
- Refreshed the web series screenshot to show the updated episode layout.

## 1.1.2-beta.9 - 2026-12-24

> **Beta release.** Accelerated the IntroDB pass with up to five concurrent lookups while keeping local fallback work sequential.

### Playback

- Batched up to five pending movie or episode IntroDB requests per scheduler tick instead of waiting for each lookup to finish before starting the next.
- Kept local chapter, audio, visual, and OCR analysis sequential and queued only unresolved titles.
- Shared one abort signal across the active batch so playback start or shutdown cancels in-flight requests and re-queues their jobs cleanly.
- Updated lookup progress as each parallel request completes while preserving restart and upgrade persistence.

### Documentation and website

- Updated the README, playback guide, and FAQ to document the five-request IntroDB batching behavior.

## 1.1.2-beta.8 - 2026-12-24

> **Beta release.** Split playback marker work into a persisted IntroDB pass followed by local analysis, and preserved completed results across updates and restarts.

### Playback

- Runs IntroDB as a complete initial pass across movies and episodes before any local fallback jobs begin.
- Queues only unresolved movie credits, episode credits, and season intros for chapter, audio, visual, and OCR analysis.
- Stored IntroDB completion separately from local analysis so restarts and future upgrades resume unfinished files instead of starting over.
- Treated compatible local credits and intro results from earlier analyzer versions as valid and migrated their stored versions forward instead of invalidating the whole library on update.

### Background jobs

- Added IntroDB lookup progress and current IntroDB movie or episode activity to Settings → Playback → Background jobs.
- Kept local movie credits, episode credits, and season intro counts visible for the remaining queue.

### Persistence

- Verified the catalog database remains shared across regular staged release updates and survives container replacement through Docker's mounted `/data` volume.
- Added migration coverage that confirms compatible completed marker results survive the IntroDB pass upgrade.

## 1.1.2-beta.7 - 2026-12-24

> **Beta release.** Added IntroDB timestamp lookup, removed the episode-artwork placeholder flash, and made overflowing web episode lists visibly scrollable.

### Playback

- Added anonymous IntroDB segment lookups as the first check before embedded chapters or local audio, visual, and OCR analysis.
- Mapped IntroDB intros and recaps to Skip intro, outros to Skip credits, and movie post-credits scenes to the correct credits stop point. Manual marker overrides remain highest priority.
- Kept local chapter and detection fallbacks for missing submissions, missing IMDb IDs, network failures, and rate limits. IntroDB reads are cached briefly with a short failure backoff.
- Bumped the credits and intro analyzer versions so existing libraries are rechecked during the next background marker pass.

### Artwork

- Calculated the generated episode-still sprite cell from episode duration during the first render, so cached timeline artwork no longer flashes a placeholder first.
- Added a format-neutral sprite endpoint that serves either WebP or JPEG cache files, while confirming the sprite before keeping it visible.
- Preserved generated SVG placeholders for episodes whose artwork is genuinely unavailable.

### Web app

- Added a thin themed scrollbar to overflowing web episode lists. TV mode keeps its scrollbar hidden, and the web indicator appears only when the list can scroll.

### Documentation and website

- Updated the README, playback guide, FAQ, privacy page, promotional copy, release metadata, and web series screenshot for IntroDB, immediate episode artwork, and the visible web scrollbar.

## 1.1.2-beta.6 - 2026-12-24

> **Beta release.** Made poster artwork fill its rounded frame at rest instead of shrinking away from the card edges.

### Artwork

- Removed the `93.5%` rest-state scale from shared web and Android TV poster and episode artwork frames.
- Kept full frame occupancy in every navigation state while preserving the brighter focused state and the uncropped `object-contain` fit.
- Verified against the Dance Moms and Mickey poster cards from the report: a `223.8px` link now renders a `223.8px` artwork frame instead of `209.3px`.

## 1.1.2-beta.5 - 2026-12-24

> **Beta release.** Hardened subtitle timing across native player replacements, HLS offset changes, and manual subtitle delays.

### Subtitles

- Invalidated pending native subtitle applications whenever a new player session, playback epoch, HLS offset, or sync delay replaces the old timeline.
- Added a generation guard so a late asynchronous VTT load from an earlier session cannot overwrite the current subtitle timestamps.
- Added a one-second timing watchdog that reapplies the subtitle overlay when the active session, epoch, HLS offset, track, or sync delay no longer matches what was last sent to ExoPlayer.
- Verified with a forced native HLS restart that cues are shifted from absolute file time onto the replacement player's relative timeline before being sent through the subtitle bridge.
- Canonicalized the managed subtitle cache directory before writing database paths so downloaded and extracted subtitles remain on the durable data volume across release updates.
- Added regression coverage for HLS-relative subtitle replay and durable subtitle cache paths through release-directory symlinks.

## 1.1.2-beta.4 - 2026-12-24

> **Beta release.** Hardened the Android TV seekbar against stale native player snapshots and stream-restart timeline lag.

### TV playback

- Live playback logs showed an HLS restart near the end credits while saved progress advanced ahead of the displayed bar. The seekbar is now repainted from the live native position every 250 ms whenever controls are visible.
- Rejected late `onState` callbacks from an outgoing ExoPlayer by waiting for the replacement player's higher playback epoch and ignoring older epochs.
- Applied pending HLS offset and quality-handoff timeline changes before calculating absolute progress, optimistic-seek clearance, or next-episode prompts.
- Cleared optimistic seek state from the same visible seekbar sync loop so a replacement player cannot leave the playhead pinned to an old target.
- Reset per-play playback paint tracking and added regression coverage for out-of-order native epochs and visible progress updates.

## 1.1.2-beta.3 - 2026-12-24

> **Beta release.** Made Skip intro and Skip credits first-class remote actions on TV and auto-selected them when playback chrome is hidden.

### TV playback

- Added the TV focus ring to Skip intro and Skip credits buttons and routed Select/OK through the same action click path as transport controls.
- Automatically focused an appearing skip action when the seek bar was hidden, without stealing focus while playback controls were visible.
- Added a predictable D-pad path from transport controls up to the seek bar and then to a visible skip action, with Down returning through the seek bar to the transport row.
- Kept Skip credits and the next-episode card navigable in both directions at end credits, with Play now remaining the fallback focus when no skip action is present.

## 1.1.2-beta.2 - 2026-12-23

> **Beta release.** Added a proper favicon and removed stale cached or deleted profile-image URL 404s.

### Web app

- Added a multi-resolution `16x16`, `32x32`, and `48x48` `favicon.ico` generated from the MEDIA! icon.
- Declared base-path-aware favicon, SVG, PNG, and Apple touch icon metadata so browsers request `/reel/favicon.ico` instead of a missing origin-root favicon.
- Stopped the service worker from caching profile lists, settings activity, and profile-avatar image URLs, preventing stale deleted avatar paths from being replayed during navigation.

### Server

- Reconciled profile records on startup and profile-list requests so references to missing avatar files are cleared instead of emitted to clients as guaranteed 404 URLs.
- Added regression coverage for missing profile pictures and service-worker bypass behavior.

## 1.1.2-beta.1 - 2026-12-23

> **Beta release.** Stopped HLS remux sessions after playback closes while protecting quick returns and resumed playback.

### Playback

- Scheduled closed-player HLS sessions to stop after a short three-second grace period instead of leaving active remuxes running or killing them immediately.
- Canceled a pending stop when a player requested the same playlist again, so returning within the grace period keeps the existing session. Returning later starts a fresh remux at the saved position.
- Kept back-forward cache pages from stopping playback on `pagehide`, while normal tab closes send a keepalive stop request.
- Added regression coverage for delayed close stops, playlist reclamation, replacement sessions, and stop requests sent from page unload.

## 1.1.1 - 2026-12-23

MEDIA! 1.1.1 is the latest stable release. It brings the complete 1.1.1 beta line into the default stable channel, adding local intro and credits skipping, redesigned Studio settings, sharper artwork, security hardening, and playback and update reliability fixes.

### Playback and markers

- Added low-priority background detection for TV intros and movie credits, with per-season intro matching, multi-episode consensus, adaptive scan ranges, and OCR fallback for Previously On recaps.
- Used embedded Intro, Opening Credits, End Credits, and Credits chapters ahead of inferred markers, and preserved manual marker overrides.
- Added Playback sessions with Playing and Paused states, profile ownership, watch percentage, time left, last heartbeat, and explicit Transcoding, Remuxing, and Not transcoding labels. Only Owner and Adult profiles can open the combined view.
- Added Background jobs progress for movie credits, episode credits, season intros, and timeline preview sprites, including current title, stage, and completed totals.
- Highlighted intro and credits regions on web and TV seek bars and moved the themed Skip intro and Skip credits controls to the bottom right. Skip intro fades after 25% of playback while Skip credits stays available.
- Opened the next episode prompt when end credits begin while protecting detected post-credits scenes.
- Fixed HLS master playlist responses, guarded invalid stop requests, corrected service-worker response fallbacks, and made the loaded seekbar range use actual browser-buffered media so short buffers remain visible.

### Notifications and interface

- Replaced the Home TMDB banner and update button with an Up next signal that opens a card stack for persistent update alerts and dismissible setup tasks.
- Removed the redundant Settings status pill.
- Removed the edge fade from desktop Home shelves while keeping arrow navigation, and kept catalog carousels paging in whole cards without partial images.
- Refined profile picker focus and PIN trapping, added arrow-driven web season navigation, aligned episode row thumbnails, removed extra profile picker controls, and made generated episode thumbnails use the correct timeline sprite frame.
- Preserved the desktop web content width across releases and kept profile picker transitions free of page flashes.

### Settings Studio

- Reorganized web Settings into Libraries, Playback, Connections, and System tabs with individual URLs, preserved legacy deep links, browser history, jump navigation, keyboard navigation, and responsive tab scrolling.
- Removed the Household tab and added a Profiles shortcut in the Settings header on every tab.
- Stacked Playback settings in one full-width column and combined watch activity with encoder sessions.
- Kept every setting visible and mounted across tab switches so unsaved drafts survive navigation, and fixed the sticky tab bar and jump spacing while scrolling.
- Made the beta update toggle apply immediately on the first click.

### Artwork

- Kept full poster images visible in rounded, borderless frames and filled Continue Watching cards edge to edge with landscape stills.
- Requested larger cached web and TV artwork on 4K and high-density displays, including original-resolution Home hero art.
- Restored episode thumbnails with generated timeline-sprite fallbacks and kept SVG placeholders visible until the real image is ready.

### Security and networking

- Hardened subtitle, search, download, delete, streaming, Cast, AirPlay, profile, pairing, and update routes with ownership checks, short-lived media tokens, stricter input validation, and origin checks.
- Added cross-site write protection, CSP framing restrictions, frame denial, MIME sniffing protection, referrer and permissions policies, HSTS over HTTPS, secure cookies, login JSON cleanup, PIN rate limits, and private authenticated media caching.
- Removed compressed offline downloads and their server, client, service-worker, navigation, and settings code. Direct original-video downloads remain available on phones, tablets, and desktop.
- Changed the default port for new installs from 8096 to 1818 while preserving explicitly configured existing ports.
- Fixed authenticated playback writes behind reverse proxies and completed the remaining MEDIA naming cleanup across environment variables, runtime files, Android TV identifiers, and reverse-proxy examples.

### Updates and reliability

- Moved update checks to the cached projectmedia.app feed, refreshed from GitHub every five minutes, to avoid direct GitHub rate limits.
- Fixed blue/green failover so staged releases stay active, transient web timeouts retry health checks, and failed promotions remain visible with copyable error reasons and recent log lines.
- Persisted uploaded profile pictures in the durable data directory across restarts and updates.
- Kept Node.js 20 compatibility for server upgrades and Docker images.

### Documentation and website

- Updated the README, playback, Docker, reverse-proxy, upgrade, security, and Android TV guides, plus the promotional site feature copy, FAQ, release cards, structured metadata, and screenshots for the 1.1.1 release.
- Updated the stable release fallback to report MEDIA! 1.1.1 and refreshed the web Settings screenshot with the removed status pill.

### Installing or upgrading

- **Docker:** Use `ghcr.io/gabenunez/media:latest`, or pin `ghcr.io/gabenunez/media:v1.1.1` for reproducible deploys.
- **Docker updates:** Run `docker compose pull && docker compose up -d`. Config, catalog data, profile pictures, and settings remain in the mounted volumes.
- **Linux and source installs:** Run `./update.sh` or use **Settings -> System -> Updates**. Updates stage beside the running server and keep the previous release available for rollback and automatic failover.
- **Beta releases:** Enable **Beta releases** in **Settings -> System -> Updates** to include prerelease builds.

## 1.1.1-beta.23 - 2026-12-23

> **Beta release.** Fixed the playback seek bar so it shows how much media is actually loaded.

### Playback

- Stored the web scrubber's loaded range from `video.buffered` instead of stretching it to the growing HLS playlist or seekable edge.
- Kept freshly loaded short buffers visible past the playhead thumb so the bar no longer looks empty while a stream is waiting to play.
- Added regression coverage for HLS seekable ranges that extend well beyond the media buffered in the browser.

## 1.1.1-beta.22 - 2026-12-23

> **Beta release.** Restored the HLS master playlist response body so video playback can start.

### Playback

- Restored `reply.send(rewritten)` in the HLS master playlist route after header hardening had accidentally dropped the response body.
- Kept the private no-store cache policy, CORS headers, ETag handling, and rewritten segment URLs.
- Added a route-level regression test that verifies the master playlist returns non-empty `#EXTM3U` content and rewritten segment URIs.

## 1.1.1-beta.21 - 2026-12-23

> **Beta release.** Prevented service-worker fetch handlers from resolving to a non-Response value.

### Offline app shell

- Changed the stale-while-revalidate fallback to return a valid offline Response when the network aborts and no cached copy exists.
- Caught network failures in the cache-first path so static asset requests also resolve to a Response.
- Removed the uncaught `Failed to convert value to 'Response'` service-worker rejection during watch-page navigation.

## 1.1.1-beta.20 - 2026-12-23

> **Beta release.** Fixed invalid stream stop requests, service-worker navigation failures, and prefixed the Apple touch icon.

### Playback

- Guarded desktop and Android TV watch-page cleanup effects so an invalid numeric file ID cannot call the stop endpoint during hydration.
- Made `api.stopStream` a no-op for non-positive or non-integer file IDs, preventing `/api/stream/NaN/stop` 400 responses.

### Offline app shell

- Made service-worker cache initialization and writes non-fatal so cache quota or storage failures cannot reject a watch-page `FetchEvent`.
- Kept navigation on the network fallback even when the Cache API cannot open.

### Icons

- Replaced the unprefixed generated Apple icon route with an explicit static touch icon that honors reverse-proxy public prefixes such as `/reel`.

## 1.1.1-beta.19 - 2026-12-23

> **Beta release.** Fixed playback writes behind reverse proxies and made failed upgrades report copyable reasons.

### Playback

- Trusted browser-controlled `Sec-Fetch-Site: same-origin` metadata in the cross-site write guard so playback progress, presence, and stream activity keep working when Apache or nginx rewrites the upstream Host header.
- Kept cross-site and same-site browser writes blocked, with the Origin and forwarded Host comparison as the fallback when Fetch Metadata is unavailable.

### Updates

- Persisted failed update progress after the updater exits instead of clearing the error when the lock is released.
- Captured the candidate slot error block and recent build log lines in the saved failure reason.
- Added a dedicated Error reason panel, Copy error button, and Dismiss control to the update dialog and Settings.
- Stopped the web client from reloading and hiding a failed update as if it had completed.

### Documentation

- Documented copyable upgrade failure reasons in README, upgrade guide, and website FAQ.

## 1.1.1-beta.18 - 2026-12-23

> **Beta release.** Restores Node.js 20 compatibility for server upgrades.

### Compatibility

- Pinned `content-disposition` to its CommonJS 2.0.1 release so the hardened `@fastify/static@11` server loads under Node.js 20.
- Kept Node.js 20 support in package metadata, Docker images, the Linux VPS installer, README, and website build instructions.
- Fixed candidate API startup failures on hosts that ship Node.js 20.18 instead of requiring a provider-wide runtime upgrade.

## 1.1.1-beta.17 - 2026-12-23

> **Beta release.** Filled Continue Watching cards and removed the remaining legacy project naming.

### Continue Watching

- Switched Continue Watching grid artwork to cover fit so landscape episode stills fill their portrait cards instead of leaving bars.
- Kept the default uncropped poster fit on every other poster surface.

### Branding and cleanup

- Replaced legacy environment variables with `MEDIA_UPDATE_PROGRESS`, `MEDIA_DB_PATH`, `MEDIA_PORT`, `MEDIA_SOURCE_DIR`, and related MEDIA names.
- Renamed runtime files and templates to `media.db`, `media.log`, `media.pid`, `media.service`, and `com.media.server.plist`.
- Standardized Android TV on the `MediaAndroid` bridge, `MediaAndroidTV` user agent token, and `media_session` cookie.
- Updated reverse proxy examples to `/media-app` and renamed Plex preview fields to `mediaMovieFiles` and `mediaEpisodes`.
- Added generic discovery for existing config directories, startup scripts, systemd services, and a single existing SQLite database so upgrades preserve local state.
- Updated deployment docs, developer rules, changelog history, and tests so tracked project files no longer reference the original project name.

### Documentation

- Updated README and website feature copy for filled Continue Watching artwork and MEDIA naming.

## 1.1.1-beta.16 - 2026-12-23

> **Beta release.** Poster cards now fill their full rounded frames without inset borders.

### Artwork

- Removed the 1px inset wrapper, inner corner radius, and shadow ring from poster cards so artwork fills the card area.
- Kept `object-contain` so the full poster image remains visible while the outer rounded corners clip slightly.
- Applied the shared fix to web, mobile, and Android TV catalog cards.

### Documentation

- Updated README and website feature copy for borderless, full-frame poster cards.

## 1.1.1-beta.15 - 2026-12-23

> **Beta release.** Hardened web, server, and Android TV security, removed compressed offline downloads, and changed the default port to 1818.

### Security

- Added strict profile access checks to subtitle, search, download, and delete routes, and replaced client-supplied provider URLs with short-lived server-issued download tokens.
- Bound Cast and AirPlay tokens to the exact media file, type, and subtitle, and blocked cast tokens from control routes.
- Added file, media type, quality, cache key, and watch progress validation across streaming APIs.
- Removed wildcard CORS from management APIs while keeping credential-free CORS for media playback, subtitles, and artwork.
- Added cross-site write blocking, CSP framing restrictions, frame denial, MIME sniffing protection, referrer and permissions policies, HSTS over HTTPS, and private caching for authenticated media.
- Marked session cookies Secure over HTTPS, removed browser session tokens from login JSON, enforced eight-character passwords, rate limited profile PIN guessing, and restricted sensitive config and session secret files to mode 0600.
- Sanitized forwarded headers in the public gateway so direct clients cannot bypass login or PIN rate limits.
- Redacted Cast and API credentials from request logs.
- Restricted Android native playback and subtitle requests to the configured server origin, disabled WebView file access, and hardened pairing requests.
- Upgraded static-file and build dependencies and resolved all reported npm advisories.

### Downloads

- Removed compressed offline downloads, including server encoding jobs, client storage, the downloads page, navigation entry, player controls, Settings section, service worker routes, shared encode planning, and related documentation.
- Kept direct original-video downloads on phones, tablets, and desktop.

### Networking

- Changed the default MEDIA! port from 8096 to 1818 across new configs, Docker, installers, deployment scripts, website documentation, and Android TV pairing.
- Existing `config.yaml` port settings remain unchanged.

### Build

- Ordered web builds after the server build so catalog prerendering can reliably reach the built API.

### Documentation

- Updated README, playback, Docker, upgrade, reverse proxy, installer, and website documentation for the security changes, offline removal, and new default port.

## 1.1.1-beta.14 - 2026-12-23

> **Beta release.** Kept paused playback visible on open devices and fixed the Settings bar while scrolling.

### Playback sessions

- Added explicit Playing and Paused states with separate counts for open playback across profiles.
- Included paused playback that remains open on a browser or Android TV device, even when its saved progress is older than 30 seconds or has not been saved yet.
- Added short-lived device heartbeats from web and TV watch pages, with immediate cleanup when a page closes and automatic expiry after two minutes if a device disappears.
- Kept profile ownership and media access checks on device presence updates.

### Settings

- Positioned the sticky Settings tab bar directly below the responsive desktop and mobile header so its top edge no longer slides behind the navbar.
- Updated Jump to setting scroll spacing so the selected section clears the pinned navigation on every viewport size.

### Documentation

- Updated README, playback guide, and website FAQ for Playing and Paused session tracking and open-device presence.

## 1.1.1-beta.13 - 2026-12-23

> **Beta release.** Limited Playback sessions to playback that is actively updating.

### Playback activity

- Filtered Playback sessions to watch progress updated within the last 30 seconds so stale Continue Watching entries no longer appear as active playback.
- Kept standalone active transcode and remux rows visible, and relabeled the watching list and counters around active playback.
- Preserved older Continue Watching entries on Home and across catalog views.

### Documentation

- Updated README, playback guide, and website FAQ to describe the 30-second active playback window.

## 1.1.1-beta.12 - 2026-12-23

> **Beta release.** Fixed release failover so updates keep the new staged build instead of rolling back to stale root artifacts.

### Updates

- Made runtime health checks retry a transient web timeout before treating the active slot as unhealthy.
- Preferred healthy staged releases over the synced root checkout during failover so old compiled artifacts cannot silently replace a new build.
- Restored the 80rem web content max width by keeping the current web build active through updates.
- Preserved profile pictures in the durable `profile-avatars` directory, with legacy cache compatibility restored on the live server.

### Documentation

- Documented the staged-release failover behavior in the upgrade guide.

## 1.1.1-beta.11 - 2026-12-23

> **Beta release.** Streamlined Settings, combined playback activity, and kept 4K artwork and carousels crisp.

### Settings

- Removed the Household tab and `/settings/household/` route, and added a Profiles link to the Settings header on every tab.
- Added direct URLs for Libraries, Playback, Connections, and System settings while preserving legacy hash deep links and browser Back and Forward behavior.
- Stacked every Playback setting into one full-width column.

### Playback activity

- Combined current watch progress with playback sessions, including the profile when profiles exist, watch percentage, time left, last activity, and recent encoder sessions.
- Added explicit Transcoding, Remuxing · not transcoding, and Not transcoding labels, with active encoder details and existing Stop controls.
- Restricted the combined watch and encoding view to Owner and Adult profiles.

### Artwork and carousels

- Upgraded web poster requests to the 780 px cache tier on 4K and high-density displays, with original hero artwork on 4K displays and lighter sources preserved for ordinary 1080p screens.
- Refined 4K poster request sizing on TV catalog rows and episode stills so cards stay sharp when scaled.
- Kept carousel gutters outside the scroll viewport, resized cards to complete rows, added mandatory card snapping, and changed arrows to page by exact visible-card counts so partial cards never appear.

### Documentation

- Refreshed the web Settings screenshot and updated README, playback guide, and website copy for Settings, combined playback activity, 4K artwork, and whole-card carousels.

## 1.1.1-beta.10 - 2026-12-23

> **Beta release.** Redesigned web Settings as focused Studio tabs and made poster artwork fit cleanly without cropping.

### Settings Studio

- Reorganized `/settings` into Libraries, Playback, Connections, Household, and System tabs.
- Mapped all existing settings into the new tabs, removed accordion behavior, and kept every setting visible and mounted so drafts survive tab switches.
- Added a working Jump to setting picker, keyboard tab navigation, responsive mobile tab scrolling, and a Studio-matched loading skeleton.
- Updated contextual links from notifications, onboarding, and empty states to open the correct Studio tab or section, including legacy `#api-keys` deep links.
- Updated README, website, Docker, playback, reverse proxy, and Plex instructions to use the new navigation paths.

### Poster artwork

- Switched poster images to `object-contain` so the complete image stays visible inside each card.
- Added rounded clipping to the artwork frame and inherited image radius so artwork and progress bars stay inside the card corners across browsers.

### Documentation

- Refreshed the web settings screenshot and feature copy for Settings Studio and uncropped poster artwork.

## 1.1.1-beta.9 - 2026-12-23

> **Beta release.** Faded late Skip intro prompts after 25% playback while keeping Skip credits available.

### Playback

- Faded the Skip intro prompt after 25% of the title has played instead of leaving a late intro marker over the video.
- Made faded intro prompts inert and unfocusable on web and TV while Skip credits stays fully available.

### Documentation

- Documented the Skip intro fade behavior in the README, playback guide, and website FAQ.

## 1.1.1-beta.8 - 2026-12-23

> **Beta release.** Kept desktop Home shelf artwork unobscured while the arrows show there are more titles.

### Desktop Home

- Removed the right-edge fade from Continue Watching, Fresh from your library, Favorites, and Browse shelves on desktop.
- Kept arrow controls for horizontal navigation and preserved the edge fade on other catalog pages.

### Documentation

- Updated the README web experience description for full-artwork Home shelves and arrow navigation.

## 1.1.1-beta.7 - 2026-12-23

> **Beta release.** Refined profile picker focus behavior and added easier season navigation on web.

### Profiles

- Removed the extra Close button and TV instruction footer from the profile picker.
- Switched TV profile cards to grid-aware D-pad movement and trapped focus inside the picker.
- Kept focus inside the PIN dialog and made covered profile controls inert while it is open.

### Web library

- Added Previous and Next controls when a season list overflows and supports Left, Right, Home, and End keyboard navigation across seasons.
- Limited episode row highlighting to the hovered row or the control receiving keyboard focus so idle rows stay borderless.

### Documentation

- Updated the README and website profile copy for focused switching and documented browser season navigation.

## 1.1.1-beta.6 - 2026-12-23

> **Beta release.** Reworked intro detection for variable cold opens and added OCR detection for Previously On recaps.

### Intro detection

- Replaced the single reference-episode matcher with a consensus across several representative episodes per season.
- Switched to 0.25-second overlapping audio features with smoothing for reliable sub-second alignment.
- Added sliding core matching and per-episode boundary growth so different cold-open lengths and intro durations are handled.
- Added an adaptive scan that checks the opening 15% of each episode first, up to 8 minutes, then widens to 30%, up to 15 minutes, for episodes that did not match.
- Bumped the intro analyzer version so existing TV seasons reanalyze automatically.

### Recap detection

- Added an OCR fallback for recap-style shows whose clips change every episode, recognizing Previously On and Coming up lower-thirds in the opening 90 seconds and treating the pre-roll as the intro.
- Added Tesseract to the Docker runtime image. Source installs skip the recap fallback when Tesseract is not available.
- Limited movie credits inference to the final 10% of the file, capped at 15 minutes.

### Documentation

- Updated the playback guide, README, and website FAQ for the improved intro matching and recap detection behavior.

## 1.1.1-beta.5 - 2026-12-22

> **Beta release.** Added a live background jobs dashboard to Settings and moved the skip prompt into a themed bottom-right control.

### Background jobs

- Added **Settings → Background jobs** with live progress for movie credits, episode credits, season intros, and timeline preview sprites.
- Shows the title and stage currently being processed, completed and total counts, and whether work is waiting for playback or another job.
- Added a no-store `/api/background-jobs` endpoint that reports marker and preview backlog progress without caching.
- Added per-frame progress while timeline preview sprites are generated.

### Playback controls

- Moved Skip intro and Skip credits to the bottom-right of the player with a compact dark-glass style, an accent icon for intros, and primary-tone styling for credits.
- Lifted the skip control above the player chrome while controls are visible and moved it beside the next episode card during credits.
- Restricted hover styling to devices that support hover so touch devices no longer keep a bright state after tapping.

### Documentation

- Updated the README, playback guide, and website FAQ for the background jobs dashboard and updated skip controls.

## 1.1.1-beta.4 - 2026-12-22

> **Beta release.** Restored generated episode thumbnails in the timeline and made the beta update toggle apply on the first click.

### Episode artwork

- Corrected timeline sprite crop offsets so generated episode thumbnails show the right frame instead of blank blocks.
- Kept the generated SVG placeholder visible until the sprite frame is ready.

### Updates

- Prevented the service worker and HTTP cache from serving stale update check and progress responses, so the beta toggle reflects the change immediately.
- Discarded stale in-flight update checks after a preference change and removed the duplicate refresh on the settings page.

## 1.1.1-beta.3 - 2026-12-22

> **Beta release.** Fixed background credits analysis, made profile icons immediate, moved update checks behind the website cache, and tightened episode row spacing.

### Credits and intros

- Kept hybrid movie credits inference while episodes use embedded credits chapters immediately, including on the first playback response.
- Added keyframe-only visual sampling for movie credits with held-frame motion normalization and a full-decode fallback for sparse keyframes.
- Split episode credits and season intro analysis into independent stages with migration `0019_episode_intro_markers.sql`.
- Gave requested marker work turns between thumbnail jobs and prioritized queued requests so the background worker cannot be starved by a large thumbnail backlog.
- Added marker priority merging so manual overrides win over chapters, which win over inferred markers.

### Profiles and playback

- Removed the full shell remount during profile switches, eliminating the page flash and keeping navigation persistent.
- Preloaded profile pictures before revealing the app, switching profiles, or replacing an uploaded avatar. Avatars now request immediately with high priority.
- Reduced the left inset on episode rows so thumbnails align with the row's tight vertical spacing.

### Updates and website

- Pointed server update checks at `https://www.projectmedia.app/api/update-feed/` instead of calling GitHub directly.
- Added the versioned update feed to the website with five-minute revalidation and shared GitHub release caching, plus optional authenticated GitHub requests.
- Updated updater wording, upgrade documentation, privacy disclosures, and the website FAQ for the cached feed.

## 1.1.1-beta.2 - 2026-12-22

> **Beta release.** Added local intro and credits detection, skip controls, timeline markers, and earlier next episode prompts.

### Playback markers

- Added a low-priority background analyzer that learns intros independently per TV season, so shows that change theme music between seasons keep separate matches.
- Added local credits detection using motion, picture, and audio changes near the end of movies and episodes. Quiet mid-episode scenes with story still remaining are ignored.
- Gave embedded Intro, Opening Credits, End Credits, and Credits chapters priority over inferred markers.
- Highlighted detected intro and credits regions directly on the web, mobile web, and Android TV seek bars.
- Added Skip intro and Skip credits controls while playback is inside a detected region, with TV focus handling that returns safely to playback controls.
- Opened the next episode card as soon as regular end credits begin instead of waiting for the final fifteen seconds. Detected post-credits scenes remain protected.
- Paused background analysis during playback and thumbnail work, kept memory use bounded with compact audio and visual features, and preserved manual marker overrides.
- Added SQLite migration `0018_playback_markers.sql` for persisted markers and analysis state.

### Documentation and website

- Documented intro and credits detection in the README, playback guide, and website FAQ.
- Updated the website playback highlight to mention skipping detected intros and credits.

## 1.1.1-beta.1 - 2026-12-22

> **Beta release.** Added the Up next notification stack and aligned app branding.

### Notifications

- Replaced the Home TMDB banner and bright header Update button with a compact dot-and-count signal pill that appears only when setup or update tasks need attention.
- Opened the signal pill into an Up next card stack with a persistent update card, release actions, and a separate setup card.
- Kept update tasks visible until the update is resolved, while setup tasks can be dismissed and stay dismissed across reloads.
- Refreshed notification tasks immediately after metadata settings change and preserved the in-progress update control while an upgrade is running.

### Branding

- Matched the full desktop wordmark to the compact system-font M! mark and kept the compact mark at phone widths.
- Applied the shared wordmark and icon treatment to the login gate, Android TV sidebar, and first-run welcome tile.
- Removed the obsolete MediaBang helper.

### Documentation and website

- Documented the Up next notification stack in the README and website FAQ.
- Updated the website highlight copy for task notifications.

## 1.1.0 - 2026-12-22

MEDIA! 1.1 is the latest stable release. It brings the complete 1.0.3 beta line into the default stable channel, adding household profiles, Docker-aware guided onboarding, casting improvements, generated fallback artwork, and stronger update recovery.

### Profiles and household controls

- Added Owner, Adult, and Kids profiles with separate watch progress, favorites, watched history, and Continue Watching across web and Android TV.
- Added optional PIN checks, owner-controlled adult permissions, Kids maturity limits, hiding unrated titles, and per-profile title exclusions without removing anything from the library.
- Added custom profile pictures with client-side crop and zoom, lossless uploads, immediate updates across the app, and persistent storage in the data directory across restarts and updates.
- Added a dedicated Profiles page, profile chooser, and Settings shortcut so switching or editing profiles no longer requires a refresh.

### Guided onboarding and Docker

- Added a full-screen Welcome to MEDIA transition, centered reversible setup cards, Back navigation that keeps drafts, validation that disables incomplete actions, and a full-width ready celebration with reduced-motion support.
- Added multi-folder library setup with Movies, TV Shows, or custom library names, duplicate path protection, and Docker shared-folder shortcuts in onboarding, Browse, Media Libraries, Decks, and download alias pickers.
- Added an optional API keys step for TMDB, fanart.tv, OpenSubtitles, and Wyzie with provider validation before keys are saved. Playback and setup still work without any API keys.
- Moved the TMDB notice directly below the navigation bar, made it dismissible on desktop and mobile, and removed the phone installation callout.

### Artwork and interface

- Added lightweight inline SVG fallback artwork for missing or failed posters, backdrops, episode stills, search results, profile titles, and countdown previews, loaded only when needed.
- Added episode thumbnail fallback from cached timeline sprites when external still artwork is unavailable.
- Expanded and centered the desktop Home backdrop, capped desktop typography, contained shelf rows, added overflow edge fades, and hid native shelf scrollbars.
- Refined web episode actions, moved direct downloads onto movie and series pages, improved TV series episode layout, and refreshed the Android TV vector launcher icons.

### Playback, casting, and downloads

- Added guarded Chromecast controls with reliable HTTPS media loading, subtitles, resume position, explicit connection and no-device states, and a mobile watch layout that keeps cast controls inside the viewport.
- Added native AirPlay controls on supported Safari and WebKit devices with signed, short-lived media URLs so authenticated playback works on AirPlay receivers.
- Kept original direct downloads on phones and desktop and compressed offline saving on Android.

### Reliability and updates

- Rebuilt source and Linux updates around staged blue/green releases with a stable gateway, release-aware health checks, SQLite backups, migration preflight, active stream draining, atomic promotion, rollback, and automatic failover.
- Added runtime and slot supervisors that recover unhealthy or crashed releases and clean up orphaned child processes.
- Fixed authenticated reverse-proxy rewrites over HTTPS, preserved forwarded public origins, and improved proxy compatibility for Cast and update flows.

### Documentation and website

- Updated the README, Docker and reverse-proxy guides, upgrade documentation, Android TV quality checklist, Play Store listing assets, privacy disclosures, setup copy, FAQ answers, and promotional site release visuals.
- Updated the stable site metadata and release fallback to report MEDIA! 1.1.0 as the latest stable release.

### Installing or upgrading

- **Docker:** Use `ghcr.io/gabenunez/media:latest`, or pin `ghcr.io/gabenunez/media:v1.1.0` for reproducible deploys.
- **Docker updates:** Run `docker compose pull && docker compose up -d`. Config, catalog data, profile pictures, and settings remain in the mounted volumes.
- **Linux and source installs:** Run `./update.sh` or use **Settings → Updates**. Updates stage beside the running server and keep the previous release available for rollback and automatic failover.

## 1.0.3-beta.37 - 2026-12-22

> **Beta release.** Made the TMDB notice on Home dismissible.

### Home

- Added a close button to the TMDB key notice on desktop and mobile.
- Remembered the dismissal in browser storage so the notice stays hidden across reloads.
- Kept the notice hidden on Android TV and whenever a TMDB key is already configured.

## 1.0.3-beta.36 - 2026-12-22

> **Beta release.** Refined the generated fallback artwork to match the shared Home reference.

### Artwork

- Matched the hero grid density, translucent panel, and softly shaded pale orb to the reference.
- Rebuilt the card artwork with stronger orange, lime, teal, and moss palettes, bold concentric rings, large planets, and sweeping stems.
- Kept the lightweight inline SVG renderer lazily loaded and improved its tall-page framing.

## 1.0.3-beta.35 - 2026-12-22

> **Beta release.** Added generated fallback artwork and cleaned up the Home notice area.

### Artwork

- Added inline SVG placeholders for missing or failed posters, backdrops, episode stills, search results, profile titles, and countdown previews.
- Seeded artwork by title or episode so cards vary while matching the dark Home hero treatment.
- Lazy-loaded the placeholder renderer so pages with real artwork do not download it until a fallback appears.

### Home

- Removed the phone installation callout and its unused install-offer helpers.
- Moved the optional TMDB key notice into the full-width strip directly below the navigation bar.

## 1.0.3-beta.34 - 2026-12-22

> **Beta release.** Expanded the final ready celebration to the full width of the setup card.

### Onboarding

- Made the ready step a full-width finale card with the "You're ready to go!" heading, large poster artwork, stronger glow, and confetti across the full card.
- Moved the first title and "Go to your library" action into a full-width footer while keeping Back at the top-left.
- Kept the fade into the library, reduced-motion behavior, and zero-overflow layout on desktop and mobile.
- Updated README and site copy for the full-width ready card.

## 1.0.3-beta.33 - 2026-12-22

> **Beta release.** Added a final setup celebration and verified the no-key and key-added library flows.

### Onboarding

- Updated the final setup step with a "You're ready to go!" heading, a stronger ready glow, and a compact CSS-only confetti burst.
- Replaced the final title and Home actions with a single "Go to your library" action that fades the setup card out and the library in.
- Disabled confetti and used a short opacity fade when reduced motion is enabled.
- Updated README, Docker docs, and site setup copy for the ready screen.

### Verification

- Verified the no-key path on the live demo: Home, movie and TV title pages, stream info, and direct playback work without any API keys, using filename-derived titles and no artwork.
- Added an integration test that adds a valid TMDB key through the settings endpoint, confirms the key is used for TMDB search and detail requests, and verifies the library item is enriched with TMDB and IMDb IDs, overview, genres, rating, content rating, poster, and backdrop.

## 1.0.3-beta.32 - 2026-12-22

> **Beta release.** Added an optional API key onboarding step and moved Back into the remaining setup headers.

### Onboarding

- Added a dedicated optional API keys step before Now Showing, with fields for TMDB, OpenSubtitles, Wyzie, and fanart.tv plus provider links.
- API keys are tested with each provider before saving; rejected or unreachable keys show an error and are not written to config.
- Moved Back into the top-left header for the Scan and Now Showing steps so primary actions stay together.
- Renumbered Now Showing to step 05 and removed its collapsed extras section now that API keys have their own step.

### API keys

- Added server-side validation for TMDB, fanart.tv, OpenSubtitles, and Wyzie before settings endpoints save keys.

## 1.0.3-beta.31 — 2026-12-22

> **Beta release.** Added multi-folder library onboarding and fixed the clipped A edge in the welcome wordmark.

### Onboarding

- Rebuilt library setup around one or more folder cards, each with its own folder path, Movies or TV Shows scan type, and free-form library name.
- Selecting Docker shared folders now adds them as separate libraries; custom folders can be added at any path and named anything, such as Anime or Home Videos.
- Updated the primary action to add all selected libraries, preserved folder drafts across Back navigation, blocked duplicate folder paths, and updated existing libraries instead of duplicating them.
- Moved Back into the library step header to match profile setup.
- Added paint room around the gradient MEDIA wordmark so the right edge of the A is no longer clipped before the lime exclamation point, and restored a small gap between them.

## 1.0.3-beta.30 — 2026-12-22

> **Beta release.** Moved onboarding Back navigation into the profile step header.

### Onboarding

- Moved the profile step’s Back control to the top-left of the setup card, opposite the step label.
- Kept Create profile / Continue and Skip for now together in the bottom action row.

## 1.0.3-beta.29 — 2026-12-22

> **Beta release.** Aligned the welcome screen logo with the Android TV brand mark and eliminated the transition scrollbar.

### Onboarding

- Replaced the cyan welcome tile with the Android TV launcher mark: dark surface, geometric cyan M, and lime exclamation point.
- Matched the welcome wordmark to the Android TV splash and banner with a lime exclamation accent and soft mint-white subtitle.
- Clipped the full-screen welcome exit animation to the viewport so continuing into setup never flashes horizontal or vertical scrollbars.
- Verified the welcome screen still loads without the Home skeleton on desktop and mobile.

## 1.0.3-beta.28 — 2026-12-22

> **Beta release.** Removed the remaining first-load Home skeleton flash before onboarding.

### Onboarding

- Loaded the welcome screen eagerly with Home so slow first-load chunk downloads cannot suspend into the Home loading skeleton.
- Added regression coverage that keeps the welcome screen out of a lazy loading boundary.

## 1.0.3-beta.27 — 2026-12-22

> **Beta release.** Added reversible onboarding, removed the first-load skeleton flash, and fixed HTTPS proxy authentication rewrites.

### Onboarding

- Added Back navigation across Profiles, Library, Scan, and Ready setup stages without losing profile or library drafts.
- Preserved profile color, picture choices, library type, path, and name when moving backward and forward through setup.
- Reused the existing profile and library when returning to earlier steps instead of creating duplicates.
- Disabled forward actions while required fields were missing, paths were checking or invalid, or saves were in progress.
- Removed the Home loading skeleton from fresh first-run loads so the welcome screen appears directly.

### Reverse proxy

- Forced internal loopback auth rewrites to HTTP even when the browser connected through public HTTPS, preventing 500 responses.
- Preserved the forwarded public origin for login and legacy-route redirects.
- Added regression coverage for HTTPS proxy rewrites and public-host redirects.

## 1.0.3-beta.26 — 2026-12-22

> **Beta release.** Expanded Docker guidance across Settings and Browse and refined first-run layout.

### Onboarding

- Made the welcome transition fill the full viewport edge to edge.
- Centered every remaining setup card vertically and horizontally on desktop and mobile.
- Simplified the library step copy.

### Docker

- Opened Browse at the shared parent folder and pinned detected Docker folders as immediate shortcuts, avoiding the container `/root` shortcut.
- Added a persistent Docker panel under **Settings → Media Libraries** with shared-folder shortcuts that prefill new libraries.
- Made **Settings → Updates** always show the Docker pull and recreate command for container installs.
- Applied shared Docker folder shortcuts to Deck and download-alias folder pickers as well.
- Updated README, Docker docs, installation guidance, and site FAQ content.

## 1.0.3-beta.25 — 2026-12-22

> **Beta release.** Added guided onboarding and Docker-aware library setup.

### Onboarding

- Added a click-to-continue “Welcome to MEDIA!” transition before first-run profile setup, with a cinematic exit into the setup card.
- Kept the welcome screen minimal and preserved reduced-motion behavior.
- Hid the global app header across the welcome and setup stages so onboarding stays focused.
- Remembered the welcome acknowledgment for the browser session so refreshes during setup go straight to the profile form.
- Locked “Your movie night starts here.” to exactly two intentional lines at desktop and phone widths.

### Docker libraries

- Detected container installs from the official image marker and runtime metadata.
- Listed readable folders already shared under `/media`, `/mnt`, and custom Docker bind mounts as one-click library choices, while excluding app-state volumes.
- Added plain-language volume mapping and `docker compose up -d --force-recreate` guidance when a host drive still needs to be shared.
- Updated README, Docker docs, installation guidance, and site FAQ content for the new setup flow.

## 1.0.3-beta.24 — 2026-12-22

> **Beta release.** Fixed uploaded profile pictures behind a public prefix.

### Web

- Loaded uploaded profile pictures directly through the base-path-aware `/api/images/…` endpoint instead of routing them through Next.js’s image optimizer.
- Preserved direct handling for local blob previews while fixing profile pictures under `/media-app` and other public prefixes.
- Added regression coverage for direct avatar requests and prefixed image URLs.

## 1.0.3-beta.23 — 2026-12-22

> **Beta release.** Kept profile pictures across restarts and tightened mobile Cast controls.

### Profiles

- Stored uploaded profile pictures in the persistent `data/profile-avatars` directory so restart and cache cleanup no longer break them.
- Migrated existing cached profile pictures at startup while keeping their `/api/images/profile-avatar-…` URLs compatible.
- Added regression coverage for restart persistence, cache cleanup, and legacy profile-picture migration.

### Mobile web

- Kept Chromecast controls hidden on phone watch pages until the Cast SDK reports a usable device, and allowed the mobile utility row to wrap instead of crowding its controls.
- Updated README and site FAQ guidance for persistent profile pictures, Cast availability, and backups.

## 1.0.3-beta.22 — 2026-12-22

> **Beta release.** Fixed AirPlay playback on authenticated servers.

### AirPlay

- Included a short-lived, file-scoped signed media token in direct and HLS playback URLs so AirPlay receivers can fetch manifests and segments without the iPhone’s session cookie.
- Explicitly enabled WebKit AirPlay on both active and staging video elements.
- Preserved the token through native HLS segment URLs so AirPlay playback remains authenticated throughout the stream.
- Added regression coverage for signed direct and HLS stream URLs.

## 1.0.3-beta.21 — 2026-12-22

> **Beta release.** Added native AirPlay controls where Safari/WebKit supports them.

### Web and mobile

- Added an AirPlay button to the desktop and mobile watch controls when the active video exposes WebKit’s native AirPlay route picker.
- Opened Safari’s system AirPlay picker directly from the video element and reflected the connected wireless state in the button.
- Reattached route state tracking when the player switches video slots during quality handoff.
- Kept the button hidden on browsers that do not implement Apple’s route-picker API, and placed it in the existing responsive mobile utility row.
- Updated README and site FAQ guidance and added AirPlay capability tests.

## 1.0.3-beta.20 — 2026-12-22

> **Beta release.** Chromecast controls now fit on mobile watch pages.

### Mobile web

- Moved the utility controls onto a second row on phone-width watch pages so Chromecast, Quality, Subtitles, display mode, and Fullscreen remain inside the viewport instead of clipping off the right edge.
- Made the watch-page offline save button icon-only on phones to leave room for Cast and device controls.
- Kept Android Chrome Cast support while continuing to omit the Web Sender button on unsupported iOS Chrome.
- Updated the README and site FAQ to describe Cast-capable Chrome on desktop and Android.

## 1.0.3-beta.19 — 2026-12-22

> **Beta release.** Episodes without external still artwork now get representative frames from their own timeline sprites.

### Web

- Added episode artwork fallback for episodes whose metadata providers do not supply a still image, including the current season of *Dance Moms: A New Era*.
- Chose one stable, varied frame per episode from the middle of its cached timeline sprite, avoiding dark opening frames and end credits.
- Cropped the selected sprite cell directly in the browser, preserving the episode-number placeholder while thumbnails are loading or unavailable.
- Added regression coverage for sprite-grid geometry, deterministic frame selection, and the shared episode-row fallback.

## 1.0.3-beta.18 — 2026-12-22

> **Beta release.** Fixed video pages failing when the Cast SDK had not loaded yet.

### Web

- Made the Cast button derive its connected, connecting, and no-device flags through a guarded helper instead of reading the Cast SDK global during render.
- Restored movie, episode, and other video pages that failed with “Something went wrong” when the browser had not yet created the Cast SDK global.
- Added regression coverage for rendering Cast button state before the SDK exists and for mapping the SDK's device states afterward.

## 1.0.3-beta.17 — 2026-12-22

> **Beta release.** More reliable Chromecast session handling and playback, plus Android TV Play Store readiness documentation.

### Cast

- Load public Chromecast media over HTTPS directly and issue a single `loadMedia` request, avoiding the unreliable HTTP-first fallback behind reverse proxies.
- Send media duration, MPEG-TS HLS format hints, poster artwork, and direct-play resume position in the Cast load request.
- Attach the selected WebVTT subtitle as an active Cast text track so subtitles accompany the stream.
- Handle Cast SDK states explicitly: disable the button while discovery is pending, when no devices are available, or while connecting, instead of starting a session that cannot succeed.
- Distinguish Cast session failures from media-loading failures so connection errors no longer report a misleading stream-URL problem.
- Added regression coverage for Cast load requests, subtitles, resume position, HTTPS URLs, and error classification.

### Android TV and documentation

- Added Play Store listing artwork and copy for the Android TV app, including the 1280×720 TV banner and 1024×500 feature graphic.
- Updated the Android TV quality audit with current Google Play requirements, upload blockers, account gates, and device-testing status.
- Updated the public Android TV privacy disclosures for HTTPS passwords, voice search, local sign-out, and server-side data retention.

## 1.0.3-beta.16 — 2026-12-21

> **Beta release.** Soft right-edge fades on overflowing desktop shelves.

### Web

- Added a contained right-edge fade to desktop shelves when more titles are available to scroll, replacing harsh clipping with a smooth transition into the page background.
- Gave web shelves a dedicated scroll-row wrapper so the fade overlay renders reliably inside the centered `80rem` container.
- Kept mobile and Android TV shelf behavior unchanged.

## 1.0.3-beta.15 — 2026-12-21

> **Beta release.** Capped desktop web type scaling and refreshed Android TV launcher icons.

### Web

- Capped viewport-driven desktop typography at a 1440×900 reference scale so text stops growing on larger monitors.
- Applied the cap across Home, media pages, catalog headings, buttons, activity notices, onboarding, and title artwork while leaving TV scaling unchanged.

### Android TV

- Replaced the density-specific launcher foreground and monochrome images with a centered vector M! adaptive icon inside the launcher safe zone.
- Updated the legacy launcher PNGs to use the same mark and refreshed the Android TV quality documentation.

## 1.0.3-beta.14 — 2026-12-21

> **Beta release.** Balanced desktop Home artwork and contained shelf rows.

### Web

- Centered the desktop Home hero backdrop across the full hero width so featured artwork no longer anchors to the right edge.
- Kept shelf rows inside the centered `80rem` container so cards no longer bleed or clip against the browser's right edge.
- Updated hero image sizing hints for full-width desktop artwork while preserving the centered copy and section alignment.

## 1.0.3-beta.13 — 2026-12-21

> **Beta release.** Stable artwork integration tests without real hardware encoder probes.

### Testing

- Disabled hardware-acceleration probing in the Fanart artwork route test fixture so `GET /api/settings` no longer invokes a real `ffmpeg` VideoToolbox smoke test.
- Restored the standard Vitest timeouts after removing the real probe that caused hangs when ffmpeg was available.

## 1.0.3-beta.12 — 2026-12-21

> **Beta release.** Full-bleed desktop Home with edge-faded shelves and accurate zero-downtime update messaging.

### Web

- Made the desktop Home hero backdrop full-bleed while keeping the hero copy, section headings, controls, and first cards aligned to the centered `80rem` container.
- Added a responsive right-edge fade to web Home shelves so partially visible next cards read as carousel overflow instead of hard-clipped artwork.
- Kept mobile hero images full-width without the desktop mask and left Android TV layouts unchanged.

### Updates

- Updated in-app update messaging to reflect zero-downtime staged upgrades: the current version stays online while the new release is built and promoted, then the page refreshes automatically.
- Added regression coverage for the update progress copy.

## 1.0.3-beta.11 — 2026-12-21

> **Beta release.** Restored the centered desktop max-width container.

### Web

- Restored the shared `80rem` (`max-w-7xl`) desktop container for Home, catalog pages, media pages, and related rows so wide browser windows no longer stretch content edge to edge.
- Aligned the navbar and PWA install banner to the same centered container.
- Kept Android TV catalog geometry full-width and preserved edge-to-edge movie and series backdrops while capping their content.
- Added regression coverage for the desktop container, TV full-width behavior, and media content alignment.

## 1.0.3-beta.10 — 2026-12-21

> **Beta release.** Hidden native scrollbars on web catalog shelves.

### Web

- Removed the native horizontal scrollbars that appeared beneath overflowing Continue Watching, Fresh from your library, Favorites, and other web catalog shelves.
- Restored the shared hidden-scrollbar behavior for web and TV scroll rows while keeping horizontal scrolling, trackpad gesture support, touch swiping, and shelf arrow controls.
- Added regression coverage confirming web shelves keep their horizontal overflow behavior without the thin native scrollbar styling.

## 1.0.3-beta.9 — 2026-12-21

> **Beta release.** Zero-downtime blue/green upgrades with automatic recovery, failover, and rollback.

### Updates

- Reworked source and Linux updates into staged blue/green releases. Each candidate is fetched, built, and health-checked in its own directory while the current release keeps serving.
- Added a stable managed gateway that owns the public port and switches traffic atomically without restarting the gateway process.
- Added release-aware health checks through the public gateway, SQLite backup, and migration preflight against a snapshot before promotion.
- Added active stream draining with cross-process HLS ownership and resumable partial transcodes during slot handoff.
- Added `pnpm rollback` / `scripts/rollback.sh` to promote the previous staged release, plus `pnpm release:status` for active slot and gateway inspection.
- Settings reverse-proxy prefix changes now rebuild and promote through the same zero-downtime path, with prefixes tracked per slot.

### Recovery and availability

- Added a service loop that restarts a crashed runtime supervisor on both systemd and non-systemd installs.
- Added automatic failover to the previous, another retained, or root release when the active slot remains unhealthy for 30 seconds.
- Hardened the one-time legacy cutover by starting the managed gateway before stopping the old server, retrying public-port binding, and restoring the legacy server if all promotion paths fail.
- Added stale-PID detection, orphaned slot-child cleanup, and immediate gateway restart with bind retries so a failed process cannot leave the server permanently offline.
- Preserved active scanners, watchers, and thumbnail work only on the active slot, and synced the install checkout after promotion so future updates use the new control scripts.

### Documentation and website

- Added `docs/upgrades.md`, updated README, reverse-proxy, Docker, and site FAQ/install guidance for staged upgrades, rollback, and failover.

## 1.0.3-beta.8 — 2026-12-21

> **Beta release.** Large profile photos can now be selected before client-side compression.

### Profiles

- Removed the 5 MB source-image restriction when choosing a profile picture. Larger photos are accepted and compressed in the browser to a lossless 512×512 PNG before upload.
- Kept the server-side safety limit for the compressed upload payload.
- Added validation coverage confirming large source images are accepted while unsupported file types are still rejected.

## 1.0.3-beta.7 — 2026-12-21

> **Beta release.** A simpler Settings profile link and lossless profile picture uploads.

### Profiles

- Replaced the Settings profile card and inline picture controls with a compact **Profiles** link that opens `/profiles/` to edit your own profile.
- Profile picture crops are now encoded as lossless PNG in the browser before upload.
- The server stores profile pictures as lossless WebP, preserving the uploaded pixels exactly.
- Kept crop, zoom, preview, PIN verification, and immediate picture updates through the profile icon menu in Profiles.

### Documentation

- Updated the README to direct users to **Profiles** from Settings when editing their own name and picture.

## 1.0.3-beta.6 — 2026-12-21

> **Beta release.** Profile picture actions now live behind the profile icon.

### Profiles

- Removed the inline **Profile picture** section from profile editing and onboarding.
- Clicking a profile icon now opens an **Upload photo** and **Remove photo** menu. Remove is disabled when the profile has no custom picture.
- Settings uses the same icon menu for the active profile, including PIN-verified upload and removal with immediate updates across the app.
- Cropping, zoom, live preview, and file validation remain available from the menu.

## 1.0.3-beta.5 — 2026-12-21

> **Beta release.** Profile editing refinements, a Settings avatar shortcut, and refreshed profile documentation.

### Profiles

- Non-owner adults can now edit their own name and profile picture while continuing to manage Kids profiles. Owner and other Adult profiles remain protected.
- Clicking the active profile icon in Settings now opens the crop-and-upload flow directly, with PIN verification and immediate updates across the app without a refresh.
- Profile image uploads update the navbar, chooser, Profiles page, and Settings immediately.
- Replaced the disabled child-account switch on Owner profiles with a protected shield indicator and simplified the Owner label.
- Styled the PIN-removal checkbox to match the rest of the interface and removed redundant profile picture helper copy.

### Documentation and website

- Updated the README, documentation FAQ, privacy page, and website highlights to describe Owner, Adult, and Kids profiles accurately.

## 1.0.3-beta.4 — 2026-12-21

> **Beta release.** Guided profile onboarding, protected owner and adult roles, PIN verification, and custom cropped profile pictures.

### Profiles

- Added optional profile setup to first-run onboarding. Users can create the owner profile immediately or skip it and set it up later under **Settings → Profiles**.
- Profile controls stay hidden until a profile is configured, while a compact **Profiles · Not set up** row in Settings links to setup.
- Added **Owner**, **Adult**, and **Kids** roles. Non-owner adults can only manage kids profiles, and the owner account cannot be edited or deleted by any other profile.
- Added PIN verification before creating or saving profile changes and before changing profile pictures.
- Added custom profile picture uploads in onboarding and Profiles, with drag-to-position cropping, zoom controls, and a live avatar preview. Uploads support JPG, PNG, WebP, and GIF up to 5 MB, are processed to square WebP images, and render through Next.js image optimization.

## 1.0.3-beta.3 — 2026-12-21

> **Beta release.** Instant profile updates, refined web episode actions, and reliable maturity ratings for child profiles.

### Profiles

- New profiles appear immediately after creation, and switching profiles takes effect without a page refresh.
- Profile creation, edits, deletions, and title exclusions update in place, while profile API responses are no longer cached by the browser.
- Simplified the profile chooser by removing extra helper text.

### Web episode actions

- Redesigned web episode actions as compact icon buttons on desktop, with a touch-friendly overflow sheet for download, restart, and watched actions on smaller screens and touch devices. Android TV remains unchanged.
- Moved the movie download option into the **More** menu on web.

### Child profiles

- Existing movies and TV shows now scan TMDB maturity ratings during normal library scans and metadata refreshes, restoring eligible titles for child accounts.
- Added a one-time rating-check marker so titles without a recognized rating are not queried again on every scan.

## 1.0.3-beta.2 — 2026-12-21

> **Beta release.** Profile page, media downloads, TV spacing, and faster Home updates.

### Profiles

- Moved profile management out of Settings and into its own **Profiles** page, with a dedicated `/profiles/switch/` chooser for changing who is watching.

### Downloads

- Moved original-video downloads from the web player to movie and series pages. Individual episodes can now be downloaded from their own row; Android TV is unchanged.

### TV

- TV series pages now open with the next episode in view. Episode rows fit the viewport cleanly and stay aligned while scrolling, removing the gap at the top of the episode list.

### Home

- Playback progress now updates Home immediately with the current movie or episode—and advances to the next episode before navigation—avoiding delayed spotlight swaps and major layout shifts.
- Home reconciles after the progress save commits, and server progress cache revalidation now runs faster.

## 1.0.3-beta.1 — 2026-12-21

> **Beta release.** Profiles, child accounts, and playback fixes.

### Profiles and child accounts

- Added profiles with names, color avatars, and optional adult PINs. Each profile keeps its own watch progress, favorites, watched history, and Continue Watching.
- Added child accounts with separate movie and TV rating limits, an option to hide unrated titles, and per-profile exclusions for individual movies or series.
- Added profile selection and management across web and TV. Hidden titles stay out of Home, Browse, Search, Favorites, and Continue Watching without removing anything from the library.

### Playback

- Fixed resuming from **Continue Watching** in web browsers so player controls work without refreshing the page.
- Fixed TV next-episode auto-play so the episode title appears immediately instead of briefly showing blank.

### Updates

- Fixed the **Beta releases** setting so the first click applies immediately.

### Website

- Refreshed release cards more frequently and revalidated them hourly.

## 1.0.2 — 2026-12-20

### Direct downloads

- Added **Download** to the web player on phones and desktop. It downloads the original video directly to the device with its original filename and supports resumable transfers.
- Removed the in-app offline library on iPhones and iPads. Direct downloads replace it on iOS, while Android phones keep compressed offline saving under **Save offline**.
- Updated the PWA manifest, install prompt, and download guidance for direct downloads.

## 1.0.2-beta.1 — 2026-12-20

> **Beta release.** First prerelease using the dedicated `beta` branch and SemVer beta numbering.

### Direct downloads

- Added **Download** to the web player on phones and desktop. It saves the original video directly to the device with its original filename and supports resumable transfers.
- Removed the in-app offline library on iPhones and iPads. Direct downloads replace it on iOS, while Android phones keep compressed offline saving under **Save offline**.
- Updated the PWA manifest, install prompt, download guidance, and README for direct downloads.

### Website

- Replaced the homepage **Watch offline** card with **Download anywhere**, pointing phone and desktop users to direct video downloads.

## 1.0.1 — 2026-12-20

### Update channels and release tooling

- Added SemVer prerelease ordering and `beta.N` version support across the updater, release scripts, and GitHub release workflow.
- Beta releases now build from the dedicated `beta` branch with independent prerelease versions; stable releases publish from `main`.
- Docker images now build from published GitHub releases. Only stable releases update `latest` and the major.minor image tag.

### Website

- Added separate **Latest stable** and **Latest beta** release cards to the homepage and clear release actions for each channel.
- Changelog entries render Markdown such as bold labels, inline code, and links.
- Added explicit beta markers so prereleases display correctly in the changelog and Atom feed.

## 1.0.0 — 2026-12-20

### First stable release

MEDIA! 1.0 is ready for everyday use as a self-hosted media server. The first stable release combines the complete beta line with final updates to encoder diagnostics, settings, and installation details.

- **Web and Android TV:** Browse movies and shows, search your catalog, mark favorites, pick up with Continue Watching, and control playback with remote-first Android TV navigation.
- **Playback that adapts:** Direct play, remux, and transcoding across browsers, casting, and offline downloads, with quality selection, multiple audio tracks, styled subtitles, bitmap subtitle burn-in, chapters, and live playback-session monitoring.
- **Hardware encoding with safe fallback:** Automatic detection for Apple VideoToolbox, Intel Quick Sync, AMD VAAPI, NVIDIA NVENC, and AMD AMF keeps CPU encoding as the fallback. Automatic fallback stays quiet, while explicitly selected encoders report the real FFmpeg error when unavailable.
- **Libraries and migration:** Scan existing movie and TV folders, build custom Decks, enrich titles with TMDB and fanart.tv, track pending downloads, and import watch history and resume points from Plex.
- **Leaner settings:** Optional setup and diagnostics areas collapse into compact rows with status summaries. Active playback sessions, missing FFmpeg, and explicit encoder failures surface automatically.
- **Optional beta updates:** Beta releases stay off by default. Enable **Beta releases** in **Settings → Updates** to include GitHub pre-releases in update checks and in-app updates.
- **Canonical install paths:** Installation, update, and release links now use the `gabenunez/MEDIA` repository and `ghcr.io/gabenunez/media` container image.

### Installing or upgrading

- **Docker:** Use `ghcr.io/gabenunez/media:latest`, or pin `ghcr.io/gabenunez/media:v1.0.0` for reproducible deploys.
- **Upgrading a beta Docker install:** Change `ghcr.io/gabenunez/media-app` to `ghcr.io/gabenunez/media` in `docker-compose.yml`, then run `docker compose pull && docker compose up -d`. Your config and data volumes carry over unchanged.
- **Source and Linux installs:** Run `./update.sh` or use **Settings → Updates**. Existing Git remotes redirect automatically to the new repository name.

## 0.1.409 — 2026-12-19

### TV usability and theme music

- Fixed the Android TV reconnect overlay so it owns D-pad focus even when an offline navigation unmounts the TV shell. Left and Right now move between **Try again** and **Server settings**, Enter opens the native server menu, focus stays trapped in the overlay, and reconnecting restores or reloads a visible focus target.
- Added a 5% bottom safe-area inset to long episode lists, keeping the focused episode whole and clear of the screen edge at both 1080p and 720p.
- Fixed player-drawer navigation so Up returns to the active Audio, Subtitles, or Appearance tab. The Audio action remains hidden for single-track files, and moving focus no longer obscures the chosen track or status.
- Removed the ambient theme waveform from TV show and movie pages and deleted its unused rendering code.
- Moved the **Theme music** control directly underneath **More** with a static music-note icon. Down from More reaches Theme music, Up returns to More, and Left returns to Favorite.
- Updated the Android TV quality audit with emulator and physical Hisense TV results. The Android TV APK binary remains at 1.5.42; deploy the updated web/TV assets with this release.

## 0.1.408 — 2026-12-19

### Android TV branding

- Replaced the custom Android TV launcher icon with the canonical MEDIA! artwork: the adaptive foreground, monochrome layer, and legacy icons now preserve the real cyan `M` and lime `!` on the brand ink background.
- Rebuilt every density of the Android TV banner from the exact MEDIA! wordmark and updated Android TV to 1.5.42 (versionCode 58).
- This release updates the Android TV app and quality audit. Server and web behavior are unchanged.

## 0.1.407 — 2026-12-19

### Android TV Play Store readiness

- Advanced Android TV to 1.5.41 (versionCode 57) and cleared all Android release lint errors, including API 21 compatibility guards and Media3 unstable-API opt-ins.
- Isolated Watch Next and preview-channel integration to sideload/debug builds. The Play AAB no longer packages `androidx.tvprovider`, restricted provider APIs, or TV EPG read/write permissions.
- Verified HTTPS-only release networking, retained LAN HTTP for sideload/debug, and excluded app preferences from cloud backup and device transfer.
- Added density-specific TV banners in `mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}`, removed the deprecated round icon, and completed the adaptive icon resource.
- Applied 5% safe-area gutters and player insets on TV WebView screens and native setup layouts.
- Updated the low-RAM memory policy to use `ActivityManager.isLowRamDevice()` with a 24 MB allocator ceiling and adaptive playback gates.
- Added optional Play upload-key signing through `MEDIA_UPLOAD_*` Gradle properties/environment variables and documented the complete Tier 3 audit, bundle hash, and Play Console checklist.

## 0.1.406 — 2026-12-19

### TV reconnect state

- Android TV APK 1.5.40 now intercepts main-frame HTTP 404, 408, and 5xx responses during a server restart. It replaces the broken 404/gateway page with a focused native dialog offering **Try again** and **Change server**.
- The TV web shell now detects failed API requests, browser offline events, navigation failures, gateway 502/503/504 responses, and exhausted HLS transport retries. It shows a full-screen reconnect state, traps D-pad focus, blocks Back, raises over native video, and retries automatically with backoff.
- Catalog and settings pages reload fresh data after reconnection. Watch pages recover in place and restart playback from the last known position if the outage caused a playback error.
- HLS now distinguishes transport/gateway outages from ordinary media 404/500 errors so a bad stream URL does not trigger the global reconnect flow.
- Updated the README, playback guide, and marketing FAQ. Android TV is updated to 1.5.40 (versionCode 56); update the APK alongside the server to receive the native reconnect dialog.

## 0.1.405 — 2026-12-19

### Playback tracks, subtitles, and sessions

- Added runtime web client capability detection using native codec/container checks and MediaCapabilities, so direct play, remux, and transcode decisions follow the actual browser instead of a fixed allowlist.
- Added selectable audio tracks to the desktop web player. Alternate mixes restart at the current position through remux when possible or a source-matched transcode otherwise; TV keeps its native and remux paths.
- Added styled ASS/SSA and SRT-to-WebVTT conversion with authored emphasis, colors, transparency, fonts, sizes, alignment, and positioning. The web overlay and native tracks preserve supported styles through HLS resume offsets.
- Added bitmap subtitle discovery and FFmpeg burn-in for embedded PGS, DVD, DVB, and XSUB tracks plus external SUP and VobSub `.idx`/`.sub` pairs. Hardware encoders receive the same overlay input as CPU encoding.
- Added **Settings → Playback sessions** with live CPU/hardware encoder status, media and episode labels, audio and burned subtitle details, progress, recent outcomes, and per-session or stop-all controls.
- Updated the README, added the playback guide, and expanded the marketing website's highlights and FAQ.

This release updates the server, web app, marketing site, and documentation. The Android TV APK stays at 1.5.39.

## 0.1.404 — 2026-12-19

### Hardware-accelerated encoding

- Added automatic detection and startup smoke tests for Apple VideoToolbox, Intel Quick Sync, AMD VAAPI, NVIDIA NVENC, and AMD AMF, with CPU encoding as the safe fallback.
- Browser streaming, Chromecast, and compressed phone exports now use backend-specific hardware encoder plans. Direct play and remux stay zero-transcode, and a failed hardware encode retries with CPU encoding automatically.
- Added **Settings → Video encoding** with automatic or manual encoder selection, VAAPI render-device configuration, and live encoder status. TV Settings shows the active encoding backend, and the Docker guide includes device-passthrough examples.
- This release updates the server, web app, and documentation. The Android TV APK stays at 1.5.39.

## 0.1.403 — 2026-12-19

### Maintenance

- Consolidated duplicate HTTP range parsing, public-prefix normalization, language-code mapping, byte-size formatting, update application logic, and HLS process setup.
- Removed unused legacy web components and helper functions, obsolete server deck/media helpers, unused cached fetch wrappers, and test-only exports.
- Removed tests and assertions that only covered deleted dead helpers.
- This release updates the server and web app. The Android TV APK stays at 1.5.39.

## 0.1.402 — 2026-12-19

### Clear logos

- Fixed web media titles exposing the text heading before an available clear logo painted. Titles now hide text immediately whenever artwork exists and only fall back to text after every logo source fails.
- TV titles keep a blank loading state while logo dimensions are measured, so text never flashes before the logo either. Titles also react when a newly available logo arrives instead of waiting for the next visit.
- This release updates the web app and advances its service-worker cache version. The Android TV APK stays at 1.5.39.

## 0.1.401 — 2026-12-19

### Video player

- Fixed the desktop web player controls not responding or appearing. The visible control overlay now owns pointer input directly, hidden controls no longer intercept clicks, and clicking the player background toggles play or pause.
- Pointer movement and presses now reveal the player chrome reliably, restoring Play/Pause, timeline progress, seeking, and menu clicks.
- This release updates the web app and advances its service-worker cache version. The Android TV APK stays at 1.5.39.

## 0.1.400 — 2026-12-19

### Home

- Expanded the shared Home spotlight backdrop to fill the full hero width, removing the right-pinned 89% width and the hard vertical seam. Poster-only fallbacks keep their portrait frame.
- This release updates the web app and advances its service-worker cache version. The Android TV APK stays at 1.5.39.

## 0.1.399 — 2026-12-18

### Web

- Removed the library scan progress bar from web browser pages, including Home and onboarding. Scan details remain in Settings, and TV keeps its activity statuses.
- This release updates the web app and advances its service-worker cache version. The Android TV APK stays at 1.5.39.

## 0.1.398 — 2026-12-18

### Loading states

- Movie detail pages now use a cinematic hero skeleton with no episode column. TV series detail pages keep the split layout and episode-row skeleton.
- Poster, search, and home navigation pass the title type ahead of the route so the matching skeleton paints immediately.
- This release updates the web app. The Android TV APK stays at 1.5.39.

## 0.1.397 — 2026-12-18

### Web

- Removed the server download progress banner from the web browser chrome. Library scan progress remains available, and download status stays on TV.
- This release updates the web app. The Android TV APK stays at 1.5.39.

## 0.1.396 — 2026-12-18

### Theme music

- Fixed the Ambient Score waveform collapsing to the canvas's default width on TV. It now fills a full-width positioning wrapper, spanning the movie hero as shown in the concept while staying inside the series identity column.
- This release updates the web app. The Android TV APK stays at 1.5.39.

## 0.1.395 — 2026-12-18

### Fixes

- Fixed an installed web/PWA client retaining the pre-0.1.393 scan loader after a server update. The service worker and its cache are now versioned by release, update checks bypass HTTP caching, and Next client-router payloads always come from the current server build.
- Updated service workers claim the page and trigger a one-time refresh when replacing an older worker, so the new activity notice and scanner UI appear immediately.
- This release updates the web app. The Android TV APK stays at 1.5.39.

## 0.1.394 — 2026-12-18

### Theme music

- Media pages now use the Ambient Score treatment. A live waveform becomes a cinematic glow along the lower movie hero or a contained aura behind the series identity, leaving the episode column calm and readable.
- A focusable Theme music pill sits beneath the media actions with animated bars and clear Mute, Play, and Unmute states. Mute is respected on TV and web, and the theme can be restarted after the 42-second auto-stop.
- Reduced motion turns the equalizer bars static.

### Promotional website

- The marketing site now runs as a Next.js application on Vercel with optimized AVIF and WebP screenshots, responsive image sets, and Vercel Web Analytics.
- Added Why MEDIA!, Documentation & FAQ, and Privacy pages, each with its own social card.
- Added a live Latest on GitHub release panel, Atom release feed, sitemap, canonical URLs, and SoftwareApplication and FAQPage structured data.
- Added the vector MEDIA! logo and refreshed web and Android TV screenshots to the README.

### Open source

- Added the MIT LICENSE, CONTRIBUTING, SECURITY, and CODE_OF_CONDUCT files, plus footer links and GitHub repository topics.
- This release updates the web app and promotional site. The Android TV APK stays at 1.5.39.

## 0.1.393 — 2026-12-18

### Activity status

- Library scans now use the same compact activity notice as media downloads. The scanner shows live phase details and percentage instead of the old dark full-width loader.
- On TV, scanning and downloading stack in the top-right activity ribbon on Home and media pages, and use matching inline chips under collection page titles. Settings keeps its dedicated scan dashboard.
- On web, scanning uses the same readable card treatment as downloads and adds a slim progress line.

### Promotional website

- Fixed the Vercel project configuration so the `packages/site` project builds and serves the promotional homepage instead of deploying an empty 404 site.
- This release updates the web app and promotional site configuration. The Android TV APK stays at 1.5.39.

## 0.1.392 — 2026-12-18

### Promotional website

- Added a dedicated Next.js site in `packages/site` with a product tour, installation guide, Plex migration walkthrough, searchable release archive, and real desktop and Android TV screenshots.
- Wired the site into pnpm/Turbo builds, Docker dependency installation, release versioning, and the root README.

### Home

- Home now embeds a prepared clear logo for every spotlight title, including resumable episodes, movies, next episodes, and recent or favorite fallbacks. Web and TV paint the logo immediately instead of showing the text fallback first.
- This release updates the server and web app. The Android TV APK stays at 1.5.39.


## 0.1.391 — 2026-12-18

### TV

- Movies, episodes, and series still downloading now appear in a live status ribbon and Settings list. Status moves through Downloading, Unpacking, and Finishing and clears once the file is ready for the library.
- Settings opens a compact scan dashboard with one remote-friendly path to scan every library or an individual one, with live progress, last-scan results, and missing-folder warnings.
- First-install onboarding, phone pairing, server menus, and privacy dialogs now match the cyan, borderless TV design. Invalid setup addresses return focus to the server field.
- Android TV APK 1.5.39 refreshes onboarding, native dialogs, and setup validation focus.

### Web

- Shared buttons, inputs, cards, dialogs, pickers, settings panels, downloads, search, updates, and warnings now use the same borderless rounded surfaces and cyan/lime palette as TV.
- The first-library onboarding flow is condensed and aligned with the current design.

## 0.1.390 — 2026-12-18

### TV

- Video player menus now open in a full-height right drawer. Audio, subtitles, appearance, and quality share one consistent layout, with actions pinned in place and a readable live subtitle preview.
- Files with more than one audio track now show an Audio control. Choose the original mix, commentary, or another language without losing your place; the Audio control stays hidden when only one track exists.
- Library navigation follows the D-pad row directions, and episode lists keep the active episode whole and clearly marked while scrolling through long seasons.
- Catalog grids, search results, and menu rows avoid partially clipped entries at screen edges. Short TV layouts keep playback actions and drawer controls fully visible.
- Android TV APK 1.5.38 adds native audio-track switching for direct-play files.

### Web

- Catalog, media detail, filters, settings, and search use the same visual system as TV, with consistent spacing, focus feedback, and updated loading skeletons.

## 0.1.389 — 2026-12-18

### TV

- Home keeps comfortable spacing as you move farther down the shelves. Rows now scroll away naturally instead of jumping or leaving a blank gap above the active shelf.
- Series pages keep their backdrop and title fixed while the episode list scrolls independently. Episode rows keep consistent spacing and bottom clearance, and the episode heading no longer shows a solid background color.
- The next-episode card flies in from the right and settles into its corner. With reduced motion enabled, it uses a short fade instead.
- These changes come with the server update. The Android TV APK stays at 1.5.37.

## 0.1.388 — 2026-12-17

### TV

- Home opens on a featured title and a full first shelf. The left sidebar stays hidden until you press Left.
- Movie pages keep related titles below the first screen. Press Down when you want to browse them.
- Across the TV app, focused artwork grows slightly and brightens while captions stay in place. Buttons and menus use a brighter fill, and moving focus leaves your selected season or setting in place.
- The server update brings the new TV interface. Android TV APK 1.5.37 adds the matching focus style to setup.

## 0.1.387 — 2026-12-16

### TV

- Series pages show larger widescreen episode previews while keeping the focused episode fully visible as you scroll.
- Home shows fewer, larger cards per row and uses higher-resolution artwork where available on 4K TVs.
- When Home features a next episode, its cached title logo arrives with the page and is visible on the first frame without a separate download. If no usable logo is cached, the title text appears instead.
- These changes come with the server update. The Android TV APK stays at 1.5.36.

## 0.1.386 — 2026-12-16

### TV

- Home, Browse, and the rest of the TV catalog use a solid dark background so artwork and the remote focus ring stand out.

## 0.1.385 — 2026-12-16

### TV

- Movie pages give Play and Resume more room, group related buttons on shorter screens, and load original backdrop artwork on 4K TVs.
- Series pages keep Resume and the season picker in view while you browse episodes. Moving between columns remembers your episode, and a season only changes when you press OK.
- Back from playback restores focus to the playback button. The layouts fit more complete episode rows at 720p and 1080p.
- These changes come with the server update. The Android TV APK stays at 1.5.36.

## 0.1.384 — 2026-12-16

### TV

- The remote can move between setup fields, open Server settings from the left rail, and return to the Android TV launcher with Back.
- Playback pauses when you switch away. Home loads original hero artwork on 4K TVs even when Android draws the app at 1080p.
- Android TV APK 1.5.36 supports HTTP servers and phone pairing when sideloaded. The separate Google Play bundle uses HTTPS and includes an in-app privacy notice.
- Update both the server and the Android TV app to get all the changes.

## 0.1.383 — 2026-12-15

### TV

- Direct playback now continues across download chunks without treating each boundary as the end of the file. Repeated skips no longer trigger unnecessary stream restarts.
- Android TV prefers an exact refresh rate for film and video when the display supports it. On TVs with uneven HEVC playback, the HD workaround now also covers files that need audio conversion. 4K and Dolby Vision keep their original video.
- Launcher updates and hidden playback controls do less work during playback. Playback logs now report dropped video frames and audio underruns.
- Update both the server and the Android TV app (APK 1.5.35) for all fixes.

## 0.1.382 — 2026-12-08

### TV

- The first Home shelf shows four widescreen previews with the next card peeking in from the right. Lower shelves keep their portrait posters.

## 0.1.381 — 2026-12-07

### TV

- Collection grids, Search results, and episode lists preview the next row at the bottom when there is room. Moving focus brings the full row into view.
- Favorites puts the filters beside the heading on TV, leaving room for two full poster rows on a 1080p landing screen.

## 0.1.380 — 2026-12-07

### TV

- Home shelves use portrait posters again. Unfocused posters can peek past the sides, and the D-pad brings the focused poster fully into view.
- The next shelf shows its heading and a strip of artwork when there is room at the bottom. The hero and first full shelf still fit on landing.
- Browse uses compact cards so it can share the screen with the two preceding shelves at 1080p.

## 0.1.379 — 2026-12-07

### TV

- Collection grids load more titles as you approach the end. The remote keeps its focus when titles arrive, and failed loads can be retried in place.
- Up and Down align the same full poster rows at the same height. Library and deck pages fit two full rows with their heading at 1080p.
- Series pages use a compact season picker and evenly spaced episode rows. Switching to a short season brings the title back into view when its episodes fit on the same screen.
- Mark watched uses a slashed-eye icon for unwatched titles and a green check for watched titles.

## 0.1.378 — 2026-12-07

### TV

- Home sizes the hero to leave room for a full first shelf without a large blank area below it.
- Continue Watching, Fresh, and Favorites use matching card sizes, row heights, and spacing.
- Up and Down keep adjacent shelves in view when they fit. Up from the first shelf restores the full hero, including when it has both Play and Details.

## 0.1.377 — 2026-12-07

### TV

- Home opens with the hero and the first full shelf in view. Catalog grids, episode lists, and player menus show complete rows as you scroll, and setup fits on shorter screens.
- The focus ring shows what the remote will activate. Checkmarks and status indicators show the current season, filter, or player setting. Back closes one player menu at a time and restores focus to its button.
- Mark watched shows a saving state and a persistent checkmark once saved. If the update fails, the previous state stays visible and you can retry.
- The Home hero uses the full title logo without enlarging it beyond its source pixels. Small or missing logos fall back to text. Large viewports request the original backdrop, with series artwork preferred over episode thumbnails.

## 0.1.376 — 2026-12-06

### TV

- The D-pad scrolls just far enough to reveal the next item. Nearby titles stay in view, and the last row no longer leaves a large blank area. Up still reveals the top of the page when you return to the top control.
- Home, collections, and title pages leave more room for posters and episodes. Partly visible rows show what’s next as you browse.
- Series open with the resume episode in view, even in a later season. Pressing Up or Down from an episode’s side action moves to the adjacent episode.

## 0.1.375 — 2026-12-05

### Catalog

- Clear logos with muted lettering use a slight brightness lift and a dark shadow in place of the bright halo. Logos that need extra contrast get a thin, muted edge.
- The next library scan refreshes both the full and fast-loading versions of existing logos from cached artwork.

## 0.1.374 — 2026-12-05

### Catalog

- TV preloads clear logos for the focused title. The Next Episode banner and movie and show pages include a compact logo with the page data so it can appear on the first frame.
- The next library scan prepares compact versions of existing logos from cached artwork.

## 0.1.373 — 2026-12-05

### TV

- Moving focus keeps the screen still when the next row fits. Offscreen rows snap into view, and moving up restores the previous view when the row fits there.
- Collection and search grids show complete rows. Down reaches short final rows, and page controls stay alongside the last row when both fit.
- Movie and show titles on cards stay on one line. Long titles scroll on focus, or show a static ellipsis with reduced motion.

## 0.1.372 — 2026-12-05

### Catalog

- Fanart clear logos favor wider artwork after trimming transparent margins. English stays first, and popularity breaks ties between logos with the same proportions.
- Bright outlines around dark lettering are thinner and use less brightness where the lettering stays readable. Library scans refresh cached outlines and check tall or compact logos for a wider option.

## 0.1.371 — 2026-12-05

### Catalog

- Clear logos use a soft shadow around the lettering so the backdrop shows through. Dark lettering gets a light edge for contrast. The next library scan updates existing logos from cached artwork.
- TV Home and title pages can show previously cached clear logos while a scan updates them, and refresh logo availability after scans.

### Library scans

- **Settings → Media Libraries** shows each library's current scan phase and latest result. Fanart progress reports titles checked, searches, logos and backgrounds saved, and artwork already cached, unavailable, or skipped for readability.

### Playback

- The startup preview fills the video canvas on web and TV. When available, the player uses a Fanart background in place of the poster and still prefers an episode's own image.

## 0.1.370 — 2026-12-05

### Catalog

- Library scans check Fanart.tv logo contrast at banner size and add a light or dark backing. If neither makes the artwork readable, the page shows the title as text.
- System high-contrast mode shows text titles. Existing cached logos are checked on the next scan without downloading them again.

## 0.1.369 — 2026-12-05

### Catalog

- Library scans download and trim Fanart.tv logos for new and existing movies and shows.
- Home and detail pages use saved logos from the start. If a scan finishes while a page is open, its heading stays in place until the next visit.

## 0.1.368 — 2026-12-05

### Catalog

- Clear logos on Home and title pages fade in without shifting the layout. Fast logos appear without flashing the title text first.
- Transparent margins around logos are cropped automatically, including for artwork already cached.

## 0.1.367 — 2026-12-05

### Catalog

- Fanart.tv clear logos prefer English, then pick the most liked logo in that language. HD wins ties, and previously cached logos are checked again on the next visit.

## 0.1.366 — 2026-12-05

### Catalog

- Fanart.tv clear logos appear on movie and show pages and in the **Next episode** banner on Home when available. Titles without a logo still show their name.

### Theme music

- On TV, theme music now shows a single animated waveform line.

## 0.1.365 — 2026-12-05

### Web

- Home guides you through adding your first library, shows scan progress, and links to your first title as soon as it is available. The welcome and reveal animations respect reduced motion.
- Optional setup links explain how to get keys for posters, online subtitle search, and TV theme music, then take you straight to the matching fields in Settings. Playback works without keys.

### Fix

- Home refreshes after a scan so newly added titles appear without reloading the page.

## 0.1.364 — 2026-12-04

### Playback

- On web and TV, Play/Pause now matches the startup loader’s translucent teal finish, and the compact settings menus have a subtle teal rim.

## 0.1.363 — 2026-12-04

### Playback

- The web and TV startup loader uses translucent teal glass and a brighter teal ring so more of the artwork shows through.

## 0.1.362 — 2026-12-04

### Playback

- Web and TV now show a centered play icon with a teal ring while video starts. The stream resolution appears beneath the status when available, and the ring stays still when reduced motion is enabled.

## 0.1.361 — 2026-12-02

### Playback

- The next episode starts at 0:00 when autoplay advances or you choose **Play Now**, even if the episode has a saved resume point. Opening an episode manually still resumes your progress.

## 0.1.360 — 2026-11-30

### Playback

- Desktop playback stays paused when you return to the tab or change stream quality.
- Clicking or dragging the desktop timeline seeks once, even if you release outside the bar. Arrow keys seek when the timeline is focused, and seeking past the buffer preserves your paused state.

## 0.1.359 — 2026-11-30

### Playback

- On desktop, a stream error no longer blocks clicks on Back, Details, and Quality. Recovery buttons in the error message remain clickable.

## 0.1.358 — 2026-11-30

### Web

- The navigation, Home spotlight, shelves, and catalog grids now fill the browser window. A shared margin aligns the controls and title pages across desktop and mobile.

## 0.1.357 — 2026-11-30

### Catalog

- Web and TV share the same Home spotlight, rows, collection grids, and search results. Web title pages now use a more compact layout.
- Web adds a skip link, visible keyboard focus, and shelf buttons with accessible labels. The quick search menu now links to the full results page. TV keeps its remote navigation.

## 0.1.356 — 2026-11-30

### Playback

- On Android TV, videos still being prepared start at the requested point instead of jumping ahead. This fix requires the updated Android TV app.
- When TV or web moves to the next episode, the outgoing episode's progress is saved to the correct episode.

## 0.1.355 — 2026-11-28

### Theme music

- Hovering over or focusing a title only loads theme music when the title has a theme.
- If a theme is no longer available, the title page stays silent without a 404.

## 0.1.354 — 2026-11-28

### TV

- Home uses open rows with headings above the cards. The spotlight, headings, and cards share the same left edge, with a smaller gap above the first row.

## 0.1.353 — 2026-11-28

### TV

- Playback controls and the Subtitles and Quality menus fit on compact screens. The playback title and timeline now share the same left inset.
- Title pages without backdrop artwork use a shorter header. Related shelf headings appear only when there’s artwork visible beneath them.
- Portrait cards are larger on full 4K layouts.

## 0.1.352 — 2026-11-28

### TV

- Home puts **Fresh from your library** first after a new addition, or **Continue Watching** first after playback. Finished titles count as playback, and the spotlight stays at the top.
- The spotlight, shelf headings, and cards share the same left edge. Tighter spacing shows more artwork when Home opens.

## 0.1.351 — 2026-11-28

### TV

- Home shelf headings are back above their cards. A heading only appears when there’s artwork visible below it, and pressing Down brings the heading and cards into view together.

## 0.1.350 — 2026-11-28

### TV

- Home shelf headings sit beside their cards, so artwork comes into view before the heading. The shorter spotlight shows more of the first shelf on launch, and moving down with the remote brings the whole shelf into view.
- Page and section headings use a consistent style across the TV catalog. The MEDIA! wordmark matches the teal and lime green sidebar logo.

## 0.1.349 — 2026-11-28

### TV

- Android TV stays signed in without a fixed expiry. Reopen the app after updating to keep an existing valid session. If it already expired, sign in once more.
- Signing out on the TV or changing the server password revokes the saved session. Regular browser sessions still expire after 30 days.

## 0.1.348 — 2026-11-28

### TV

- Play/Pause highlights only when the remote is focused on it. The Subtitles icon still shows when captions are on, without looking focused.
- The Now Showing wordmark reads **MEDIA!** on its own.

### UI

- Homepage section headings on web and TV use consistent colors, icons, and spacing.
- The exclamation point in MEDIA! matches the Android TV launcher's lime green across wordmarks and icons. The native pairing screen and launcher banner changes require a new Android TV build.

## 0.1.347 — 2026-11-28

### TV

- **Now Showing** puts your most recent unfinished movie or episode at the top of Home with its artwork, playback progress, and time left. Press Select to resume, or press Down to browse the new widescreen shelf of recent additions.
- When nothing is in progress, Home spotlights a recent addition instead. The update works with the existing Android TV app.

## 0.1.346 — 2026-11-28

### UI

- Long movie titles scroll back and forth when you hover over a poster on web or TV, or focus it with a keyboard or TV remote. Titles that fit stay still.

### Playback

- Web and TV no longer switch to a transcode based on detected frame rate. Saved quality choices and TV-specific playback fallbacks still apply.

## 0.1.345 — 2026-11-25

### Fix

- **Release** — Bring the page header back into view on TV
- Press Up to return to the first row and reveal the header while keeping the current button focused.

## 0.1.344 — 2026-11-25

### Fix

- **Release** — Keep seek previews on screen and prioritize new imports
- Seek thumbnails stay fully visible when scrubbing near the start or end of a video on TV and web.
- While playback is idle, the server generates missing previews for the newest movies and episodes first. New imports move ahead of the backlog.

## 0.1.343 — 2026-11-25

### Changes

- **Release** — Restore the grid background on TV browse screens
- A subtle teal grid returns to the TV catalog. It scales cleanly at 1080p and 4K and stays out of loading screens and playback.

## 0.1.342 — 2026-11-25

### Fix

- **Release** — Keep same-title movies and shows separate by year
- Movies and TV shows with the same title appear as separate results when their filename or folder includes the release or premiere year. Exact title matches appear first in Search.
- Rescan libraries to recover previously combined titles when the files identify the different years.

## 0.1.341 — 2026-11-25

### Added

- **Release** — Generate timeline and chapter previews while playback is idle
- The server fills in missing previews for movies and TV episodes one file at a time. When playback starts, the worker stops and retries the interrupted file when the server is idle again.
- New previews use compact WebP sprites when supported, with an optimized JPEG fallback. Existing previews are reused and survive routine transcode cleanup.

## 0.1.340 — 2026-11-25

### Changes

- **Release** — Sharper playback controls on 4K TVs
- TV playback now uses solid play and pause icons, numbered 10-second rewind and 30-second forward arrows, and a higher-contrast timeline with a larger playhead.
- The toolbar scales for full-resolution 4K browsers while keeping its usual proportions on Android TV. No new TV APK is required.

## 0.1.339 — 2026-11-24

### Added

- **Release** — Chapters on web and TV, plus hold-to-scrub
- Open **Chapters** in the player to jump to any chapter embedded in the video. The picker opens on the current chapter and shows titles, timestamps, and thumbnails when available. Chapter marks and titles also appear as you scrub the timeline.
- On TV, hold Left or Right with the controls hidden to preview farther into the video. Hold longer to move faster, release to seek once, or press Back to cancel. Quick taps still skip 10 seconds back or 30 seconds forward.
- Chapters only need the server update. Hold-to-scrub on Android TV also requires APK 1.5.34.

## 0.1.338 — 2026-11-24

### Fix

- **Release** — Make TV remote skips immediate and easier to see
- One press starts a skip immediately: Left goes back 10 seconds and Right goes forward 30 seconds. Quick follow-up taps stack, with an on-screen arrow and the running total.
- The TV and web scrubbers clear the buffered bar as soon as a seek is committed and redraw it when data arrives for the new position.
- Update to Android TV APK 1.5.33 alongside the server to remove the native seek delay.

## 0.1.337 — 2026-11-24

### Fix

- **Release** — Keep TV shows ordered by their original import date
- Scanning, adding, or replacing episodes no longer moves an existing show to the top of Recently Added. The update restores the original order for shows that were bumped.
- Movie quality upgrades still move to the top of Recently Added.

## 0.1.336 — 2026-11-24

### Fix

- **Release** — Remove deleted videos from the catalog
- When the last video file for a movie or show is deleted, MEDIA removes its catalog entry, so it no longer appears in Search, Favorites, or Recently Added. Titles stay listed while another version or episode is available.
- A short cleanup delay lets a replacement file keep the existing title and favorite during a quality upgrade.

## 0.1.335 — 2026-11-24

### Fix

- **Release** — Bring replaced videos back to Recently Added
- When you replace a movie with a different quality version, the same title moves to the top of Recently Added on Home and on the full list. This works whether you keep the filename or change it.
- Replacing an episode moves its show up too. Rescanning unchanged files keeps the existing order.

## 0.1.334 — 2026-11-24

### Fix

- **Release** — Make Back faster across TV pages
- TV Back restores the previous page in place and skips old playback entries. Back from a title still restores the Search query and selected result.
- Android TV APK 1.5.32 keeps voice search, Watch Next, and cast navigation in the current app session. The first Back press in the Search editor closes both the editor and keyboard.

## 0.1.333 — 2026-11-24

### Fix

- **Release** — Fix TV Back navigation and the search keyboard
- TV startup preserves browser history so Back from another page can restore Home without reloading it.
- When Home does reload, it becomes visible as soon as authentication is ready.
- The Android TV search keyboard stays open when the remote’s OK button is held. APK 1.5.31 opens the editor after OK is released.

## 0.1.332 — 2026-11-24

### Fix

- **Release** — Keep TV collection pages readable
- TV poster grids keep their shape on older WebViews. Long titles wrap to two lines, captions line up, and text scales on 4K layouts.
- Favorites waits for the selected filter’s results before showing its grid, so Movies and TV Shows stay separate when switching filters after paging.
- D-pad navigation follows the current grid columns after the display size changes.

## 0.1.331 — 2026-11-24

### Changes

- **Release** — Search with the TV remote
- Press OK to enter a title, use voice search on supported remotes, or pick a recent search. Back from a title restores the same query and poster.
- Exact and title-prefix matches come first. Results show the year and whether each title is a movie or TV show.
- Android TV APK 1.5.30 improves the system keyboard handoff and opens voice results when the app starts from a search.

## 0.1.330 — 2026-11-24

### Fix

- **Release** — Keep Home steady while the library updates
- Home updates its rows in place after scans and library changes, with one data request and no route refresh. The current rows stay visible while the update loads.
- Playback progress and individual title updates no longer expire unrelated catalog pages.

## 0.1.329 — 2026-11-23

### Changes

- **Release** — Clearer seek bar focus on TV
- The TV seek bar is dimmer at rest and grows thicker and brighter when focused with the remote. The focus ring is gone.

## 0.1.328 — 2026-11-23

### Fix

- **Release** — Clear the stuck stream startup banner on desktop web
- The startup banner clears when playback begins. If a stream takes too long to start, the player offers Retry at the same position or lets you switch quality.

## 0.1.327 — 2026-11-15

### Changes

- **Release** — Oscilloscope-style theme music waveform
- The theme music visual on title pages (web and TV) is now a thin, continuous waveform trace instead of frequency bars: sharp crests, rounded troughs, and a vertical mark at each main crest, in the existing teal-to-lime gradient. The trace locks to the start of each cycle so it holds steady, eases between frames, and scales quiet themes up so their shape stays visible.

## 0.1.326 — 2026-11-15

### Fix

- **Release** — Restore installs on Node 20.18 and symlinked install paths
- 0.1.324's dependency upgrades pulled in ESM-only `cookie@2` (via Fastify's `light-my-request`) and `content-disposition@3` (via `@fastify/static`), so the API crashed on start on Node versions before 20.19. In-app updates to 0.1.324/0.1.325 failed mid-build and left the old web server serving files that no longer existed (500s on every script and stylesheet). `light-my-request` is now pinned to 6.6.0 and `@fastify/static` to 10.1.3, which keep the security fixes and load on Node 20.18.
- `packages/shared` now declares `@types/node`; fresh installs failed to type-check it after the Vitest upgrade.
- The public gateway no longer exits immediately when started through a symlinked install directory.

## 0.1.325 — 2026-11-15

### Changes

- **Release** — Per-client login lockouts behind the proxy, API port closed to the network
- Login lockouts now count against each visitor's real IP instead of one shared bucket for everything coming through the gateway or Next.js, so someone guessing passwords locks out only themselves. Forwarded addresses are trusted only from the local gateway/Next on the same machine, so remote clients can't spoof `X-Forwarded-For` to dodge or redirect a lockout. The internal API process (port + 1, default 8097) now listens on `127.0.0.1` only, since just the gateway and Next.js on the same host ever call it.

## 0.1.324 — 2026-11-15

### Changes

- **Release** — Security dependency upgrades
- Upgraded Fastify (5.12.8), `@fastify/static` (10), `drizzle-orm` (0.45), `sharp`, Next.js (16.4.6), `js-yaml`, and the test tooling (Vitest 5, happy-dom 21, drizzle-kit) to clear 60 of 61 known advisories, including a Fastify authentication bypass via malformed URLs, `@fastify/static` path traversal, a Drizzle SQL identifier injection, and image-library flaws in `sharp`. The one remaining moderate advisory is in drizzle-kit's dev-only esbuild loader.

## 0.1.323 — 2026-11-15

### Changes

- **Release** — Streams skip the web server on reverse-proxy installs
- When `public_prefix` is set, the public gateway now sends `/api` requests (including direct play, HLS segments, subtitles, and offline downloads) straight to the API server instead of through Next.js's rewrite proxy. This removes an extra hop for every video byte. Pages, images, and assets still go through Next.js, unprefixed `/api` keeps working for Android TV pairing, and `X-Forwarded-Host`/`X-Forwarded-Proto` from Apache/nginx are passed through so Chromecast still gets HTTPS stream URLs.

## 0.1.322 — 2026-11-14

### Changes

- **Release** — Leaner catalog payloads for faster lists everywhere
- Home, Recently Added, library grids, favorites, decks, search, and related now return only the fields a poster tile actually renders (id, title, year, poster/backdrop, type) instead of every column (overview, codecs, genres, ratings, ids, timestamps). Dropping the episode/movie synopses alone removes the bulk of each row, so catalog lists are much smaller and load faster — on top of the response compression added in 0.1.320.

## 0.1.321 — 2026-11-14

### Changes

- **Release** — Reliable one-command server deploys
- Added `scripts/deploy-server.sh` (`pnpm deploy`) that fetches the target ref on the remote host and runs the existing socket-aware `restart-prod.sh --rebuild`, then health-checks before finishing. This stops the old stack by listening socket rather than best-effort process matching, so a stale old build can no longer keep serving after an update. Handles detached-HEAD checkouts and the correct public-prefix rebuild automatically.

## 0.1.320 — 2026-11-14

### Changes

- **Release** — Compress API responses for faster loads
- The server now gzip/brotli-compresses catalog and metadata JSON (home, recently added, library grids, media detail, related). These payloads shrink roughly 65–70% on the wire, so pages load noticeably faster — especially on the TV over the LAN. Video, HLS, and image streams are left uncompressed so playback and seeking are unaffected.

## 0.1.319 — 2026-11-14

### Changes

- **Release** — Remove the "Seen" badge from posters
- Dropped the "Seen" badge that appeared on watched posters in the home rows and catalog grids (both TV and web). The resume progress bar on in-progress titles is unchanged.

## 0.1.318 — 2026-11-14

### Changes

- **Release** — Even smaller TV show payloads (slim mode)
- The TV episode list doesn't display episode synopses, which were about half the remaining payload. The TV now requests a "slim" media response that omits episode overviews, cutting a long series (e.g. 176 episodes) from ~160KB down to ~37KB for much faster navigation. The web/desktop page still gets full overviews.

## 0.1.317 — 2026-11-14

### Changes

- **Release** — Much smaller TV show payloads for faster page loads
- The media detail API was sending every episode's full record (file paths, codecs, sizes) plus its entire subtitle list for all seasons at once — ~160KB and 176 episodes for a long series, which made TV show pages slow to open. It now sends only the fields the page uses (title, overview, duration, still, watch progress), cutting the payload dramatically. Playback still fetches file/subtitle details on demand.

## 0.1.316 — 2026-11-14

### Changes

- **Release** — Faster TV show page navigation
- Episode stills now lazy-load below the fold instead of all at once, so opening a show (especially a long season) no longer decodes every thumbnail up front — the main cause of slower navigation on TV. The per-episode action buttons were also made stateless/lighter to cut hydration cost.

## 0.1.315 — 2026-11-14

### Changes

- **Release** — TV show page: better episode navigation, actions, and previews
- Fixed the TV show page opening with focus on the last episode of a fully-watched series, which made pressing Down jump straight past the episode list to "More series in your library". It now starts at the top of the list.
- Redesigned the per-episode actions revealed with Right into polished pill buttons, and added a "Mark watched / unwatched" toggle alongside "Start from beginning" (available on every episode).
- Fixed the stretched still image in the "Next episode" preview popup on Android TV — the 16:9 box now gets an explicit height so the WebView can't collapse it.

## 0.1.314 — 2026-11-14

### Changes

- **Release** — Clearer watched episodes and smoother TV show navigation
- TV show media pages now clearly mark watched episodes with a check badge, a "Watched" label, and a dimmed title (previously a finished episode was indistinguishable from an unwatched one), plus a per-season "X of N watched" count.
- Android TV: pressing Down on a TV show page now moves to the next episode instead of jumping down the list. The per-episode "Start from beginning" restart no longer sits in the Up/Down scroll order — it's revealed only when you press Right on an episode (and hidden again on Left or any vertical move), matching the subtitle track behavior.

## 0.1.313 — 2026-11-14

### Changes

- **Release** — Sleeker seek previews, matched across TV and web
- Refined the scrubber thumbnail preview: softer rounded corners and shadow, a subtle ring instead of a hard border, and the timestamp now sits in a gradient overlay on the thumbnail (modern-player style) instead of a separate bar below it. The Android TV preview uses the same component and now shows a larger thumbnail that matches the web player.

## 0.1.312 — 2026-11-14

### Changes

- **Release** — Fix small backward jump when resuming an HLS stream
- The resume/restart offset for transcoded and remuxed streams was floored to a whole second, dropping up to ~1s of position every time the stream rebuilt (e.g. resuming after a long pause, a quality switch, or a stall recovery). The offset now keeps millisecond precision so playback resumes at the exact position. (This addresses the sub-second portion of the "skips too far back after pausing" behavior; larger keyframe-related jumps on the remux path are tracked separately.)

## 0.1.311 — 2026-11-13

### Changes

- **Release** — Fix: never transcode 4K HEVC on juddery-decoder TVs (regression from 0.1.310)
- 0.1.310's HEVC→H.264 transcode for juddery-decoder devices incorrectly caught 4K HEVC too, forcing an expensive 2160p re-encode (and downscale) on titles that should direct-play at source resolution. The juddery-decoder transcode is now scoped to non-4K HEVC only; 4K HEVC always direct-plays. No APK change required.

## 0.1.310 — 2026-11-13

### Changes

- **Release** — TV: transcode HEVC to H.264 only on devices with a juddery HEVC decoder — APK 1.5.29
- Replaces the HEVC→remux attempt from 0.1.309, which did not help: on-device measurement showed remux keeps the same HEVC decoder, which on some panels (e.g. Hisense "songshan"/MStar) delivers frames unevenly (~62ms avg / ~418ms max flip gaps on 23.976fps) regardless of delivery path. Only re-encoding to H.264 paces cleanly (~41.7ms). The TV app now reports whether its HEVC decoder is reliable; HEVC is transcoded to H.264 only on known-juddery devices, and every other device keeps zero-CPU direct play. Dolby Vision and non-HEVC codecs are never affected. Requires reinstalling the TV APK.

## 0.1.309 — 2026-11-13

### Changes

- **Release** — TV: smoother HEVC playback via HLS remux (no transcode)
- HD HEVC (h265) MKV now plays through HLS remux on the Android TV native player instead of progressive direct play. Direct play of HEVC on these TV decoders produced uneven display-flip pacing (measured frame gaps up to ~400ms on 23.976fps content) that looked like stutter, even though the stream was fully buffered. Remux copies the HEVC bitstream (no re-encode, near-zero server CPU) through the segmented path with regenerated timestamps, which paces cleanly and preserves full quality. 4K HEVC, Dolby Vision, H.264, and other codecs stay on direct play.

## 0.1.308 — 2026-11-12

### Changes

- **Release** — TV: match display refresh rate to the video (fixes 24fps judder) — APK 1.5.27
- The Android TV app now switches the display to a refresh rate that matches the content frame rate (e.g. 23.976/24fps → 24Hz, 25fps → 50Hz) instead of force-fitting film-rate video onto a 60Hz panel. This removes the recurring 3:2-pulldown judder that looked like stuttering during direct play, especially on slow pans. Requires reinstalling the TV APK.

## 0.1.307 — 2026-11-12

### Changes

- **Release** — Smoother direct play on busy/shared storage
- Direct-play streaming now reads ahead of the player into a bounded in-memory buffer instead of reading the file on demand. A transient disk stall on contended storage is absorbed by the buffer so the player's buffer doesn't drain into a stutter. Byte-range behavior is unchanged; readahead is capped per stream so concurrent playback can't balloon memory.

## 0.1.306 — 2026-11-12

### Changes

- **Release** — Faster theme music, bounded logs, and dead-code cleanup
- Theme music no longer blocks the media-detail response: `/api/media/:id/theme` serves the cached file instantly or returns 404 fast and fetches in the background. Titles with no theme are now remembered (via a new `theme_checked_at` marker) instead of re-running the full fanart.tv/ThemerrDB/yt-dlp chain on every page view, with in-flight deduplication so a burst of requests triggers at most one fetch.
- The server log is now trimmed to the last 30 days (daily, at startup) instead of growing without bound; configurable via `MEDIA_LOG_RETENTION_DAYS`.
- Removed unused dead code (`isPrerenderBuildPath`, `statOrNull`).

## 0.1.305 — 2026-11-12

### Changes

- **Release** — Clean up subtitles that are no longer tied to a video
- Subtitles for a removed video are now fully deleted — both the database row and the cached .vtt file on disk — instead of leaving orphaned files behind. `deleteSubtitle` now also removes embedded subtitle cache files (previously only online downloads were cleaned up).
- Added an orphaned-subtitle sweep that runs at startup and after each scan: it removes subtitle rows whose video no longer exists and stray cache files on disk, while never touching external sidecar files next to your media.

## 0.1.304 — 2026-11-12

### Changes

- **Release** — Faster thumbnail sprites and no more duplicate shows
- Rewrote the scrubber-preview sprite generator to seek to each frame instead of decoding the whole file, so generation cost scales with the thumbnail count (capped at 240) rather than runtime — a multi-hour title now finishes in seconds instead of minutes, at a lowered CPU/IO priority so it can't starve library scans.
- Fixed a race where concurrent episode ingests of a brand-new show could create the show twice (it showed up duplicated in "Recently Added" until a full scan). Show find-or-create is now serialized per show, and duplicate shows are also merged on startup.

## 0.1.303 — 2026-11-09

### Changes

- **Release** — Stop duplicate episodes from aliasing in-progress downloads
- Skip incomplete downloads during alias scans and dedupe duplicate episode rows left behind when a download was renamed after completing.

## 0.1.302 — 2026-11-08

### Changes

- **Release** — Never paint the body grid on TV, even if tv-mode is briefly absent
- ## Problem
- Never paint the body grid on TV, even if tv-mode is briefly absent (#36)

## 0.1.301 — 2026-11-08

### Changes

- **Release** — Speed up navigation, revalidation, and catalog queries
- ## Summary
- Speed up navigation, revalidation, and catalog queries (#35)

## 0.1.300 — 2026-11-08

### Changes

- **Release** — Make TV media hero fill the top half of the screen
- ## Problem
- Make TV media hero fill the top half of the screen (#34)

## 0.1.299 — 2026-11-08

### Changes

- **Release** — Stop TV Back from flashing the background grid
- ## Problem
- Stop TV Back from flashing the background grid (#33)

## 0.1.298 — 2026-10-30

### Playback
- **Quality** — each video starts on the original file. A quality you pick is remembered only for that video, on TV and the web

## 0.1.297 — 2026-10-30

### TV
- **Episodes** — a series episode shows the title and how much is left, with a progress bar on the still. The plot no longer fills the row

## 0.1.296 — 2026-10-30

### Performance
- **Home** — opening home reads recent watch history and deck counts instead of the whole library
- **Libraries** — library pages, related titles, and search skip extra full-library reads

## 0.1.295 — 2026-10-29

### Security
- **Login** — ten failed password attempts lock that client for 15 minutes. A successful sign-in clears the count. Browser and TV logins through the site share that lock
- **Server** — catalog reads between the site and the API use a secret created when the stack starts

### Performance
- **Home** — the homepage cache includes the catalog, so the first paint already has the rows

## 0.1.294 — 2026-10-29

### Fix
- **Navigation** — a one-off failure while opening a real page reloads that page instead of leaving the error screen up. The error screen stays only if the same page fails again

### Performance
- **Home** — homepage data and posters load in the background on other pages, and coming back paints from that cache instead of waiting on skeletons

### Playback
- **Subtitles** — the timing offset reads as earlier or later, and the controls stay available for the active subtitle
- **Subtitles** — on TV, left and right on the timing row step the offset and stay focused. Holding a direction repeats the step

### TV
- **Home** — returning home skips the spinner when the homepage was already loaded

## 0.1.293 — 2026-10-29

### Playback
- **Subtitles** — saving a subtitle happens one file at a time, and a new download replaces the previous online subtitle for that movie or episode
- **Subtitles** — web and TV can nudge the active subtitle earlier or later in 0.1 second steps, up to 30 seconds

## 0.1.292 — 2026-10-29

### Fix
- **Libraries** — adding a full TV series no longer takes the server down. Episodes import a few at a time, a bad file is skipped, and the app stays up if one import fails
- **Libraries** — a series folder that links back to itself is scanned once instead of walking until the process crashes

## 0.1.291 — 2026-10-24

### Playback
- **Completion** — finishing a movie immediately saves its final position before leaving the player, so the title page no longer shows a stale resume point

### TV
- **Media** — resumable movies and episodes use a direct Start from beginning button instead of a three-dot menu

## 0.1.290 — 2026-10-24

### TV
- **Media** — opening a title shows a poster, title, and episode skeleton while the page loads

## 0.1.289 — 2026-10-23

### Web
- **Loading** — opening a home, library, or title page that is not cached yet paints immediately. The data loads in the browser, and focusing or hovering the link starts that fetch before you open the page
- **Home** — continue watching loads its history in one pass instead of one lookup per row

### TV
- **Loading** — a slow page shows its spinner instead of staying blank until the 15 second startup cap

## 0.1.288 — 2026-10-23

### Web
- **Loading** — desktop and TV reuse cached home, library, and title data. Lists refresh after a minute, titles after five minutes, and a finished scan still clears them immediately

## 0.1.287 — 2026-10-23

### TV
- **Media** — the poster sits below the top of the screen, and the backdrop still fills that space up to the edge

## 0.1.286 — 2026-10-23

### TV
- **Navigation** — on-screen Back buttons are gone. The remote Back key still leaves a page, closes a panel, or exits playback
- **Media** — the title backdrop sits on the top edge of the screen

## 0.1.285 — 2026-10-23

### Playback
- **HLS** — if the encoder stops mid-title, playback continues from the next segment instead of restarting the playlist. A long TV scrub starts a new transcode at that position instead of stalling and jumping to the beginning

## 0.1.284 — 2026-10-22

### Playback
- **Options** — the three-dot menu uses filled dots and the app focus ring, and it opens clear of the episode card on desktop and TV

## 0.1.283 — 2026-10-22

### Playback
- **Quality** — cropped 1080p frames such as 1916×1076 and 1888×800 are labeled 1080p, and portrait 720×1280 stays 720p, on desktop and TV

## 0.1.282 — 2026-10-21

### TV
- **Media** — movie and series pages no longer leave a blank strip above the poster. The title sits beside the artwork

## 0.1.281 — 2026-10-21

### TV
- **Playback** — resuming a movie no longer fails while the player clears the previous picture. The decoder can attach, and a black shutter covers the screen until the new frame is ready

## 0.1.280 — 2026-10-21

### Web
- **Media pages** — builds no longer pre-render every title. The first open shows a loader, on desktop and TV, then the page stays cached for 5 minutes

## 0.1.279 — 2026-10-21

### TV
- **Navigation** — pressing a title opens its page again
- **Playback** — the picture shows as soon as it is ready instead of staying blank

## 0.1.278 — 2026-10-21

### Playback
- **Next episode** — the player no longer flashes the episode that just finished while the next one starts, on desktop and TV

## 0.1.277 — 2026-10-21

### Playback
- **Quality** — rapid pauses no longer count as stutter, so desktop and TV do not switch quality on their own

## 0.1.276 — 2026-10-21

### TV
- **Playback** — the screen stays on while a title is playing, including buffering and resume, so the TV does not sleep mid-watch
- **Media** — movie and series pages no longer leave an empty band above the title
- **Login** — the sign-in card keeps its padding on TV

## 0.1.275 — 2026-10-06

### Fix
- **Seasons** — repeated chips for the same season, such as four Season 6 buttons, collapse into one season on desktop and TV
- **Continue Watching** — movies and episodes left during the credits leave the row, including titles you already finished

### TV
- **Playback** — opening a title left in the credits starts from the beginning instead of resuming into the credits

## 0.1.274 — 2026-09-22

### Changes

- **Release** — Keep TV controls hidden after remote skip
- Prevent TV video controls from reopening after a left/right remote skip.
- Stop 4K remux handoff from crashing the TV app.

## 0.1.273 — 2026-09-15

### Changes

- **Release** — Restore TV skip feedback
- ## Summary
- Restore TV skip feedback (#32)

## 0.1.272 — 2026-09-14

### Changes

- **Release** — Add watched state and playback options
- ## Summary
- Add watched state and playback options (#31)

## 0.1.271 — 2026-09-14

### Changes

- **Release** — Fix TV countdown navigation and playback resume
- ## Summary
- Fix TV resume and countdown navigation (#30)

## 0.1.270 — 2026-09-13

### Changes

- Include remaining TV playback updates
- Redesign TV skip feedback

## 0.1.269 — 2026-09-13

### TV
- **Playback** — reduce brief 4K buffering pauses by using larger progressive HTTP ranges while preserving the device memory ceiling

## 0.1.268 — 2026-09-11

### TV
- **Watch** — make short UHD scrubber buffer ahead visible on long titles instead of looking stuck at the playhead
- **Playback** — blend device memory more fully for buffer sizing and report ahead from the stronger ExoPlayer signal (APK 1.5.23)

## 0.1.267 — 2026-09-11

### TV
- **Playback** — size ExoPlayer buffers from the TV's available heap and system memory for all titles, not fixed worst-case constants (APK 1.5.22)

## 0.1.266 — 2026-09-11

### TV
- **Watch** — add Play now on the inline next-episode card so you can start immediately
- **Playback** — raise the UHD ExoPlayer buffer band and stall threshold so 4K titles buffer less often without bringing back OOM crashes (APK 1.5.19)

## 0.1.265 — 2026-09-10

### Fix
- **Web** — clicking an episode still or title on a series page opens playback again

## 0.1.264 — 2026-09-10

### TV
- **Home** — slightly smaller posters with clearer row and section gaps so catalog rows breathe on 1080p

## 0.1.263 — 2026-09-10

### TV
- **Back** — never reopen a leftover watch entry; return to the previous menu instead
- **Watch** — show an inline next-episode card in the last 15 seconds with Cancel, instead of a full-screen takeover

## 0.1.262 — 2026-09-09

### TV
- **Focus** — unify selected vs focused states across nav, chips, buttons, cards, and watch controls
- **Favorite** — use the shared selected state instead of a separate accent style

## 0.1.261 — 2026-09-08

### Fix
- **Web player** — restore stable z-order so poster, video, chrome, and menus stack correctly

### TV
- **Playback** — keep the existing TV watch layering; desktop stacking fixes stay scoped to `data-watch-player`

## 0.1.260 — 2026-09-08

### TV
- **Navigation** — stop soft Back from watch from flashing a bordered Loading chip; route loading is a quiet page fill instead

## 0.1.259 — 2026-09-08

### TV
- **Performance** — trust SSR seeds for Recent and Favorites instead of wiping the catalog cache on every open
- **Home** — seed the client home cache from SSR without undoing progress-save invalidation
- **Status** — poll scan status every 60s on TV when idle, and pause while the app is hidden

### Fix
- **Auth** — reuse a short-lived auth status result across HTML navigations so soft navs skip a forced no-store round trip

## 0.1.258 — 2026-09-08

### TV
- **Watch** — show the title poster while native playback is still loading

### UI
- **Subtitles** — keep Remove pinned to the right of each track so it stays clickable

## 0.1.257 — 2026-09-07

### Playback
- **Quality** — stop healthy Original playback from auto-switching to a transcode; only escalate when playback actually falls behind

## 0.1.256 — 2026-09-07

### UI
- **Downloads** — show offline download controls only on phones and tablets

## 0.1.255 — 2026-09-07

### TV
- **Playback** — stop large 4K titles from crashing the TV app with out-of-memory errors (APK 1.5.18)

### Fix
- **Playback** — pass source resolution to the native player so HD keeps a longer buffer while UHD stays capped

## 0.1.254 — 2026-09-04

### Fix
- **PWA** — Home Screen installs open under `/media-app` (or your public prefix) instead of the site root

## 0.1.253 — 2026-09-04

### Changes

- **Release** — Add iPhone PWA install and compressed offline downloads
- Install MEDIA! as a Home Screen app and download highly compressed copies to watch without the server.

## 0.1.252 — 2026-09-04

### UI
- **PWA** — Add MEDIA! to the iPhone Home Screen (Share → Add to Home Screen) or install it on Android
- **Downloads** — save a highly compressed copy (under 500 MB) to the phone and watch it offline
- **Downloads** — see each title’s size and remove copies from this device without touching the server library

### Playback
- **Watch** — play the downloaded file when one is on the device, including with no network

### Settings
- **Downloads** — show how much space saved titles use on this phone

## 0.1.251 — 2026-09-03

### TV
- **Navigation** — remote Back starts in the WebView immediately instead of waiting on a native round-trip
- **Posters** — keep artwork in cache so titles and Back are not empty tiles
- **Home** — prefetch the focused destination so OK is not a loading spinner

### Performance
- **Images** — serve cached `/api/images` files directly so preload and on-screen posters share one cache key

## 0.1.250 — 2026-09-03

### TV
- **Home** — publish a Continue watching channel so sideloaded MEDIA! can show on a real Google TV (Play Next stays certified-apps only)
- **Home** — keep one Watch Next card per title instead of stacking duplicates on the emulator
- **Home** — tighten catalog rows so Favorites titles stay on screen
- **Posters** — marquee overflowing episode titles when a poster is focused

## 0.1.249 — 2026-09-02

### TV
- **Home** — tighten catalog rows so Continue Watching and Favorites both fit on screen

## 0.1.248 — 2026-09-02

### TV
- **Player** — Back on the highlighted progress bar keeps playing; only OK seeks

## 0.1.247 — 2026-09-02

### UI
- **Watch** — fade player controls after 3 seconds idle; keep them up while subtitle or quality menus are open

### Performance
- **Watch** — prefetch the title page while you play so leaving a movie is not a blank grid

### TV
- **Player** — same 3-second idle chrome fade, pinned while submenus are open
- **Player** — navigate away before stopping the stream so Back is not waiting on teardown

## 0.1.246 — 2026-09-02

### Playback
- **Quality** — keep the current picture playing while the next quality buffers, instead of going black

### TV
- **Player** — native playback overlaps the outgoing and incoming streams on a quality change

## 0.1.245 — 2026-09-02

### Changes

- **Release** — Only auto-change quality from FPS on a title’s first play
- High-fps / choppy-original auto quality now runs only the first time a title plays, on **TV and desktop**. After that, the last quality for that title — including any quality the user picks — is what plays next.
- Only auto-change quality from FPS on a title’s first play (#28)

## 0.1.244 — 2026-09-02

### Changes

- **Release** — Fix TV player controls missing on the second video
- ## Problem
- Show TV player controls on every title, not only the first. (#27)

## 0.1.243 — 2026-09-01

### Playback
- **Scrubber** — keep the web buffer bar in sync with remux/HLS instead of freezing at the playhead

### TV
- **Player** — same buffer-bar fix in the TV WebView player

## 0.1.242 — 2026-09-01

### TV
- **Remote** — D-pad arrows work on a real TV remote, not only the emulator keyboard

## 0.1.241 — 2026-09-01

### Fix
- **Subtitles** — stop Wyzie downloads from failing with “Invalid Wyzie download URL”

## 0.1.240 — 2026-09-01

### Settings
- **API keys** — add Wyzie for extra subtitle sources (SubDL, Podnapisi, and more)

### Playback
- **Subtitles** — search Wyzie during playback, alone or alongside OpenSubtitles

## 0.1.239 — 2026-09-01

### TV
- **Home** — history and heart icons on Continue Watching and Favorites
- **Home** — keep poster titles on screen with room under each row
- **Player** — unbind the last title when leaving watch so the next play starts clean

## 0.1.238 — 2026-09-01

### TV
- **Side nav** — Right from the rail returns to the poster that had focus, not the 2nd or 3rd title in the row

## 0.1.237 — 2026-09-01

### TV
- **Home** — tighten catalog row spacing so Favorites sits under Continue Watching

## 0.1.236 — 2026-09-01

### TV
- **Side nav** — hide the left rail until Left has nowhere else to go
- **Setup** — enter the server password on the pairing screen when the server requires one
- **Logo** — size the M! mark to match the rail icons

## 0.1.235 — 2026-09-01

### Changes

- **Release** — Fix TV player Up/Down chrome reveal and black screen on open
- The submenu D-pad fix (#24) could swallow Up/Down after the transport bar was hidden, and native playback could drop the WebView overlay before ExoPlayer had a frame — a black screen with no way to bring chrome back.
- Fix TV player Up/Down chrome reveal and black screen on open (#26)

## 0.1.234 — 2026-09-01

### Changes

- **Release** — Wait 5 seconds of Original playback before switching to transcode
- ## Problem
- Wait 5 seconds of original playback before switching to transcode (#25)

## 0.1.233 — 2026-09-01

### Changes

- **Release** — Fix TV player submenu D-pad so subtitle and quality menus can be navigated
- ## Problem
- Fix TV player submenu D-pad so subtitle and quality menus can be navigated (#24)

## 0.1.232 — 2026-09-01

### Changes

- **Release** — Fix TV player D-pad: stop catalog nav from stealing Left/Right
- ## Problem
- Fix TV player D-pad: stop catalog nav from stealing Left/Right (#23)

## 0.1.231 — 2026-09-01

### Changes

- **Release** — Always inject TV D-pad onto the focused player control
- The last APK change stopped injecting D-pad while the control bar was visible, so the WebView could “handle Left/Right natively.” On this TV, those real key events never reach JavaScript. Play/Pause still worked because those keys are always injected.
- Always inject TV D-pad onto the focused player control (#22)

## 0.1.230 — 2026-09-01

### Changes

- **Release** — Restore TV Left/Right movement between player control buttons
- After the skip-icon and overlay-key work, D-pad Left/Right on the **visible** TV control bar no longer moved between Play, skip, subtitles, quality, and display. Up/Down and scrubber seeking still worked.
- Restore TV Left/Right movement between player control buttons (#21)

## 0.1.229 — 2026-09-01

### Changes

- **Release** — Show a fading skip icon on TV D-pad left/right
- When the TV control bar is hidden, D-pad Left/Right skip 10s back or 30s forward. That used to open the full transport chrome.
- Show a fading skip icon on TV D-pad left/right (#20)

## 0.1.228 — 2026-09-01

### Changes

- **Release** — Fix TV player controls: Up/Down reveal chrome again
- Player chrome on TV stopped responding to Up/Down after native playback hid the WebView.
- Fix TV player chrome so Up/Down reveal controls again (#19)

## 0.1.227 — 2026-09-01

### Changes

- **Release** — Preload next-episode artwork before the watch page finishes
- Next-episode stills were requested at quality 85, which Next 16 rejects (`images.qualities` is `[75, 80]`). The early preload therefore 400’d, and the up-next overlay plus the next watch poster each requested a different `w`/`q` than the warmer.
- Preload next-episode artwork before the watch page finishes (#18)

## 0.1.226 — 2026-09-01

### Changes

- **Release** — Review and test TV video player remote, seek, and back policy
- Full review of the TV video player: remote, seek/skip/scrub, menus, back stack, native overlay, and start-over.
- Extract and test TV player remote, seek, and back policy (#17)

## 0.1.225 — 2026-09-01

### Changes

- **Release** — Add Start from beginning on TV media pages and the player
- Resume-only titles had no way to restart from the beginning on TV. The earlier start-over work never landed on main.
- Add Start from beginning on TV media pages and the player (#16)

## 0.1.224 — 2026-09-01

### Changes

- **Release** — Fix TV player option switching and scrubber seek
- Recent skip/seek work made D-pad left/right always skip while the TV control bar was visible. That blocked moving between Play, skip, subtitles, quality, and display mode.
- Fix TV player D-pad option switching and scrubber seek commit (#15)

## 0.1.223 — 2026-08-31

### Changes

- **Release** — Fix TV watch controls never appearing on native playback
- ## Problem

## 0.1.222 — 2026-08-31

### Changes

- **Release** — Fix CI TypeScript error in TV spatial nav skip deferral
- ## Problem
- Fix TypeScript key narrowing in TV spatial nav skip deferral (#13)

## 0.1.221 — 2026-08-31

### Changes

- **Release** — Fix TV watch controls reveal and skip/seek reliability
- ## Problem
- Fix TV watch controls reveal and skip/seek reliability (#12)

## 0.1.220 — 2026-08-31

### Changes

- **Release** — Fix TV watch controls blocked during buffering
- ## Summary
- Fix TV watch controls blocked during buffering (#11)

## 0.1.219 — 2026-08-31

### Changes

- **Release** — Persist TV playback quality and subtitle selection
- ## Summary
- Persist TV playback quality and subtitle selection (#10)

## 0.1.218 — 2026-08-31

### Changes

- **Release** — Show notice when FPS-based quality switch occurs
- ## Summary
- Show notice when FPS-based quality switch occurs (#9)

## 0.1.217 — 2026-08-31

### Changes

- **Release** — Add Start from beginning on media pages with saved progress
- ## Summary
- Add Start from beginning on media pages with saved progress (#8)

## 0.1.216 — 2026-08-31

### Changes

- **Release** — Fix TV subtitle menu vertical navigation between track rows
- ## Problem
- Fix TV subtitle menu vertical navigation between track rows (#7)

## 0.1.215 — 2026-08-31

### Changes

- **Release** — Fix TV instant skip on D-pad and native HLS seeks
- ## Root cause (TV)
- Fix TV instant skip on D-pad and native HLS seeks (#6)

## 0.1.214 — 2026-08-31

### Changes

- **Release** — Fix video seeking (skip back/forward) on TV and web
- ## Problem
- Fix video seeking (skip back/forward) on TV and web (#5)

## 0.1.213 — 2026-08-31

### Changes

- **Release** — Fix video seeking (skip back/forward) after stream restarts
- ## Problem
- Fix video seeking after stream restarts and backward skips (#4)

## 0.1.212 — 2026-08-31

### Changes

- **Release** — Add GitHub workflow to release on PR merge to main
- ## Summary
- Add release workflow on PR merge to main
- Fix Dolby Vision test dynamicRange type for typecheck
- Auto-switch to equal-resolution transcode for low playback FPS
- Reveal TV subtitle Remove action on right arrow
- Hide duplicate DOM subtitles when native TV player is active
- Fix TV watch controls auto-hiding without back press

## 0.1.211 — 2026-08-24

### TV

- **Player** — D-pad arrows show playback chrome again; spatial nav no longer swallows the first remote press while controls are hidden

## 0.1.210 — 2026-08-23

### Web

- **Home** — new titles appear after a library add without searching; catalog cache is tagged and revalidated through the public prefix

### TV

- **Series page** — restore living-room hero, chips, and episode rows so the list fits a 1080p WebView
- **Subtitles** — keep captions on for the whole file: load large tracks by URL, keep the picker open through rebuffers, and don't clear dialogue on HLS reload

## 0.1.209 — 2026-08-23

### TV

- **Catalog** — restore living-room poster and type scale; `tv-4k` no longer inflates layout on a 1920 CSS-pixel WebView
- **Subtitles** — swap caption tracks on a native overlay instead of re-preparing ExoPlayer, so switching stays instant

## 0.1.208 — 2026-08-19

### Web

- **Home** — remove the decorative LIB/TTL/META telemetry chips from the hero; library counts and metadata status already live elsewhere

## 0.1.207 — 2026-08-19

### TV

- **Up next** — end-of-episode countdown uses the next episode still (series art as fallback) instead of a black screen, with a 16:9 preview, countdown ring, and 10-foot Play now / Cancel targets


## 0.1.206 — 2026-08-19

### TV

- **Catalog** — 10-foot scale across Home, Browse, Search, libraries, and title pages: larger posters, type, and remote targets, solid focus borders, and D-pad-reachable search and match overlays (player unchanged)

## 0.1.205 — 2026-08-19

### Fix

- **Cast** — try an HTTP stream URL first so Chromecast can fetch media when it cannot verify a new Let's Encrypt Generation Y (YR1) HTTPS certificate

## 0.1.204 — 2026-08-19

### Fix

- **Cast** — load only the video URL on Chromecast (no poster, subtitles, or start offset) and stop killing the Cast session on failure, which was aborting playback before the TV fetched the stream

## 0.1.203 — 2026-08-19

### Fix

- **Cast** — Chromecast stream URLs always include the reverse-proxy prefix (`/media-app`) and CORS is `*` without credentials, so the TV can fetch media instead of aborting or hitting the site root

## 0.1.202 — 2026-08-19

### Fix

- **Cast** — Chromecast from an HTTPS reverse-proxy URL now gives the TV that same HTTPS stream address, instead of HTTP media the built-in receiver refuses to load

## 0.1.201 — 2026-08-19

### TV

- **Login** — keep D-pad spatial nav on the password overlay after the library is unmounted until unlock, so a logged-out TV can still focus the field and submit

## 0.1.200 — 2026-08-19

### Fix

- **Build** — allow the password-gate SSR splash in prerender checks so a release can finish after the login rewrite

## 0.1.199 — 2026-08-19

### Fix

- **Web bundle** — keep prerendered HTML in sync with `_next/static` chunk hashes in the standalone build so JS/CSS no longer 500 after a release

## 0.1.198 — 2026-08-19

### Fix

- **Password gate** — logged-out browsers and TVs no longer receive cached library HTML (titles and posters). Unauthenticated page requests are rewritten to a data-free sign-in page, then fully reload after unlock

## 0.1.197 — 2026-08-19

### TV

- **Catalog pages** — Recently Added, Continue Watching, Favorites, libraries, Search, and Browse use a 10-foot layout: large title, bigger posters (~6 across on 1080p), and couch-readable chrome instead of a compact website header

## 0.1.196 — 2026-08-18

### Settings

- **Download aliases** — describe the scan as a download folder, not torrents specifically

## 0.1.195 — 2026-08-18

### Settings

- **Download aliases** — point MEDIA! at a torrent download folder, scan for media files that do not yet have a library symlink, deselect what you do not want, then create the missing aliases

## 0.1.194 — 2026-08-18

### TV

- **Login** — password overlay is a D-pad target again, so a logged-out TV can focus the field, open the keyboard, and unlock

## 0.1.193 — 2026-08-09

### TV

- **Playback (APK 1.5.15)** — progressive streams use 4MB chunked HTTP Ranges (45s read timeout) so a hung unbounded Range cannot drain the forward buffer; transfer-stall watchdog reopens after 12s with no bytes
- **Diagnostics** — structured `MediaPlaybackDiag` logs (buffer ahead, LoadControl pause/resume, HTTP Range open/close/throughput, buffering enter/exit); pull with `scripts/tv-playback-logs.sh`

## 0.1.192 — 2026-08-09

### Fix

- **Settings** — stop library/deck/favorite/subtitle deletes (and other body-less API calls) from failing with Fastify “Bad Request” when `Content-Type: application/json` was set with an empty body

## 0.1.191 — 2026-08-09

### TV

- **Playback (APK 1.5.13)** — `TimeBandLoadControl` fixes mid-play BUFFERING on progressive/high-bitrate: DefaultLoadControl was stopping at the byte target once buffer hit min, collapsing the 108–116s band into Range cancel/reopen thrash; loading now pauses only at max buffer time
- **Watch UI** — match transport controls, status chips, menus, and title/meta chrome to the scrubber’s teal/dark language (desktop + TV)

## 0.1.190 — 2026-08-09

### TV

- **Playback (APK 1.5.12)** — mid-play stalls soft-recover at ~8s and fail through at ~16s (was 45s+); detect frozen READY/IDLE, not only BUFFERING; deeper ~110s drip buffer
- **Playback** — suppress stall soft-recovery for 12s after scrub/skip so post-seek Range/segment refills are not canceled (fixes laggy playback after skipping); coalesce rapid skip taps
- **Playback** — web mid-buffer watchdog (20s) as backup fail-through; skip coalesce + seek-suppress mirrored in the watch view

### Tests

- **Playback** — cover seek-stall suppress and continuous mid-buffer fail-through policies

## 0.1.189 — 2026-08-09

### TV

- **Playback (APK 1.5.10)** — tighten progressive/HLS LoadControl to a drip band (~90s / ~100s) so forward buffer stays steady instead of sawtoothing between wide min/max watermarks
- **Watch scrubber** — clearer rail/buffer/progress layers, larger white-ringed playhead, cleaner focus state, and tidier time readout (desktop + TV)

## 0.1.188 — 2026-08-09

### TV

- **Playback (APK 1.5.9)** — restore progressive LoadControl hysteresis (`75–100s`) with an explicit byte budget so HTTP/NAS Range streams stop thrashing at `min=max` watermarks; HLS keeps a short `90–120s` band
- **Playback** — after three mid-play rebuffers in three minutes, fail through to remux/HLS (brief underruns that recover never hit the 45s stall timer)
- **Playback** — lengthen ExoPlayer HTTP read timeout to 120s for slow progressive/NAS refills

### Playback

- **HLS** — soft playback-rate brake near a growing encode edge, and make stall wait-grow/nudge re-issue `play()` instead of only resetting timers
- **Server** — larger progressive stream read buffer (`8MB`) to keep disk/NAS reads warm between client refills

## 0.1.187 — 2026-07-27

### TV

- **Playback (APK 1.5.8)** — ExoPlayer progressive LoadControl uses continuous top-up (`min=max=50s`, Media3 defaults) so HTTP/NAS no longer idles between refills and mid-show underruns. HLS remux uses `min=max=90s` with a matching byte budget so the advertised forward buffer is actually reachable
- **Buffering UI** — debounce the mid-playback “Buffering…” overlay (~700ms) so sub-second ExoPlayer blips do not flash on screen

## 0.1.186 — 2026-07-24

### TV

- **Focus after login** — unlock no longer dumps focus on the sidebar Home button; home posters take focus, the shell is `inert` while locked, and D-pad recovers to content if WebView focus is lost
- **Playback (APK 1.5.6)** — ExoPlayer resumes buffering earlier and stays further ahead (HLS ~4 min / refill at 90s; progressive 90s / refill at 50s) so TV does not wait until the buffer is nearly empty

## 0.1.185 — 2026-07-24

### TV

- **Watch transition** — keep the nav rail mounted (invisible) on `/watch`, use a full-bleed black loading cover, and delay native WebView transparency until playback starts so media→player no longer reflows/shifts

## 0.1.184 — 2026-07-24

### TV

- **Playback (APK 1.5.5)** — tighten ExoPlayer progressive buffer (15–50s) so low-bitrate SD direct play does not idle HTTP/disk for ~90s after filling a 120s buffer — that refill stall hit symlink/NAS titles a couple minutes in every time. HLS keeps the deep 120s buffer. Latch SD GPU upscale so it is applied once per session.

## 0.1.183 — 2026-07-23

### TV

- **Playback** — stop defaulting SD/HD MKV/WebM to HLS remux on native ExoPlayer; that path buffered after ~2 minutes when the remux session fell behind. Prefer progressive direct play again; remux remains the stall/error fallback

## 0.1.182 — 2026-07-20

### TV

- **Playback** — remux SD/HD MKV/WebM on native ExoPlayer by default (video copy + AAC) to avoid progressive-stream stutter; 4K and Dolby Vision stay on direct play

## 0.1.181 — 2026-07-20

### Library

- **Match** — bust Next ISR and client caches immediately when applying a Fix match so the new listing paints on reload

## 0.1.180 — 2026-07-20

### Library

- **Match** — Fix match on media detail (desktop + TV): search by title/year or paste an IMDb link/`tt…` id, then apply the correct TMDB listing
- **Metadata** — store IMDb ids on media items; OpenSubtitles searches hash first, then identity (IMDb/TMDB/title) so unique rip hashes do not wipe good results

## 0.1.179 — 2026-07-20

### TV

- **Playback** — fix mid-play freezes that looked like permanent pauses: sticky native `ready` so rebuffers show a spinner; `resume()` re-prepares IDLE/errored ExoPlayer; buffering stalls fail through to remux/HLS instead of destructive seek+prepare
- **Playback** — subtitle hot-swap preserves `playWhenReady` so a rebuffer cannot permanently pause the stream
- **Perf** — cut watch-chrome React re-renders while controls are hidden; debounce WebView overlay alpha/z-order thrash; slow native progress ticks when chrome is hidden
- **Browse** — stop marking every poster as Next `priority`; lighter focus prefetch; drop `WebView.clearCache` on memory pressure (was causing poster reload storms)

## 0.1.178 — 2026-07-17

### TV

- **Playback** — permanent ExoPlayer errors fail through to remux/HLS immediately; stall recovery uses a 90s cold-start grace then 30s × 2; seeks reset the stall clock
- **Progress** — TV `pagehide` saves the stable absolute position so HLS restarts cannot wipe resume progress

### Fix

- **Transcode** — treat sessions as actively serving for 5 minutes (was 90s) so well-buffered clients above the 120s ExoPlayer buffer are not reaped early

## 0.1.177 — 2026-07-17

### TV

- **Setup** — accept HTTPS server URLs without a port (and path prefixes like `/media-app`); port is optional for public hosts
- **Auth** — sign-out forgets the saved server and returns to setup instead of only the password gate
- **Playback** — collapse double public-prefix stream URLs (`/media-app/media-app/...`) before ExoPlayer; recover from stalls/errors before surfacing failure; longer HTTP timeouts
- **Icons** — Android TV menu circle uses a padded MediaIcon tile; home-row banner and adaptive icon tightened

### Fix

- **Transcode** — keep idle HLS encoder sessions alive longer (10m) so well-buffered 4K clients are not killed mid-playback

## 0.1.176 — 2026-07-14

### Fix

- **Routing** — `withBasePath` is idempotent so native TV stream/subtitle URLs are not double-prefixed under `public_prefix`
- **Routing** — origin `/` redirects to `{public_prefix}/` via a production gateway (preserves query); unprefixed `/api` stays reachable for TV pairing
- **Auth** — `/api/auth/status` returns `publicPrefix` so clients can resolve the correct base URL

### TV

- **Native playback** — absolutize poster URLs for ExoPlayer; pairing/connect persist server URLs that include `public_prefix`

## 0.1.175 — 2026-07-13

### Fix

- **Cast** — prefer `x-forwarded-host` / `x-forwarded-proto` for Chromecast base URLs so playlists are not generated against `127.0.0.1` behind a reverse proxy

## 0.1.174 — 2026-07-13

### Fix

- **Cast** — treat HLS as BUFFERED VOD (not LIVE), reset Cast framework load failures so retries work, and stop double-decoding the cast base URL query param

## 0.1.173 — 2026-07-13

### Fix

- **Images** — allow Next 16 image qualities (`75`/`80`) and preload with `q=75` (default allowlist rejected `q=80` as HTTP 400)

## 0.1.172 — 2026-07-13

### Fix

- **Build** — seek-thumbnail retry timer typed as `number` so production Next typecheck accepts `window.setTimeout`

## 0.1.171 — 2026-07-13

### Fix

- **Images** — snap `/_next/image` preload widths to Next-allowed sizes (1280 was rejected as `"w" parameter … is not allowed`)
- **Playback** — seek thumbnail VTT returns 202 while ffmpeg generates sprites instead of 404; client stops hard-fail retries so the console is not spammed

## 0.1.170 — 2026-07-13

### Fix

- **Auth** — restore `x-media-internal` bypass for Next SSR/ISR library fetches so password-protected installs no longer render media pages as “Sign in to view this title”

## 0.1.169 — 2026-07-13

### Fix

- **Playback** — HLS playlists emit relative segment URIs (and cast bases include `public_prefix`) so remux/transcode segments stay under `/media-app` instead of 404ing at `/api/stream/...`

## 0.1.168 — 2026-07-13

### Fix

- **Images** — `/api/images/*` is public again so Next `/_next/image` can fetch posters without a session (optimizer does not forward cookies; 401 JSON was surfacing as HTTP 400 “not a valid image”)

## 0.1.167 — 2026-07-13

### Fix

- **Images** — allow both `/api/images/**` and `{public_prefix}/api/images/**` in Next `localPatterns` (Next may validate before or after stripping basePath)

## 0.1.166 — 2026-07-13

### Fix

- **Routing** — `useBrowserPathname` strips `public_prefix` so TV/desktop route matching works under a reverse-proxy base path

## 0.1.165 — 2026-07-13

### Fix

- **Images** — Next `images.localPatterns` includes `public_prefix` so poster/backdrop URLs under a reverse-proxy base path are allowed

## 0.1.164 — 2026-07-13

### Fix

- **Deploy** — add public `/api/health` and point start-prod / update / Docker probes at it so password-protected installs no longer restart-loop after locking `/api/status`

## 0.1.163 — 2026-07-13

### Fix

- **Auth** — `/api/status` requires a session when a password is configured (no longer a public unauthenticated endpoint)

## 0.1.162 — 2026-07-13

### Fix

- **Routing** — app routes no longer bake in `public_prefix`; callers apply the base path only when needed (fixes double-prefix and broken TV navigation under a reverse-proxy prefix)
- **Auth** — remove localhost/internal API auth bypass so password-protected installs always require a session

### TV

- **Route loading** — solid spinner overlay instead of desktop skeleton flash; keep existing grid content visible while refreshing
- **Watch** — stop native ExoPlayer immediately on leave; use the TV subtitle appearance panel
- **Shell** — paint main content background during route transitions to avoid a transparent flash

## 0.1.161 — 2026-07-12

### Fix

- **Android TV** — stop calling Media3 `setVideoEffects` for HDR/Dolby Vision (including empty-list "no-ops"), which was tone-mapping HDR to SDR on many TV SoCs; engage the HDR window before prepare and never demote based on incomplete ExoPlayer ColorInfo

### Tooling

- **Deploy** — `deploy-android-tv.sh` prunes stale/offline adb sessions, restarts a stuck adb daemon, waits for USB debugging authorization, and retries wireless connect more reliably

## 0.1.160 — 2026-07-12

### Fix

- **Android TV** — Dolby Vision titles always direct-play (never remux/transcode) so the DV layer is preserved; native player keeps HDR output engaged for DV even when ExoPlayer ColorInfo omits the transfer function

## 0.1.159 — 2026-07-11

### Enhancement

- **Docker** — official image (`ghcr.io/gabenunez/media-app`) with compose, entrypoint, multi-arch CI publish, and docs
- **Updates** — container installs disable in-app self-update and show `docker compose pull` guidance instead
- **CI** — drop pnpm Actions cache so the workflow uses zero cache storage

### Docs

- **README** — Docker as the recommended install path

## 0.1.158 — 2026-07-11

### Docs

- **README** — home screen screenshot

### Fix

- **Android TV** — use generic local IP in pairing placeholders instead of a specific public host

### Enhancement

- **Scripts** — `download-demo-media.sh` for freely-licensed demo library content

## 0.1.157 — 2026-07-10

### Refactor

- **Server** — shared route helpers (`errorMessage`, `parsePagination`, `parseIdParam`) and centralized config-dir resolution
- **Server** — `maskApiKey` helper for settings API key previews
- **Scripts** — shared `media_read_config_port` / `media_read_config_public_prefix` in `ui.sh`
- **Web** — remove `media-image-url` shim; use `api.imageUrl` directly in media hero

## 0.1.156 — 2026-07-10

### Fix

- **UI** — desktop scroll rows pad the trailing edge and fade the right side so the last poster is not hidden under the scroll arrow

## 0.1.155 — 2026-07-10

### Fix

- **Deploy** — `restart-prod.sh` uses port listeners (not `pgrep`) to detect stale processes, force-kills stubborn listeners, and always starts the replacement (fixes in-app updates that leave the server offline)

## 0.1.154 — 2026-07-10

### Fix

- **Android TV** — native subtitle hot-swap always re-prepares ExoPlayer and re-shows SubtitleView when tracks change (fixes missing cues after switching subtitles mid-playback)

## 0.1.153 — 2026-07-10

### Fix

- **Android TV** — Back from native playback uses WebView history when available instead of always stopping the player
- **Android TV** — defer stopping ExoPlayer until after the destination route paints (no black flash leaving watch)
- **TV** — shared row/gutter spacing tokens across all views; 4K uses higher image quality (90) on posters, heroes, and playback backdrops
- **TV** — home focus lands on the first video poster (Continue Watching) instead of browse cards
- **TV** — watch subtitle/quality menus scroll and wrap long labels on 4K displays
- **Server** — Plex import runs a full-system `find` for the library DB (cached 5 min) in addition to known paths

## 0.1.152 — 2026-07-10

### Fix

- **Android TV** — sharper adaptive icon and banner (larger M!, hero primary/accent colors, no nested tile in foreground)
- **Server** — Plex import detects Docker/snap/custom installs via `PLEX_DB_PATH`, `PLEX_HOME`, and a bounded filesystem scan; clearer warnings when the DB is unreadable or remote
- **Settings** — Plex import panel lists paths checked and documents Docker `PLEX_DB_PATH`

## 0.1.151 — 2026-07-10

### Fix

- **TV** — 4K layout polish: larger posters (10rem), row spacing, nav chrome, focus rings, and poster image `sizes` for sharper grids on 2160p displays

## 0.1.150 — 2026-07-10

### Fix

- **Performance** — poster prefetch warms hero-sized backdrop images (1920px) so media pages do not refetch after navigation
- **Performance** — `/_next/image` prefetch URLs respect `basePath` for subpath installs

## 0.1.149 — 2026-07-10

### Fix

- **Android TV** — keep splash visible until TV content is actually ready (`data-tv-content-ready`) instead of timing out at 15s on slow loads
- **Android TV** — lighter splash animation (static title gradient, simpler ring pulse) to reduce UI-thread jank on boot

### Enhancement

- **Playback** — prefetch theme music when hovering/focusing posters so media pages start theme audio faster
- **UI** — theme music waveform uses primary/accent gradient bars; dedupe concurrent theme blob fetches

## 0.1.148 — 2026-07-10

### Fix

- **Deploy** — track updater PID in `updating.lock` and clear stale locks when the detached update process has exited (fixes permanent “Restarting…” / blocked installs)
- **Deploy** — run `restart-prod.sh` with a 60s timeout so a stuck restart cannot leave the updater hanging forever

## 0.1.147 — 2026-07-10

### Fix

- **TV** — remove theme music mute button from media banner; theme music always plays on TV (ignores desktop mute preference)

## 0.1.146 — 2026-07-10

### Fix

- **Deploy** — skip library scans during build-time prerender API and kill the whole process group on teardown so in-app updates do not hang after “Build application”
- **TV** — focus Play on movie detail pages; stop refetch from stealing focus after Favorite/season selection
- **TV** — watch quality button label no longer truncates (full width + `watch-control-label`)

## 0.1.145 — 2026-07-10

### Fix

- **Deploy** — in-app update uses `restart-prod.sh` with a full stop/wait loop so ports 8096/8097 are free before the new stack starts (fixes EADDRINUSE and stuck “Restarting…” installs)
- **Deploy** — replace legacy startup scripts that only slept 1s after kill; new MEDIA_STARTUP_V2 template waits for API/web processes to exit
- **Deploy** — broaden process cleanup patterns so full-path node servers are stopped during restart

## 0.1.144 — 2026-07-10

### Fix

- **Server** — graceful shutdown stops all active HLS encoders on SIGTERM/SIGINT instead of leaving orphaned ffmpeg or crashing on async exit bookkeeping
- **Server** — `restart-prod.sh` waits for old API/web processes to exit before starting replacements (fixes EADDRINUSE on 8097 and mid-playback ffmpeg kills)
- **Server** — `start-prod.sh` supervisor lock prevents duplicate production stacks from racing the same ports

## 0.1.143 — 2026-07-10

### Fix

- **Playback** — remove client-side HLS buffer gate that could infinite-hold when the encoder runs near real time; let hls.js own buffer growth and resume after new fragments land
- **Server** — revert remux `-break_non_keyframes` (was producing invalid segment boundaries on long-GOP HEVC)

## 0.1.142 — 2026-07-10

### Fix

- **Playback** — HLS buffer gate holds playback until forward buffer refills (18s start / 8s min / 24s resume) instead of stuttering segment-by-segment at the growing encode edge
- **Playback** — disable hls.js hole nudging and automatic seeks on recovery so the playhead never jumps ahead or rewinds
- **Playback** — pin spurious-`ended` resume to last stable position; skip progress save during buffer gate (desktop + TV)

## 0.1.141 — 2026-07-10

### Fix

- **Playback** — use source-matched 2160p HLS when the browser cannot remux HEVC originals (full 4K quality instead of downscaling)
- **Playback** — stall watchdog waits on growing encode edges instead of pipeline-resetting; only escalates when the decoder is wedged on buffered data
- **Server** — 2160p transcode uses ultrafast/zerolatency; remux allows non-keyframe segment cuts for long-GOP HEVC; resume dead encodes after 1 segment (new sessions after 2); protect actively-serving transcodes for 90s

## 0.1.140 — 2026-07-10

### Fix

- **UI** — home hero title uses solid colors instead of gradient `background-clip:text` so "MEDIA!" paints reliably on hard reload and TV WebView
- **UI** — Inter `font-display: swap` so text always renders on slow networks
- **Subtitles** — default cue color is white with outline (web + native TV); migrate legacy black-on-transparent prefs

### UI

- **Document titles** — absolute `Page · MEDIA!` metadata on all routes for consistent SSR/hard-load tab titles

## 0.1.139 — 2026-07-10

### Fix

- **Subtitles** — preserve fractional resume offsets (ms precision) end-to-end so native HLS and web cue overlays stay aligned after mid-movie resume
- **Subtitles** — poll web cue overlay at 100ms while playing so short cues are not missed between sparse `timeupdate` events
- **Subtitles** — shared `convertSrtToVtt` with BOM/CRLF handling; VTT timestamp formatting rounds via total milliseconds

### TV

- **Watch UI** — circular 52px transport buttons with centered Lucide icons and dedicated `watch` focus variant

## 0.1.138 — 2026-07-10

### Fix

- **Playback** — poll `video.buffered` every 500ms so the scrubber buffer bar stays accurate while paused (desktop + TV)

### TV

- **Watch UI** — polish transport controls (consistent focus/selected states, sizing, subtitle and quality menu styling)
- **Native player** — black ExoPlayer background to avoid flash during direct play

### Tooling

- **Android TV** — add `scripts/deploy-android-tv.sh` and `pnpm tv-deploy` / `tv-deploy:release` for local APK deploy over adb

## 0.1.137 — 2026-07-09

### Fix

- **Server** — never emit `#EXT-X-ENDLIST` for SIGTERM'd or short partial transcodes; only when produced duration actually covers the source
- **Server** — resume dead-but-incomplete transcode sessions on playlist requests instead of serving a frozen ~20s partial playlist forever
- **Server** — protect actively-serving transcode sessions from capacity/cleanup kills during playlist polls; return 503 on mid-flush instead of stopping ffmpeg

## 0.1.136 — 2026-07-09

### Fix

- **Playback** — trust hls.js native live-playlist reload for growing transcodes instead of custom manifest polling and `startLoad()` refresh loops that reset the fragment loader and stall buffer growth
- **Playback** — simplify spurious-`ended` recovery to a tiny backward seek + `play()`; rework stall watchdog to nudge → pipeline reset → fatal escalation
- **Playback** — guard `saveProgress` against persisting regressed positions during stream restarts (desktop + TV)

## 0.1.135 — 2026-07-09

### Fix

- **Playback** — serve ffmpeg's real HLS playlist with accurate per-segment `#EXTINF` durations instead of synthesizing fixed 6.0s segments (fixes buffer/live-edge math stalls when source GOPs produce longer segments)
- **Server** — force keyframes at every segment boundary (`-force_key_frames`) for uniform transcode segments; retry playlist generation on mid-flush instead of killing a healthy transcode

## 0.1.134 — 2026-07-09

### Fix

- **Playback** — smarter spurious-`ended` recovery at growing transcode edges: coalesce rapid repeats, replay in place by default, only full-restart after sustained failure without forward progress (desktop + TV)

## 0.1.133 — 2026-07-09

### Fix

- **Playback** — fix infinite buffering after the first transcode window: keep manifest polling through premature `ended`, use contiguous buffer runway (ignore prefetch islands), poll every 2s until ENDLIST, recover on stall at growing playlist edge
- **Server** — mark in-progress HLS playlists as `#EXT-X-PLAYLIST-TYPE:EVENT`; skip segment 304 while transcode is still running

## 0.1.132 — 2026-07-09

### Fix

- **Playback** — harden growing transcode recovery: FRAG_PARSED resume, BUFFER_STALLED_ERROR refresh, monotonic ENDLIST tracking, startLoad(position) instead of no-op loadLevel reassignment
- **Playback** — improve spurious-ended detection with playlist-edge math and finite VTT-offset guard; tighten hls.js buffer tuning (back/max buffer, hole, nudge retries)
- **Playback** — prevent energy suck: Atomics.wait sleep helper avoids tight spin, partial transcode-dir cleanup, safer kill handling
- **Server** — /info perf + safety: reuse single ffprobe for metadata + range, guard stat/lstat throws, remove filePath leak from API, add strong ETag + 304 conditional GET helper for HLS playlists/segments
- **Test** — stabilize ffmpeg windowing test for 300-segment retention (30 min at 6 s) and increase MAX_CONCURRENT_TRANSCODES to 4

## 0.1.131 — 2026-07-09

### Fix

- **Build** — detect `#EXT-X-ENDLIST` from the playlist m3u8 text instead of the untyped `details.endList` field (fixes CI typecheck)

## 0.1.130 — 2026-07-09

### Fix

- **Playback** — use `hls.startLoad()` to reload growing transcode manifests; re-assigning the same `loadLevel` was a no-op in hls.js and stopped buffering after the first window
- **Playback** — gate manifest refresh on `#EXT-X-ENDLIST` (`details.endList`), not `details.live`, so VoD-style growing transcodes keep discovering new segments

## 0.1.129 — 2026-07-09

### Fix

- **Playback** — keep refreshing growing HLS transcode playlists until `#EXT-X-ENDLIST` appears; `video.duration` alone is the partial encode length, not the file end

## 0.1.128 — 2026-07-09

### Fix

- **Playback** — prune and window HLS segments based on what the client has consumed, not how far ffmpeg has encoded ahead (fixes forward skips on fresh transcodes)
- **Playback** — clamp sudden forward position spikes when tracking stable resume position during HLS recovery (desktop + TV)

## 0.1.127 — 2026-07-09

### Fix

- **Deploy** — auto-restart the web + API stack when either process dies or the API stops responding (shared hosting)
- **Playback** — recover cleanly from premature HLS `ended` events at transcode boundaries; full stream restart after repeated failures
- **Playback** — only mark transcodes complete with `#EXT-X-ENDLIST` when ffmpeg exits successfully

## 0.1.126 — 2026-07-09

### Fix

- **Deploy** — do not start the Next.js web server when the internal API fails to become ready; exit and let systemd restart instead of serving an empty library
- **Deploy** — align `/api` rewrite port with `MEDIA_INTERNAL_API_PORT` and verify the API responds after updates

## 0.1.125 — 2026-07-09

### Fix

- **Playback** — keep video playing when the browser tab loses focus; only save progress instead of pausing and killing the transcode
- **Playback** — stop exiting watch when HLS hits a growing playlist boundary; recover and continue instead of treating it as the end of the file
- **Playback** — preserve the current position on quality changes and auto-fallback instead of restarting from saved resume
- **Playback** — only mark transcodes complete with `#EXT-X-ENDLIST` when ffmpeg exits successfully, not on failure
- **Playback** — refresh the HLS manifest when returning to a foreground tab or when paused near the buffer edge
- **Playback** — stop orphaned ffmpeg sessions when switching from transcode to direct play

## 0.1.124 — 2026-07-09

### Fix

- **Playback** — fix scattered buffer dots on the scrubber by serving growing transcode playlists as VoD with `#EXT-X-ENDLIST` so hls.js loads segments sequentially instead of prefetching at the live edge
- **Playback** — poll the manifest before the buffer runs low so new segments are discovered during ongoing transcodes
- **Playback** — scrubber shows one contiguous buffered range from the playhead instead of disconnected islands ahead

## 0.1.123 — 2026-07-09

### Fix

- **Playback** — fix HLS stalling after the first buffer by loading segments sequentially from the buffer end instead of prefetching ahead of the playhead
- **Playback** — poll the growing transcode playlist and recover when playback stalls at the buffer edge
- **Playback** — stop killing the active ffmpeg transcode on seek or stream restart; only stop when leaving the title
- **Playback** — wait for four HLS segments before starting playback so the first buffer has enough runway

## 0.1.122 — 2026-07-09

### Fix

- **Playback** — fix HLS stalling at the first buffer edge caused by live-edge prefetch leaving gaps ahead of the playhead
- **Playback** — resume segment loading on waiting, playlist updates, and fragment errors instead of requiring a refresh

## 0.1.121 — 2026-07-09

### Fix

- **Playback** — stop HLS from stalling at the end of the first buffer; clearing seek state no longer kills the active transcode session mid-playback
- **Playback** — server waits for in-progress HLS segments instead of returning 404 while ffmpeg is still encoding
- **Playback** — hls.js keeps polling growing EVENT playlists for new segments

## 0.1.120 — 2026-07-09

### Fix

- **Playback** — stop buffering recoveries from jumping forward to a stale position instead of continuing where you were watching
- **Playback** — clear one-shot seek targets after stream restarts so later recoveries follow the live playhead

### TV

- **Playback** — commit scrub preview on blur and restart the stream when seeking outside the buffered range

## 0.1.119 — 2026-07-09

### Fix

- **Build** — remove duplicate import in TV watch view that broke the production Next.js build and left the site unstyled (CSS chunks returned 500)

## 0.1.118 — 2026-07-09

### Fix

- **Playback** — stop buffering recoveries from jumping to the end of the buffered range when the player briefly reports the buffer edge instead of the real playhead

### TV

- **Playback** — same stable-playhead restart fix on Android TV

## 0.1.117 — 2026-07-09

### Fix

- **Playback** — stop stream restarts during buffering from jumping back to the saved resume point instead of the current playhead

### TV

- **Playback** — same resume-position restart fix on Android TV

### UI

- **Posters** — prefetch carousel artwork on row hover and scroll so off-screen tiles decode sooner

## 0.1.116 — 2026-07-08

### TV

- **Playback** — watch scrubber and subtitle/quality menus mirror the desktop player (popover menus, ghost transport controls, preview-then-commit scrubbing)
- **Playback** — scrubber shows the saved resume position immediately when opening a title instead of creeping from zero

## 0.1.115 — 2026-07-08

### TV

- **Startup** — keep the native splash up until auth and page content are ready; homepage-style animated MEDIA! hero on launch
- **Playback** — clearer mid-stream buffering (scrubber buffer state, no settings chrome flash while rebuffering)
- **UI** — center sidebar logo in the nav rail

## 0.1.114 — 2026-07-08

### TV

- **Playback** — prefer native direct play on Android TV; fix black-screen overlay during loading; sync subtitles reliably and apply saved styles at start
- **Playback** — Back dismisses controls whenever they are visible; exit only when controls are hidden
- **UI** — center sidebar logo; MEDIA! startup splash until the web UI is ready
- **Android TV app** — launcher icon matches in-app branding; voice search via system recognizer (no mic permission)

### Fix

- **Playback** — do not treat ExoPlayer idle state as buffering on native TV


### Fix

- **Settings** — stop MEDIA! before prefix rebuilds, handle systemd restarts cleanly, log to `restart.log`, and ignore stale `MEDIA_PUBLIC_PREFIX` env

## 0.1.112 — 2026-07-08

### Fix

- **Reverse proxy** — clearing the public prefix now triggers a clean web rebuild so `/media-app` does not stick in asset URLs
- **Home** — reduce font flicker on first load by prioritizing Inter over poster preloads and fading the hero title in once fonts are ready

## 0.1.111 — 2026-07-08

### Fix

- **Reverse proxy** — pass `MEDIA_PUBLIC_PREFIX` through Turbo builds so `basePath` is applied

## 0.1.110 — 2026-07-08

### Settings

- **Reverse proxy** — editable public URL prefix in Settings; save rebuilds (when changed) and restarts MEDIA!

## 0.1.109 — 2026-07-08

### Fix

- **Reverse proxy** — remove gateway `?__p=` mode; use a proper subpath proxy instead (see `docs/reverse-proxy.md`)

## 0.1.108 — 2026-07-08

### Fix

- **Reverse proxy** — gateway routing reads runtime `MEDIA_GATEWAY_PREFIX` and handles Apache stripping `/media-app` to `/`

## 0.1.107 — 2026-07-08

### Fix

- **Reverse proxy** — gateway builds now emit `/_next` assets through `/media-app?__p=…` (webpack build + HTML rewrite)

## 0.1.106 — 2026-07-08

### Fix

- **Reverse proxy** — gateway URL mode for broken Apache subpath proxies (`/media-app?__p=…`); see `docs/gateway-proxy.md`
- **TV** — subtitle settings menu as a side panel with working D-pad navigation; smaller sidebar logo

## 0.1.105 — 2026-07-07

### Fix

- **Images** — allowlist `/api/images/**` in Next.js `localPatterns` so `/_next/image` no longer returns 400 for poster URLs
- **Images** — let the image optimizer fetch cached artwork from localhost on password-protected servers
- **Theme music** — guard the media-banner waveform canvas when layout is too narrow (fixes `roundRect` negative radius crash)

## 0.1.104 — 2026-07-07

### Performance

- **Images** — serve posters, backdrops, and stills through the Next.js image optimizer (AVIF/WebP via sharp) instead of full-size JPEGs
- **Images** — shared `MediaImage` component with responsive `sizes`; prefetch and playback preload warm optimized `/_next/image` URLs

### TV

- **Images** — TV posters and episode stills keep eager priority loading through `next/image`

## 0.1.103 — 2026-07-07

### Performance

- **Images** — eager-load above-fold posters, preload artwork on hover/TV focus, and warm media JSON before navigation
- **TV home** — server-seed home rows so posters render immediately instead of waiting on a client fetch spinner
- **Media pages** — eager-load hero backdrop and poster for faster first paint

### Fix

- **Deploy** — migrate legacy startup scripts to `start-prod.sh`, verify Next.js is serving pages after update, and remove stale static export output on build
- **API proxy** — keep runtime `/api` rewrites on port 8097 instead of baking the ephemeral prerender port into the build
- **Next.js** — rename `middleware.ts` to `proxy.ts` (Next 16 convention)

## 0.1.102 — 2026-07-07

### Fix

- **Media pages** — force clean `.next` output on build and fail if prerendered HTML still contains loading skeletons; wipe web build cache on server deploy
- **Build** — disable turbopack filesystem build cache to avoid stale prerender shells across releases

### Performance

- **Media pages** — revalidate ISR cache by tag when a new TV episode is scanned so season lists refresh without waiting for the 5-minute TTL

## 0.1.101 — 2026-07-07

### Fix

- **Media pages** — remove `loading.tsx` from static ISR routes so prerendered hero HTML is visible immediately instead of a Suspense skeleton shell that waits for client hydration
- **Build** — verify pre-rendered media HTML includes hero markup and warn when loading shells leak into static output

## 0.1.100 — 2026-07-07

### Performance

- **App** — adopt Next.js App Router best practices: server-fetched home and list pages with ISR (`revalidate` 1 min), route-level `loading.tsx` for instant `<Link>` navigation, and shared server API helpers
- **Media pages** — async RSC page with `loading.tsx`, server hero, Suspense-streamed related titles, and ISR caching (no client skeletons or hard navigation)

### Fix

- **Media pages** — show sign-in prompt instead of a blank page when SSR cannot read a password-protected library; fix internal API auth for related titles and other SSR paths
- **Search** — wrap `useSearchParams` in Suspense to avoid client rendering bailout
- **Middleware** — redirect legacy `/favorites/?type=` query URLs to canonical paths

### UI

- **App** — global `error.tsx` recovery UI; route metadata titles on home, library, favorites, settings, and other main routes

## 0.1.99 — 2026-07-07

### Fix

- **Media pages** — server-render the hero in RSC so navigation never flashes a client skeleton; tighten internal API auth for SSR on password-protected servers

## 0.1.98 — 2026-07-07

### Fix

- **Media pages** — stop loading skeletons on password-protected servers by allowing Next's localhost internal API reads; seed hero data from server props and prefetch cache on client navigation
- **Deploy** — clear build-time API env vars in `start-prod.sh` so production does not proxy to the prerender port

## 0.1.97 — 2026-07-07

### Performance

- **Media pages** — pre-render all library titles at build time via `generateStaticParams`; new titles added after deploy still generate on first visit with ISR (`revalidate` 5 min)

## 0.1.96 — 2026-07-07

### Fix

- **Media pages** — ISR routes now server-render the hero instead of showing a skeleton while client JS loads; `useSearchParams` is limited to legacy `/media/?id=` URLs

## 0.1.95 — 2026-07-07

### Performance

- **Media pages** — run Next.js in server mode with ISR (`revalidate` 5 min), prefetch on poster hover/focus, and split related-title loading so the hero renders without waiting
- **Deploy** — serve the web UI from Next standalone; Fastify runs API-only on an internal port (`scripts/start-prod.sh`)

### Fix

- **API** — stop Next trailing-slash redirects from breaking `/api/stream` and other backend routes
- **Continue watching** — prune orphaned watch-progress rows when episodes/files are gone; hide the home row when empty
- **Subtitles** — fix appearance preview sizing, keep captions visible while the appearance panel is open, and only show background opacity when a background is selected

### UI

- **Subtitles** — new defaults: large sans-serif, black text, no background, outline edge

### TV

- **Android TV** — center the home-screen banner icon and wordmark
- **Subtitles** — match new default appearance styles in ExoPlayer

## 0.1.94 — 2026-07-07

### Fix

- **Subtitles** — sync web captions to live HLS playback time (not stale resume offset), reset offset on title change, and hide subtitles until the video actually starts playing

## 0.1.93 — 2026-07-07

### Fix

- **Subtitles** — sync HLS captions to absolute playback time on resume and seek-restart; hide them while watch menus are open and keep them below the controls chrome

## 0.1.92 — 2026-07-07

### Fix

- **Subtitles** — render web captions from parsed VTT timed to playback (reliable on HLS) and show clear errors when subtitle loads fail

## 0.1.91 — 2026-07-07

### Fix

- **Navigation** — parse entity IDs from the browser URL so `/media/7/` and other path routes work with static export (no more “Invalid media” flash)
- **Subtitles** — render desktop captions above watch controls via a DOM overlay and fix track sync races during HLS playback

## 0.1.90 — 2026-07-07

### Fix

- **Subtitles** — stop clearing web subtitle tracks on every HLS buffer event and preserve stored selection on page load

## 0.1.89 — 2026-07-07

### UI

- **URLs** — path-based routes (`/media/7/`, `/watch/movie/42/`, `/deck/5/`) with legacy query-param redirects
- **Watch player** — compact subtitle appearance submenu in the subtitles popover on desktop

### Fix

- **Subtitles** — apply appearance changes live on web and restore tracks after tab switch or navigation

### TV

- **ExoPlayer** — subtitle appearance styling via `setSubtitleStyles` bridge and smoother track hot-swap
- **ExoPlayer** — enable HDR window mode earlier when stream metadata reports HDR

## 0.1.88 — 2026-07-07

### Fix

- **Subtitles** — restore web subtitle display after playback reloads and fix HLS resume timing by shifting VTT cues to the stream offset
- **Subtitles** — prefetch and cache tracks for instant selection; native hot-swap only applies when ExoPlayer is active

### TV

- **Subtitles** — pass timeline offset to native subtitle URLs so cues stay in sync during transcoded playback

## 0.1.87 — 2026-07-07

### UI

- **Watch player** — subtitle appearance opens in a modal over the video from the subtitles menu instead of Settings

## 0.1.86 — 2026-07-07

### Fix

- **TV playback** — stop audio when leaving watch for home by tearing down native/web playback before navigation

### TV

- **Subtitles** — hot-swap tracks without a full player restart via a new native `setSubtitles` bridge
- **Subtitles** — full-screen settings menus with vertical D-pad navigation, section labels, and a back header
- **Subtitles** — keep the track menu open after selection so the active track stays visible

## 0.1.85 — 2026-07-06

### UI

- **Desktop nav** — logo without the dark tile background, tighter crop, and sizing aligned with the search bar

## 0.1.84 — 2026-07-06

### UI

- **Home** — redesigned hero with signal-style layout, animated headline, telemetry stats, and a monitor-style featured card
- **Home** — full recently added card is clickable, not just the Open button

## 0.1.83 — 2026-07-06

### Fix

- **Android TV 4K playback** — remove tunneled decoding that hung on some panels; 4K titles no longer stuck on "Loading video..."
- **Android TV HDR** — apply HDR window mode only after the player is ready

### TV

- **Back navigation** — one Back exits watch (unless controls were just opened); replace history so Back from the title page does not reopen playback
- **Side nav** — larger transparent logo without the dark tile background

## 0.1.82 — 2026-07-06

### Fix

- **Android TV HDR** — pass HDR through to the panel on native direct play; enable tunneling, HDR window mode, and stop the WebView overlay from dimming video during playback or buffering

### TV

- **4K SD content** — softer upscaling on 4K panels (native GPU upscale for SD, WebView soften fallback, Lanczos when transcoding)

### Playback

- **Transcode** — use Lanczos scaling when upscaling during transcode

## 0.1.81 — 2026-07-06

### Fix

- **Watch player** — hide dynamic range on SDR streams instead of showing "Original · null"

### TV

- **4K displays** — serve HD poster and backdrop tiers, detect 4K panels for sharper imagery and slightly larger UI
- **4K displays** — improve WebView viewport scaling on Android TV

## 0.1.80 — 2026-07-06

### TV

- **Watch player** — overlay transport controls on full-screen video instead of a bottom dock that shrank the picture
- **Watch player** — tighter button, title, and loading chrome sizing for a better 10-foot viewing experience
- **Watch player** — smaller seek-preview thumbnails and safe-area padding on the control bar

## 0.1.79 — 2026-07-06

### Android TV

- **Setup** — stop auto-opening the keyboard on the QR pairing screen; focus Connect by default and show the IME only when selecting manual host/port fields

## 0.1.78 — 2026-07-06

### UI

- **Branding** — animated MEDIA! logo on desktop (exclamation bounce on hover)

### Android TV

- **Branding** — updated launcher icon, round icon, and TV banner to match web colors and wordmark
- **Launcher** — setup screen label matches the app name

## 0.1.77 — 2026-07-06

### Playback

- **Dolby Vision / HDR** — detect dynamic range from ffprobe (Dolby Vision profile, HDR10, HLG) and expose it in stream info
- **Dolby Vision / HDR** — tone-map HDR and Dolby Vision sources when transcoding for SDR browsers
- **Dolby Vision / HDR** — show dynamic range in file details and the watch player chrome (desktop and TV)
- **Dolby Vision / HDR** — note Android TV direct-play passthrough for Dolby Vision in file details
- **Scrubber** — hover preview with faster thumbnail polling and a playhead marker on desktop
- **Controls** — fix volume slider clipping on desktop

### UI

- **Desktop player** — keyboard shortcut hints on hover for transport, quality, subtitles, cast, and display mode controls

### TV

- **Controls** — remove redundant on-screen Back button (remote Back still exits playback)
- **Playback** — show dynamic range alongside quality in the watch chrome

## 0.1.76 — 2026-07-06

### Fix

- **Updates** — reload the browser automatically when an in-app server update finishes so fresh JS assets load
- **Playback** — recover from stale chunk errors after deploys instead of hanging on the watch-page loader
- **Playback** — reload if the watch route spinner is still showing after 12 seconds

## 0.1.75 — 2026-07-06

### TV

- **Subtitles** — customize appearance from the player (size, font, color, opacity, background, edge style) with live preview, matching desktop Settings
- **Subtitles** — appearance settings share the same device preferences as desktop
- **Navigation** — spatial nav stays scoped inside watch menus (subtitles, quality, appearance)
- **Subtitles** — online search dialog focuses the first actionable control on open
- **Controls** — larger transport buttons, clearer aria labels, and dialog roles on player menus
- **Remote** — dedicated MediaPlay/MediaPause handling; rewind/forward keys seek when controls are hidden

### Fix

- **Playback** — clear buffering state when the video reaches `canplay`
- **Subtitles** — TV cue size respects user appearance settings instead of a fixed size

## 0.1.74 — 2026-07-06

### Playback

- **MKV/WebM** — remux browser-safe codecs in non-progressive containers (MKV, WebM, etc.) over HLS instead of broken direct play
- **HLS recovery** — retry network and media errors before failing playback on desktop and TV web
- **Visibility** — restart stopped HLS transcode sessions when returning to the watch tab or app

### Fix

- **Streaming** — parse HTTP range requests correctly (including suffix ranges) and return proper `416` responses
- **Streaming** — send credential-aware CORS headers on media, HLS, and subtitle responses
- **Transcoding** — accept completed short HLS playlists while waiting for the first segment

### TV

- **Playback** — resume HLS after the player was backgrounded, matching desktop behavior

## 0.1.73 — 2026-07-06

### Fix

- **Updater** — show full release notes with scroll instead of truncating long changelogs

### TV

- **Playback** — hide player controls while center-screen messages are shown (errors, loading, next-episode countdown) so overlay buttons stay focusable
- **Updates** — update modal available in TV mode, not only desktop

### UI

- **Updater** — pin action buttons below a scrollable release-notes area in the update modal

### Tooling

- **README** — document all integrations (TMDB, fanart.tv, ThemerrDB, OpenSubtitles, Plex import, Chromecast, cast-to-TV, GitHub updates)

## 0.1.72 — 2026-07-05

### Fix

- **Native 4K playback** — stop WebView alpha-blending from dimming ExoPlayer (SurfaceView + hide overlay while controls are hidden; transparent control chrome)

### TV

- **Navigation** — restore left sidebar rail (Home, Favorites, Search) instead of the desktop top header
- **Native playback** — hide the WebView layer during playback so video is not darkened under transparent pixels

### Android TV

- **Video surface** — switch ExoPlayer from TextureView to SurfaceView for correct compositing behind the WebView shell

## 0.1.71 — 2026-07-05

### Fix

- **In-app updates** — faster apply path without a slow GitHub round-trip before starting the update; fetch timeouts and clearer errors
- **Scrubber** — fix misaligned playhead on desktop and TV by centering the range overlay, hiding the native thumb, and unclipping the custom playhead

### TV

- **Native playback** — remove poster and loading dimming over ExoPlayer; prefer direct play for 4K MKV; lighter control chrome during playback
- **Navigation** — match desktop top header with shared tab styling (Home, Favorites, Settings)
- **Scrubber focus** — highlight the track bar instead of solid nav fill when selected on D-pad

### Android TV

- **WebView compositing** — transparent WebView background for clearer native video (`isOpaque = false`; rebuild APK to pick up)

### UI

- **Navigation** — shared `NavTab` component for desktop and TV headers

## 0.1.70 — 2026-07-05

### Fix
- **Quality labels** — classify widescreen 1080p sources by width (e.g. 1920×800) instead of mislabeling as 720p
- **TV scrolling** — faster horizontal row navigation when holding left/right on the remote
- **TV resume** — fix playback not continuing after pause and idle; sync native player state on activity resume
- **TV startup** — hide desktop UI flash while the Android TV shell loads

### Playback
- **Default quality** — always start at Original; remove network-based auto-downgrade on open
- **Display mode** — fit / fill / stretch toggle on desktop and TV (including native ExoPlayer stretch)
- **Reliability** — stream info errors surface instead of spinning; HLS fatal-error guard and recovery after long pause; progress saved on unmount and page hide; remux failure steps to source-matched transcode tier
- **Fallback** — skip blind 2160p transcode when remux fails on 1080p sources

### TV
- **Spatial nav** — O(1) focus tracking, edge-based row scroll, no repeat throttle on poster rows
- **Watch player** — HLS restart at current position after long pause or error (up to 3 attempts)

### Server
- **Probe** — SAR-aware display dimensions for accurate quality tiers (e.g. 1440×1080 → 1920×1080)
- **Streaming** — validate remux video copy support and HLS segment paths; clean up failed transcode sessions

### Tooling
- **Tests** — Vitest suite for shared, server, and web; GitHub Actions CI; release script runs tests before push

## 0.1.69 — 2026-07-05

### Fix
- **Home rows** — hide the left scroll arrow on collection rows until you’ve scrolled right (fixes false “scroll back” affordance on initial load)

## 0.1.68 — 2026-07-05

### Android TV (app 1.4.6)
- **Native playback** — transparent WebView/TextureView compositing so video is visible (fixes audio-only black screen)
- **Remote** — pass OK/Center and left/right to the WebView; stop native seek/play intercepts that bypassed focused controls
- **Back** — layered dismiss (menus → controls → exit) via web handler before history back
- **Pairing** — robust login token parsing and trimmed password on pair screen

### TV watch player
- **Controls** — scrubber above transport row; Up/Down navigation matches layout; Quality no longer opens on Up
- **Seek** — left/right only skips when scrubber is focused; hidden controls reveal the bar instead of skipping
- **Back** — first press closes open menus or hides controls; exit only when nothing is open
- **Picture** — remove page gradient dimming during native playback

### Server
- **Auth** — login returns session token in JSON for native TV pairing

### Playback
- **Native TV** — prefer direct play again; HLS remux stays as error fallback only

## 0.1.67 — 2026-07-05

### Playback
- **Native TV** — HLS remux for SD/HD MKV/WebM on ExoPlayer to reduce stutter; keep 4K on direct play
- **Quality fallback** — skip redundant original→2160p when already transcoding at 2160p; fix stale stream info on native playback errors
- **Playback start** — stop restarting native session when title metadata loads

### TV
- **Watch player** — any D-pad direction while controls are hidden opens Quality settings; Up no longer hides controls
- **Watch scrubber** — contain seek preview and progress track inside the control bar; solid focus border instead of glow
- **Poster cards** — clip Continue Watching progress bar inside poster bounds

## 0.1.66 — 2026-07-05

### Fix
- **Continue Watching** — fix nested links on poster cards that caused React hydration errors; resume rows link straight to playback
- **Homepage hero** — tighten line spacing between “This is your” and “MEDIA!”

## 0.1.65 — 2026-07-04

### UI
- **Homepage hero** — stacked “This is your MEDIA!” headline with gradient wordmark and simplified subtitle
- **Navbar** — logo-only header with larger mark, inset icon tile, and compact bar height
- **Copy** — replace em dashes with commas and plain punctuation across settings and UI messages

### Tooling
- **Cursor** — project agent rules and `/version` release skill

## 0.1.64 — 2026-07-04

### Fix
- **TV library** — restore missing posters and videos on Android TV (eager image loading, remove CSS `contain` that hid tiles)
- **TV playback** — restore native direct play instead of forcing MKV→HLS remux on every title
- **TV menus** — fix broken subtitle/quality selection borders (solid focus borders instead of inset shadows); remove backdrop blur from menus; lighter focus transitions

## 0.1.63 — 2026-07-04

### Playback
- **Seamless streaming** — MKV/WebM remux with annex-B bitstream filters and cleaner timestamps; HLS waits for two segments before start; transcode uses `veryfast` + `genpts`; pick transcode tier near source resolution; larger read buffers and HLS buffers
- **Android TV native** — remux MKV/WebM to HLS for smoother ExoPlayer playback; explicit MIME types for container formats; native error fallback to remux before transcode

### TV
- **Home screen** — smoother navigation: instant scroll, lighter poster effects, lazy-loaded images, layout containment
- **Title pages** — related movies/series row (genre-matched, same as desktop)
- **Watch player** — scrubber position preserved when changing subtitles or quality; focus returns to controls after closing menus; poster/scrub layout dock fix

### Tooling
- **Playback audit** — `scripts/audit-playback.mjs` classifies library files by direct/remux/transcode compatibility

## 0.1.62 — 2026-07-04

### TV
- **Google TV Tier 2/3** — MediaSession for native playback; voice search (mic / SEARCH key); cast-to-TV from web watch page; baseline profile + AAB bundle; memory trimming under low RAM
- **Watch poster** — show artwork immediately on the player (stream info + URL param + preloaded backdrop) instead of a blank play placeholder

## 0.1.61 — 2026-07-04

### TV
- **4K playback** — restore 4K transcode tier preference; direct-play 4K via ExoPlayer with session cookies on login; keep HEVC HLS remux on Android TV instead of unnecessary transcoding

## 0.1.60 — 2026-07-04

### TV
- **Sign out** — clear session cookies on logout; reload the TV shell; activate logout with Enter on focused nav buttons

## 0.1.59 — 2026-07-04

### TV
- **Scrollbars** — hide page and row scrollbars in TV mode; lock layout to viewport height
- **4K playback** — use ExoPlayer direct play for HEVC/AC3/DTS; avoid defaulting to 4K server transcode
- **Android TV app** — larger ExoPlayer buffers for high-bitrate streams

## 0.1.58 — 2026-07-04

### TV
- **Watch player** — pressing Up no longer shows a focus border around the video when hiding controls

## 0.1.57 — 2026-07-04

### UI
- **Playback scrubber** — cleaner progress bar and thumb styling on desktop; TV scrubber gets a proper playhead dot instead of stretching on focus

## 0.1.56 — 2026-07-04

### Fix
- **Update script** — move trap handlers to top level and clear EXIT trap on success so `config_dir` is never unbound after a completed update

## 0.1.55 — 2026-07-04

### Performance
- **Lazy routes** — load watch and settings pages on demand to shrink the initial bundle
- **Build** — enable Radix tree-shaking and Turbopack filesystem cache for faster rebuilds
- **Dependencies** — remove unused framer-motion

## 0.1.54 — 2026-07-04

### TV
- **Continue / Recently Added** — auto-focus the first poster when opening either list
- **Startup** — fix React 19 `flushSync` warning; add fallback so TV bootstrap cannot leave a blank page

### Settings
- **API keys** — consolidate TMDB, fanart.tv, and OpenSubtitles into one section

### Dependencies
- **Next.js 16** — upgrade to Next.js 16.2 with React 19.2; add required `not-found` page for static export

### Fix
- **Update script** — fix cleanup trap referencing an unbound variable after successful updates

## 0.1.53 — 2026-07-04

### Fix
- **Static build** — remove server `headers()` from root layout so static export builds succeed again

## 0.1.52 — 2026-07-04

### Fix
- **In-app update lock** — use the same config directory for the update lock file as logs and progress, fixing ENOENT on existing config directories

## 0.1.51 — 2026-07-04

### TV
- **Startup flash** — bootstrap TV mode before first paint so the desktop web shell no longer flashes on launch

## 0.1.50 — 2026-07-04

### TV
- **Poster focus** — cleaner selection ring on browse rows; removed play overlay on focus
- **Show page** — auto-focus the next episode (continue watching, up next, or S1E1) when opening a series

### UI
- **Favicon** — updated to the M! logo to match the app icon

## 0.1.49 — 2026-07-04

### Fix
- **Update status crash** — wrap TV and desktop layouts in `UpdateStatusProvider` so settings and other pages no longer throw when not in desktop mode

## 0.1.48 — 2026-07-04

### Performance
- **Client API cache** — stale-while-revalidate caching for home, libraries, media, and browse routes so back-navigation feels instant
- **TV spatial nav** — index-based grid focus and instant scroll on key repeat for snappier D-pad browsing
- **Dynamic hls.js** — load the HLS library only when transcoding playback is needed
- **Scan polling** — stop refetching the full home payload every 1.5s during library scans
- **TV mode init** — detect Android TV on first paint to avoid desktop shell flash
- **Poster cards** — replace framer-motion with CSS transitions and memoization
- **Server batch queries** — TV show detail, library counts, and related media use fewer DB round-trips
- **DB indexes** — add indexes on hot lookup columns (library_id, season_id, watch_progress, etc.)
- **Static assets** — long-cache headers for hashed Next.js bundles
- **FFmpeg probe cache** — avoid spawning ffmpeg/ffprobe on every status poll

### Search
- **Fast typing fix** — ignore stale search responses so "No results found" no longer flashes while typing

## 0.1.47 — 2026-07-04

### Playback
- **4K quality option** — add a 4K transcode tier for 2160p sources so 4K movies and shows always offer full-resolution playback when transcoding is enabled

## 0.1.46 — 2026-07-04

### Branding
- **MEDIA! identity** — app title, Android TV launcher, install/update scripts, and in-app copy use MEDIA! branding
- **Package scope** — npm workspace packages use the `@media-app/*` scope
- **Session cookie** — sessions use the `media_session` cookie

## 0.1.45 — 2026-07-04

### Playback
- **Poster on load** — show episode still or poster art on the `<video>` element while the stream starts
- **Background tabs** — pause playback and stop server transcodes when the tab is hidden
- **HLS segment window** — cap live transcode playlists at 120 segments and prune old `.ts` files from disk
- **hls.js retries** — retry manifest, level, and fragment loads before falling back to a lower quality
- **Throttled timeline** — cap `timeupdate` UI refreshes at 4 Hz to reduce main-thread work during playback
- **Network-aware quality** — pick 480p/720p on slow or metered connections when auto-transcoding
- **Seek previews** — generate thumbnail sprites server-side and show scrub-bar preview frames
- **Next-episode prefetch** — warm the next episode's HLS manifest during the autoplay countdown
- **Media Session** — lock-screen play/pause/seek controls on mobile browsers
- **Shared playback engine** — unify HLS/direct-play setup between desktop and TV web players

### Android TV
- **ExoPlayer buffers** — tune LoadControl (15–60s forward, 30s back) to match web TV hls.js settings

### UI
- **Lazy posters** — defer loading browse/search poster images until they scroll into view

### Dev
- **Actions-free releases** — drop the tag-triggered GitHub Actions workflow; publish releases locally with `pnpm release` (`gh` + CHANGELOG.md)
- **Updater tag detection** — check latest version via `git ls-remote` tags and CHANGELOG.md instead of relying on the GitHub Releases API

## 0.1.44 — 2026-07-04

### TV
- **Next episode autoplay** — countdown overlay when a TV episode ends, with play-now and cancel options
- **Continue Watching** — show the next episode in a series after the previous one is finished
- **Show page** — open on the last active season instead of always defaulting to season 1
- **Focus styling** — compact focus rings on buttons and chips so focused controls no longer overlap on Android TV

## 0.1.43 — 2026-07-04

### Android TV
- **Native video player** — ExoPlayer (Media3) decodes behind the MEDIA! TV UI; keeps timeline, skip, quality, and subtitle controls
- **Session auth** — pass login cookies on all HLS/direct stream requests from the native player
- **Original quality** — play source resolution on TV (direct or remux); no 1080p cap when using native playback
- **Controls** — overlay fades out 3s after playback starts; Down on the remote brings it back

### Playback
- **HLS auth** — send session cookies on hls.js segment requests; auto-fallback to lower quality on fatal errors
- **Live transcode** — faster FFmpeg preset (ultrafast/zerolatency) for smoother HLS on the server

### TV
- **Episode list scroll** — keep focused row in view on long seasons
- **Logout** — move sign-out directly under Search in the side rail

## 0.1.42 — 2026-07-04

### Playback
- **MPEG-4 support** — detect non-browser video codecs (e.g. mpeg4 + aac) and route to HLS transcode instead of failed direct play
- **Sub-SD transcode** — allow 480p transcode for sources under 480p tall; remove server quality gate that returned HTTP 400
- **Auto quality** — player picks the correct transcode tier on open for incompatible originals

### TV
- **Focus visibility** — stronger glow rings, clearer selected vs focused states for nav, chips, cards, and player controls
- **Poster focus** — fix focus borders clipped at the top of scroll rows

## 0.1.41 — 2026-07-03

### TV
- **Living room UI** — Plex-style spatial navigation, focus styling, side rail, and smooth horizontal row scrolling
- **Watch player** — TV remote controls, skip buttons, buffered progress, subtitles/quality menus, and larger subtitle cues
- **Page access** — See-all tiles and browse shortcuts to Continue Watching, Recently Added, Favorites, libraries, and decks
- **Android TV** — QR pairing setup flow and session bridge for the TV WebView app

### Import
- **Plex watch history** — Detect local Plex library database and import resume points and watched state into MEDIA! (Settings → Import from Plex)

## 0.1.40 — 2026-07-03

### Subtitles
- **OpenSubtitles search** — results sorted by download count (highest first)
- **OpenSubtitles downloads** — validate file content before saving; write cache file and verify on disk before inserting DB rows; keep downloads when list filtering runs
- **Playback** — load subtitle tracks via authenticated fetch (fixes dev cross-origin and auth); re-attach after stream reloads; preserve newly downloaded tracks when refreshing the menu

### Dev
- **`dev.sh`** — set `NEXT_PUBLIC_API_URL` so the web dev server talks to the API on `:8096`

## 0.1.39 — 2026-07-03

### Stability
- **Transcode cache cleanup** — removing HLS cache directories no longer crashes the server on `ENOTEMPTY`; kills orphan FFmpeg, retries removal, and isolates cleanup timer failures

## 0.1.38 — 2026-07-03

### UI
- **Subtitle menu** — show "None available" when a title has no subtitle tracks instead of "Off"

## 0.1.37 — 2026-07-03

### Subtitles
- **Appearance settings** — Netflix-style subtitle styling (size, font, color, opacity, background, edge style) with live preview in Settings
- **Empty track filtering** — external, embedded, and downloaded subtitles are validated for dialogue before listing or serving

### Theme music
- **Playback reliability** — resume AudioContext before play, blob cache, multi-ready events, gesture retry, and synchronous mute preference hydration

## 0.1.36 — 2026-07-03

### Theme music
- **Global mute** — speaker icon on detail pages stops the current theme and disables autoplay on all future detail pages until unmuted
- **Waveform layering** — banner waveform renders behind poster, title, and buttons

## 0.1.35 — 2026-07-03

### Theme music
- **Movie themes** — fetches theme songs from ThemerrDB (e.g. Star Wars) via yt-dlp; TV shows fall back to ThemerrDB when fanart.tv has no theme
- **Compressed cache** — downloaded themes re-encoded to 96 kbps MP3 to save disk space
- **Banner waveform** — transparent live audio visualization in the detail page hero while theme music plays
- **Autoplay** — muted-start playback and site-wide audio unlock so themes start without an extra click after navigating from the library

### Fixes
- **Shared build** — removed `node:path` from TV parser so web builds succeed on VPS

## 0.1.34 — 2026-07-03

### Settings
- **Fanart.tv API key** — configure theme music in Settings; saving the key syncs TV show themes across libraries

## 0.1.33 — 2026-07-03

### Features
- **Theme music** — Plex-style show/movie themes on detail pages with fade in/out; local `theme.mp3` in the media folder, or automatic fetch from fanart.tv when `fanart_api_key` is set in config

## 0.1.32 — 2026-07-03

### Playback
- **Scrubber buffer** — timeline shows loaded buffer ranges behind the playhead
- **Silent audio conversion** — removed the AC3/transcode info banner during playback

### UI
- **Player menus** — subtitle, quality, and volume dropdowns stack above the scrubber
- **Live upgrade status** — update progress polls every 2s without a page refresh

## 0.1.31 — 2026-07-03

### UI
- **View all links** — Continue Watching, Recently Added, and Library Decks rows on home now link to full browse pages (web and TV), matching Favorites

## 0.1.30 — 2026-07-03

### Updates
- **Upgrade banner fix** — progress phase and elapsed time update correctly during in-app updates; live timer, reliable log parsing, and stable start-time tracking

## 0.1.29 — 2026-07-03

### UI
- **Resume labels** — media detail Play button shows “Resume at 12:34” when watch progress exists; TV episode rows show the same
- **Continue button** — homepage hero button shows the movie or series title (e.g. “Continue Breaking Bad”)

## 0.1.28 — 2026-07-03

### Playback
- **Universal audio compatibility** — any non-AAC/MP3 audio (TrueHD, DTS, AC3, FLAC, PCM, etc.) is automatically converted to AAC on Original quality via remux or transcode
- **HEVC remux** — H.264/HEVC video stays at source quality while audio is converted; falls back to transcoded H.264 on browsers without HEVC support
- **Resume fix** — resuming playback no longer flashes 0:00; player seeks to the saved position before starting
- Smarter audio track selection (default track, skips commentary) and standardized AAC output at 48 kHz

## 0.1.27 — 2026-07-03

### Playback
- **Timeline hover preview** — show a timestamp tooltip when hovering or scrubbing the progress bar
- **Optimistic scrubbing** — progress bar and clock jump to the target immediately on seek; UI holds position until playback catches up

## 0.1.26 — 2026-07-03

### Features
- **Favorites** — star movies and TV shows from the detail page; browse them from a new Favorites nav item with Movies / TV filters
- Favorites row on home and quick-access card in Library Decks

### Playback
- **Original quality by default** — playback no longer auto-switches to transcoded quality for unsupported audio codecs
- **Faster direct play** — skip redundant ffprobe when scan metadata is available; larger read buffers; seek-on-release scrubbing; `preload="auto"`; earlier resume positioning
- Store TV episode codec/dimensions at scan time and backfill on rescan

### Updates
- **Upgrade progress fix** — in-app update banner no longer shows all steps complete immediately; log phase inference uses the current update session only

## 0.1.25 — 2026-07-03

### Playback
- **Seek fix** — scrubbing and skip-ahead to unbuffered positions now correctly restart HLS transcoding using the video seekable range (not buffered bytes)
- Remove the AC3 / transcoded-audio banner during playback; auto-fallback to transcoded audio still applies silently

## 0.1.24 — 2026-07-03

### Server
- **Transcode resource limits** — cap concurrent FFmpeg jobs at 2, stop stale sessions for the same file, and kill orphan transcoders on startup
- Idle transcode sessions expire after 2 minutes; stale cache dirs are pruned automatically
- Add `scripts/cleanup-cache.sh` for manual transcode/build cache cleanup

### Scripts
- Add `scripts/symlink-media-duplicates.py` to replace duplicate library files with symlinks to torrent copies

## 0.1.23 — 2026-07-03

### TV
- **`/tv` web UI** — remote-friendly browse and playback for TV browsers (Android TV, Fire TV, etc.)
- D-pad navigation, larger posters, simplified player with seek/play shortcuts
- Home, library, media detail, search, and watch routes under `/tv/`

## 0.1.22 — 2026-07-03

### UI
- **App icon** — navbar and login screen use the same film-strip icon as the favicon

## 0.1.21 — 2026-07-03

### Docs
- README trimmed to install and setup essentials

### Privacy
- All pages set to **noindex, nofollow**; `robots.txt` disallows crawlers

## 0.1.20 — 2026-07-03

### UI
- **Favicon** — MEDIA! film-strip icon in the browser tab
- **Dynamic page titles** — tab title updates per page (e.g. movie/show name while watching, library name when browsing)

## 0.1.19 — 2026-07-03

### Playback
- **Seek anywhere while transcoding** — jump to any point in the video, not just the buffered range; in-buffer seeks are instant, far seeks restart transcoding at the new position
- Skip back 10s / forward 30s buttons and arrow-key shortcuts on the watch page

### Chromecast
- **Cast fix** — signed cast tokens let the TV fetch streams without browser cookies (fixes casting when MEDIA! has a password)
- HLS cast uses the correct transcode session and resume position; segment URLs carry auth tokens
- Prefer Mac Wi‑Fi (`en0`) for cast URLs; clearer error messages when cast fails

### In-app updates
- Release notes render as markdown (headings, lists, bold) instead of raw text

## 0.1.18 — 2026-07-03

### Playback
- **Seek during transcoding** — scrubbing and skip-ahead now restart HLS at the correct position instead of staying at the start
- Scrub bar previews the target time while dragging; seek commits on release so transcoding is not restarted on every pixel

## 0.1.17 — 2026-07-03

### Playback
- **Loading & buffering feedback** — spinner while preparing, loading, or re-buffering; buffer range shown on the scrub bar
- **Audio fix** — auto-switch to transcoded playback when the browser cannot decode the file's audio (AC3, DTS, etc.)
- FFmpeg HLS transcoding now explicitly maps the first audio track
- Volume no longer stuck at zero from a saved slider value

## 0.1.16 — 2026-07-03

### UI
- **Media pages** — related films or series from your library below the title (matched by genre)
- **Watch page** — Details button moved to the far right of the title bar
- **Home** — removed the large Settings button from the hero (Settings stays in the navbar)

### In-app updates
- Update progress steps now advance live during upgrades (dedicated progress polling + smarter phase detection)

## 0.1.15 — 2026-07-03

### Playback
- Watch progress saves every **10 seconds** while playing
- Also saves on **pause** and when leaving the page
- More reliable saves when duration comes from stream info (HLS/transcoding)

### In-app updates
- Update script resets local changes before checking out a release tag on the server

## 0.1.14 — 2026-07-03

### UI
- **Continue** on the home hero picks up your last watched movie or episode (replaces "Play recent")
- Recently added panel uses **Open** to browse titles instead of starting playback

### Playback
- Watch page **resumes saved progress** automatically when you return to something in progress

### In-app updates
- Update checks use **git tags** instead of the GitHub API — avoids rate limits on shared hosts
- Release notes load from `CHANGELOG.md` (no API needed)
- Update script **stops the running process** before restart so new builds actually go live

## 0.1.13 — 2026-07-03

### UI
- **Settings nav** — Settings icon highlights correctly on the settings page (trailing-slash paths)
- **Condensed settings** — tighter layout, shared section component, shorter copy, compact system status rows

## 0.1.12 — 2026-07-03

### In-app updates
- **Live update progress** — step checklist (prepare, download, build, restart), status message, elapsed time, and recent log output while upgrading
- Update modal opens automatically and stays visible until the server restarts
- Navbar update chip shows the current step instead of a generic "Updating" label

### UI
- Removed confusing **"Local signal"**, **"Signal online"**, and **"Control room"** copy — plain MEDIA! branding and Settings labels throughout

## 0.1.11 — 2026-07-03

### UI
- **Home hero** — "Play recent" starts playback directly; poster art in the featured panel; fewer layout flashes on refresh
- **Plain language** — removed "signal online", "local signal", and other jargon from Home and Settings
- **Search** — navbar bar is the only input; results drop down below as you type
- **Watch page** — new **Details** button shows file name, path, size, codecs, resolution, and playback mode
- Symlinked files show a note and resolved target path in Details

### API
- `/api/home` includes `tmdbConfigured`, library counts, and `recentPlay` watch target
- `/api/stream/:id/info` includes file path, codecs, bitrate, and symlink metadata

## 0.1.10 — 2026-07-03

### UI
- **Layout shift fixes** on Home and Settings — stable skeletons and reserved space while data loads
- **Static page shells** prerender at build time; dynamic content hydrates in client islands (PPR-like with static export)
- **Scroll arrows** on horizontal poster rows (Continue Watching, Recently Added) when content overflows
- Settings background polling no longer flashes the loading state every few seconds
- Navbar reserves space for the update button so it appearing does not shift nav items

## 0.1.9 — 2026-07-03

### UI
- **Header redesign** — centered search bar on desktop, segmented Home/Settings nav, compact update chip
- **Search** opens with **⌘K / Ctrl+K**; full-width search row on mobile
- **Update button** restyled to match the new header

## 0.1.8 — 2026-07-03

### UI
- **Search button sizing** matches Home and Settings in the navbar

## 0.1.7 — 2026-07-03

### In-app updates
- **Automatic update checks** on app load and when opening Settings — no need to press Check for updates

## 0.1.6 — 2026-07-03

### UI
- **Navbar order** — Home, Search, Settings, then Update available on the far right

## 0.1.5 — 2026-07-03

### Video player
- **TV episode titles** in the top bar now show the series name, episode name, and season/episode number (e.g. `Show — Pilot (Season 1 Episode 1)`)

## 0.1.4 — 2026-07-03

### In-app updates
- **Fixed Update now failing silently** when git remote used SSH — updates now force HTTPS, fall back to clone+rsync, and pass `pnpm` PATH to the update subprocess
- **Update available** button in the navbar opens a modal to start upgrades from anywhere in the app

### Search
- **Inline search popover** in the header replaces the separate search page — results appear as you type

## 0.1.3 — 2026-07-03

### Video player
- **Volume control** in the player — mute/unmute button with a slider (hover on desktop, popover on mobile)
- Volume level persists across sessions

## 0.1.2 — 2026-07-03

### Library scanning
- **Adding a library no longer hangs** — scans run in the background; the API returns immediately
- **Manual scan** returns right away while progress shows in the UI
- **File watcher hardening** — ignores source code, dev folders, and non-media files so large non-media trees (e.g. Go source) won't exhaust inotify watchers or crash the server
- **Scan walks skip** `node_modules`, `.git`, `go1`, and other common dev directories

## 0.1.1 — 2026-07-03

### In-app updates
- **Settings → Updates** checks GitHub Releases and shows an **Update now** button with a link to release notes
- Fixed install detection on nested deploy paths (e.g. shared hosting under `~/apps/media-app`)
- Update script supports release tags, user-space restart (`~/.startup/media-app`), and non-interactive apply

### Transcoding & quality
- **480p / 720p / 1080p** quality picker in the player (Original plays the file directly)
- Fixed transcoding on FFmpeg 4.x by generating HLS playlists server-side from segments
- Fixed quality switching jumping to random timestamps — transcode now resumes from your current position

### Subtitles
- Search and download subtitles from **OpenSubtitles.com** while watching
- Switch between local, embedded, and downloaded tracks from the CC menu
- OpenSubtitles API key configuration in Settings

### Library decks
- Custom browse collections built from hand-picked folders
- Folder picker can browse **any readable path on the server**, not just library subfolders

### Other
- Password protection for the web UI
- Real-time library scan progress in the UI
- TV show duplicate fix (match by TMDB ID during scans)

## 0.1.0 — 2026-07-03

Initial release: self-hosted media server with library scanning, TMDB metadata, direct play, HLS transcoding, Chromecast, and the web UI.
