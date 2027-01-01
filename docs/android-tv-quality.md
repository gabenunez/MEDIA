# Android TV quality and Play Store readiness

Last audited **December 31, 2026** against the [Android TV app quality guidelines](https://developer.android.com/docs/quality-guidelines/tv-app-quality) (updated December 2, 2026), the [TV icon guidelines](https://developer.android.com/design/ui/tv/guides/system/tv-app-icon-guidelines), the [TV memory limits](https://developer.android.com/training/tv/playback/memory), the [store listing asset requirements](https://support.google.com/googleplay/android-developer/answer/9866151?hl=en), the [app content requirements](https://support.google.com/googleplay/android-developer/answer/9859455?hl=en), and Google Play's [target API requirement](https://developer.android.com/google/play/requirements/target-sdk) (updated December 16, 2026).

The release target is **Tier 3 — TV Ready**, which is the submission baseline. Tier 2 and Tier 1 contain optional capabilities. The Play release currently targets Android TV API 34, which satisfies the TV-specific Play requirement through the current 2026 policy; recheck Google's deadline before each future release.

## Tier 3 checklist audit

| Criteria | Compliance evidence |
| --- | --- |
| TV-LM, TV-LB, TV-BN | The adaptive launcher icon appears in Android TV Launcher and uses the official vector MEDIA! wordmark within the circular safe zone for both full-color and themed icons. Legacy density assets use the same artwork. The in-app launcher banner has density assets from 160×90 through 640×360, including the required 320×180 xhdpi banner, and contains the MEDIA! name. |
| TV-LS, TV-LO, TV-OV, TV-TR | Both activities are landscape-only, opaque, and full-screen. Emulator runs reached setup and Home without crashes; TV layout regressions check 5% safe areas and whole controls at 720p and 1080p. |
| TV-DP, TV-DM, TV-DB | D-pad controls reach setup, Home, menus, playback, and settings without a Menu key. Back unwinds menus, returns to Home, then exits to the TV launcher. |
| TV-PS, TV-ML, TV-MT | The Play release uses `minSdk=24`; sideload and debug builds keep API 21 support. `SetupActivity` declares `ACTION_MAIN` + `LEANBACK_LAUNCHER`. The manifest declares Leanback and makes touch, telephony, camera, Bluetooth, NFC, GPS, microphone, and generic sensor hardware optional. |
| TV-WB | All web content stays in the in-app WebView. Main-frame navigation is blocked for other hosts or disallowed schemes, and the client does not launch a browser app. |
| TV-NP, TV-PN, TV-PC, TV-PP, TV-BU, TV-BY | Video pauses when the app leaves the foreground and no media service continues playing in the background. Release builds publish no system Watch Next items or preview-channel rows and do not package `androidx.tvprovider`; sideload/debug retain that integration separately. Native D-pad injection maps Center to play/pause and Left/Right to seek when chrome is hidden. Dedicated transport and Play/Pause keys are forwarded to the player. `FLAG_KEEP_SCREEN_ON` is held only during active foreground video playback. |
| TV-ME | `ActivityManager.isLowRamDevice()` is included in the allocator policy. Low-RAM devices cap ExoPlayer's buffer at 24 MB; active memory pressure caps HD at 64 MB while UHD keeps a 160 MB floor for large keyframe-aligned HLS segments. The UHD loading window is at least 60 seconds, subject to the allocator byte ceiling. Original UHD buffers at the saved position and normally starts with 8 seconds of video. Waiting for an extra startup reserve is capped at five seconds after the normal minimum is ready and 15 seconds from player preparation. Progressive ranges have a 20 second socket read timeout and a 25 second budget across active I/O calls, excluding intentional pauses while the playback buffer is full. A physical low-RAM TV memory profile is still required before submission. |
| TV-G1, TV-G6 | The release format is an Android App Bundle. The app ships no `lib/**.so` native libraries, so the bundle supports 32-bit, 64-bit, and 16 KB page-size runtimes. `minSdk=24`, `targetSdk=34`, `versionCode=82`, `versionName=1.5.66`. Signed version 82 was submitted to Google Play closed testing on December 31, 2026. |
| TV-G2 | The release `network_security_config` compiles with `cleartextTrafficPermitted=false`; only sideload/debug allow LAN HTTP. Release accepts HTTPS only, blocks non-HTTPS playback, excludes app preferences from backup/device transfer, and packages no ads, analytics, or crash-reporting SDKs. The manifest requests only `INTERNET`, `ACCESS_NETWORK_STATE`, and AndroidX's non-exported dynamic-receiver permission. |
| TV-G3, Android lint | Unit tests, release build, and `./gradlew :app:lintRelease` pass with **0 errors**. Remaining warnings are non-blocking API-level notes and the legacy full-bleed launcher PNG shape check. Emulator setup checks passed at 720p and 1080p. End-to-end Play release review with the demo server is still pending. |
| TV-G4, TV-G5 | Play Console still needs current unaltered TV screenshots plus App Access sign-in instructions and credentials for an externally reachable HTTPS demo server. These are listing/reviewer assets and cannot be verified from the repository alone. |

Conditional criteria that do not apply: TV-LG and TV-DK/TV-GP/TV-GC (not a game); TV-DL (no Live-tab feed); TV-AP/TV-AD/TV-AU/TV-AA (no ads); TV-PA (video apps do not publish system playback controls); TV-BA (no audio-only mode); and TV-IC/TV-IP/TV-IQ/TV-IH/TV-IE/TV-IS/TV-IX (no Picture-in-Picture).

## Checks completed for 1.5.66

- `./gradlew :app:testDebugUnitTest :app:assembleDebug :app:assembleRelease :app:bundleRelease` passes with the Play upload signing configuration.
- Signed release AAB: `packages/android-tv/app/build/outputs/bundle/release/app-release.aab` (8,050,604 bytes), SHA-256 `12e1b47385b62886e0058d90cba034bc6661a34be93832b418771a2aae1e11df`. `jarsigner -verify` succeeds with the MEDIA Android TV Upload certificate. Version 82 (1.5.66) was submitted to Google Play closed testing on December 31, 2026.
- Release badging reports package `app.projectmedia.tv`, `minSdkVersion=24`, `targetSdkVersion=34`, version `1.5.66` (82), and no TV EPG permissions.
- The AAB contains no `base/lib/` or `.so` entries.
- The Android TV API 36 emulator verified the Play setup screen at 1920×1080 / 320 dpi and 1280×720 / 213 dpi. The QR code, `www.projectmedia.app/link`, four-character pairing code, and all controls fit fully; D-pad focus reached server entry, Connect, and Privacy policy, Back returned from the privacy dialog, and Back exited setup.
- The same emulator verified the TV profile flow at 1080p and 720p: PIN unlock opens Home from a non-Home TV URL, the compact Add profile form fits without scrolling, and D-pad sign-up creates a Kids profile, selects it, and opens Home.
- The production `/link` page returned HTTP 200. The production relay stored an encrypted request, rejected a duplicate with 409, delivered it once, and returned 404 after deletion. Android and site unit tests cover P-256 ECDH and AES-256-GCM interoperability.
- The adaptive launcher icon restores the full MEDIA! mark across density assets, shared by the full-color and themed layers. Sideload and debug TV banners retain the full MEDIA! wordmark from `docs/brand/media-logo.svg`.

Earlier 1.5.42 checks established original 4K playback, embedded bitmap subtitle rendering, 16 KB page-size installation, and physical Hisense Android TV D-pad and Back behavior. The original UHD stream built an 8.1 second buffer at the saved position before playing, and native failure-path coverage prevents an automatic 1080p downgrade.

Previously verified emulator flows remain applicable: 720p setup/Home/Back, 1080p D-pad playback/seeking/play-pause/Ambient behavior, 4K artwork loading, and 16 KB-page Android 16 runtime installation with no native libraries. A physical low-RAM TV was not available for the final TV-ME profiler capture.

## TV usability audit — December 19, 2026

Reviewed the 1.5.42 Android TV shell and rebuilt TV web UI on the Android TV API 36 emulator at 1920×1080 / 320 dpi and 1280×720 / 240 dpi. The pass covered setup, Home, sidebar, Library, Favorites, Search, Settings, movie and 25-episode series pages, playback chrome, subtitles, appearance, quality, multi-track audio, and server-loss recovery.

Fixes made from the audit:

- The server-unreachable overlay now owns D-pad focus instead of relying on the TV shell staying mounted. Right moves from **Try again** to **Server settings**, Enter opens the native server menu, Left/Up/Down remain trapped in the overlay, and reconnecting restores a visible focus target or reloads the catalog with its initial focus.
- Long episode lists reserve `max(0.75rem, 5vh)` bottom padding. On a 25-episode season the focused bottom row cleared the screen edge by 65 px at 1080p (about 6%) and 47 px at 720p (about 6.5%), with whole rows visible and no cropped titles or images.
- Player drawers return focus to the active tab when pressing Up from a track list. The Audio action appears only when alternate tracks exist, and moving focus never changes the selected track, checkmark, status pill, or playback choice until Enter is pressed.
- The transport row remains inside the viewport at both tested resolutions. On the narrower 720p CSS width the Quality label collapses to its icon while the current quality stays visible in the player header and the control keeps its accessible label.

The full web suite passes (76 files, 602 tests), including regressions for reconnect-overlay focus, active player-tab navigation, safe-area padding, and the Option B drawers.

## Signs the Play upload bundle

The release build signs automatically when all four Play upload-key values are supplied through Gradle properties or environment variables:

```sh
export MEDIA_UPLOAD_STORE_FILE=/absolute/path/to/upload-keystore.jks
export MEDIA_UPLOAD_STORE_PASSWORD=…
export MEDIA_UPLOAD_KEY_ALIAS=…
export MEDIA_UPLOAD_KEY_PASSWORD=…

cd packages/android-tv
./gradlew :app:clean :app:bundleRelease
```

Without those values, `app-release.aab` is built unsigned and is not ready to upload. The Gradle build fails fast if only part of the signing configuration is provided. Enroll in Play App Signing and keep the upload keystore outside the repository.

## Play Console submission checklist

These items block or risk approval and cannot be verified in the repository alone.

### Release and reviewer access

1. **Sign the upload bundle.** Version 82 (1.5.66) was built with the Play upload key and submitted to closed testing. For a follow-up build, configure the four `MEDIA_UPLOAD_*` values, increment `versionCode` to 83 or higher, rebuild, verify the signature, and submit the new bundle.
2. **Provide an HTTPS demo server through App Access.** The Play release uses encrypted QR pairing through projectmedia.app/link and accepts only `https://` server addresses. Reviewers cannot reach any app functionality without a working MEDIA! server. Keep a stable, publicly reachable demo server online for the whole review with a valid certificate, a watchable library, and the full feature set enabled. Enter its complete address and password under **App content → Sign-in details**, including that it is entered on the first setup screen or through the encrypted QR flow. Use a dedicated review credential and rights-cleared demo media.
3. **Run release QA against that demo.** Install the signed Play artifact on the physical reference TV and emulator, complete setup with the review URL/password, play video, exercise D-pad transport and Back, and confirm sign-out/privacy access. Upload to a testing track and resolve Play pre-launch report findings before production.

### Store listing artwork and copy

Current Google Play listing requirements are separate from the icons packaged in the APK:

| Asset | Play requirement | Repository status |
| --- | --- | --- |
| Store icon | 512×512, 32-bit PNG with alpha, at most 1 MB | `packages/site/public/app-icon.png` is a valid 512×512 RGBA candidate. |
| Feature graphic | 1024×500, JPEG or 24-bit PNG with no alpha | `docs/play-store/feature-graphic-1024x500.png` is ready. |
| Android TV listing banner | 1280×720, JPEG or 24-bit PNG with no alpha | `docs/play-store/android-tv-banner-1280x720.png` is ready. This is separate from the 320×180 xhdpi banner packaged in the APK. |
| Android TV screenshots | At least one current, unaltered TV screenshot; general listing rules also call for at least two screenshots across supported device types | `packages/site/public/screenshots/tv-home.png`, `tv-series.png`, and `tv-settings.png` are 1920×1080 RGB candidates. `tv-setup.png` has an alpha channel and is not uploadable as-is. Capture and upload current screenshots from the Play release; do not assume the marketing captures are current. |

A complete listing also needs the app name, short description (80 characters), full description, contact email, category, and declared content. Draft copy and alt text are in [`docs/play-store/README.md`](play-store/README.md). Complete and confirm these fields in Play Console.

### Privacy and policy declarations

1. **Keep the updated privacy policy live.** `https://www.projectmedia.app/privacy/` returns HTTP 200 over HTTPS and the production deployment was verified on December 31, 2026 (main commit `a62f3180`). The live policy covers the Play TV app's encrypted QR relay, HTTPS password flow, on-device server/token storage, voice search through Android's speech recognizer, and local deletion/sign-out, and is dated December 31, 2026. The Play release shows its privacy notice during setup and in Server settings.
2. **Complete Data safety accurately.** The app has no developer-operated analytics, ads, crash reporting, or cloud account. It does transmit the server password, search terms, and library/playback requests to the user-configured server over HTTPS; speech is sent to Android's system recognizer when voice search is chosen. Those flows must be mapped against the current definitions of collection, sharing, ephemeral processing, and user-initiated transfer. Do not select “no data collected” without confirming that treatment. The declaration is global across every distributed artifact and must match the privacy policy and observed network behavior. There is no Play account-deletion form requirement when the app creates no developer account, but the policy must still explain that signing out clears only the TV and that the server operator handles server records.
3. **Finish App content declarations.** Declare **No ads**, choose and justify the target audience, complete the IARC content-rating questionnaire (unrated apps can be removed), and confirm the app category and developer contact details. No dangerous permissions or Sensitive Permissions declaration should be requested by the Play release.

### Account and device gates

- **New personal developer accounts:** accounts created after November 13, 2023 must run a closed test with at least 12 testers opted in continuously for the preceding 14 days, then receive production-access approval. This adds at least two weeks before production even when the app and listing are complete. Organization accounts and older accounts are not subject to that rule.
- **Low-RAM profile:** TV-ME still lacks a physical 1 GB low-RAM memory measurement. Functional heap-budget tests do not replace the requested memory profile. A failure on Google's low-RAM test device can result in rejection.
- **Target API:** Android TV apps may target API 34 or higher for new submissions under the August 31, 2026 rule, so `targetSdk=34` is accepted today. Google's rule also limits existing apps targeting API 34 or lower to devices running an Android version no newer than the target; plan an API 35+ upgrade to avoid future availability loss on newer Android TV OS releases.
- Recheck the Play Console policy status, target API deadline, and pre-launch report immediately before sending each release for review.

## Build artifacts

```sh
cd packages/android-tv
./gradlew :app:testDebugUnitTest :app:lintRelease :app:assembleRelease :app:bundleRelease :app:assembleSideload
```

- Play bundle: `app/build/outputs/bundle/release/app-release.aab`
- Release APK (verification only): `app/build/outputs/apk/release/app-release.apk`
- Sideload/debug-signed APK: `app/build/outputs/apk/sideload/app-sideload.apk`
