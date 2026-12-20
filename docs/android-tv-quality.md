# Android TV quality and Play Store readiness

Last audited **December 19, 2026** against the [Android TV app quality guidelines](https://developer.android.com/docs/quality-guidelines/tv-app-quality) (updated December 2, 2026), the [TV icon guidelines](https://developer.android.com/design/ui/tv/guides/system/tv-app-icon-guidelines), the [TV memory limits](https://developer.android.com/training/tv/playback/memory), and Google Play's [target API requirement](https://developer.android.com/google/play/requirements/target-sdk).

The release target is **Tier 3 — TV Ready**, which is the submission baseline. Tier 2 and Tier 1 contain optional capabilities. The Play release currently targets Android TV API 34, which satisfies the TV-specific Play requirement through the current 2026 policy; recheck Google's deadline before each future release.

## Tier 3 checklist audit

| Criteria | Compliance evidence |
| --- | --- |
| TV-LM, TV-LB, TV-BN | `SetupActivity` declares `ACTION_MAIN` + `LEANBACK_LAUNCHER`. The manifest uses an adaptive launcher icon without the deprecated `roundIcon`. Its density-specific foreground and monochrome layers use the canonical MEDIA! app icon (`packages/site/public/app-icon.png`), and density-specific `mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/tv_banner.png` files at 160×90 through 640×360 reproduce the wordmark from `docs/brand/media-logo.svg`. |
| TV-LS, TV-LO, TV-TR, TV-OV, TV-DP, TV-DM, TV-DB | Both activities are landscape-only, opaque, and full-screen. Web transforms, focus paths, setup controls, dialogs, and player chrome use at least a 5% horizontal/vertical safe area on TV. Remote Back unwinds menus, returns to Home, then exits to the TV launcher. All app actions remain reachable without a Menu key. |
| TV-ML, TV-MT, TV-PS | The manifest declares Leanback and makes touch, telephony, camera, Bluetooth, NFC, GPS, microphone, and generic sensor hardware optional. `minSdk` is 21, below the API 31 ceiling. |
| TV-NP | Google Play builds publish no system Watch Next or preview-channel rows and do not package `androidx.tvprovider`, its restricted APIs, or `READ_EPG_DATA`/`WRITE_EPG_DATA`. Video pauses when the app leaves the foreground and no media service continues playing in the background. Sideload/debug builds retain local launcher integration separately. |
| TV-PC, TV-PP | Native D-pad injection maps Center to play/pause and Left/Right to seek when chrome is hidden. Dedicated Rewind, Fast Forward, Play, Pause, and Play/Pause remote keys are forwarded to the player. |
| TV-BU, TV-BY | `FLAG_KEEP_SCREEN_ON` is held only for active foreground video playback, including buffering/seeking. Pausing, leaving the player, or switching apps clears it and permits Ambient Mode. |
| TV-WB | All web content stays in the in-app WebView. Main-frame navigation is blocked for other hosts or disallowed schemes. |
| TV-ME | `ActivityManager.isLowRamDevice()` is included in the allocator policy. Low-RAM devices cap ExoPlayer's buffer at 24 MB; active memory pressure caps it at 64 MB; playback gates and chunk sizes are derived from the resulting capacity and covered by unit tests. A physical 1 GB low-RAM TV is still required for final memory-profiler evidence. |
| TV-G1, TV-G6 | Release verification builds an Android App Bundle. The app ships no `lib/**.so` native libraries, so all bundle APKs support 32-bit, 64-bit, and 16 KB page-size runtimes. `minSdk=21`, `targetSdk=34`, `versionCode=58`, `versionName=1.5.42`. |
| TV-G2 | The release `network_security_config` compiles with `cleartextTrafficPermitted=false`; only sideload/debug allow LAN HTTP. Release accepts HTTPS only, blocks non-HTTPS playback, excludes app preferences from backup/device transfer, and packages only `INTERNET`, `ACCESS_NETWORK_STATE`, and AndroidX's non-exported dynamic-receiver permission. |
| TV-G3, Android lint | `./gradlew :app:lintRelease` passes with **0 errors**. Remaining warnings are non-blocking dependency-update notices, intentional inlined MediaFormat constants, API-version attributes ignored by old releases, obsolete SDK guards, and a harmless root-frame optimization note. |
| TV-G4, TV-G5 | The Play Console still needs a current unaltered 1920×1080 TV screenshot and App Access credentials for an externally reachable HTTPS demo server. These are listing/reviewer assets and cannot be completed from the repository alone. |

Advertising, game-controller, Live-tab, audio-only background, and Picture-in-Picture criteria do not apply.

## Checks completed for 1.5.42

- `./gradlew :app:testDebugUnitTest :app:lintRelease :app:assembleRelease :app:bundleRelease :app:assembleSideload` passes.
- Release AAB: `packages/android-tv/app/build/outputs/bundle/release/app-release.aab` (7.9 MiB, 8,310,649 bytes), SHA-256 `b9df9ea718fc356a8893cbcdd079640323b0bf37738b6489c6e24228a4f584b1`.
- The AAB contains no `base/lib/` or `.so` entries and includes Baseline Profile metadata.
- Launcher icon and banner resources use the canonical MEDIA! artwork: adaptive and legacy icons match the site/PWA icon, the monochrome layer preserves the same `M!` geometry, and TV banners reproduce `docs/brand/media-logo.svg`.
- Release badging reports `minSdkVersion=21`, `targetSdkVersion=34`, version `1.5.42` (58), and no TV EPG permissions.
- Compiled release network config reports `cleartextTrafficPermitted=false`; sideload reports `true`.
- Connected Hisense Android TV (Android 11/API 30, 1920×1080, density 320) was used to verify the 1.5.42 sideload installation and physical D-pad/Back behavior: hero focus moved to Details, Down reached the full Continue Watching card, Left opened the hidden sidebar, and Back restored the Home card.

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

These are external release steps and are not verifiable from the repository:

1. Upload the signed `app-release.aab` to a testing track first and run the Play pre-launch report.
2. Set the public privacy policy URL to `https://www.projectmedia.app/privacy/` and confirm the in-app privacy notice matches it.
3. Complete Data safety, including the user-configured server connection, stored server address/session token, Android system speech recognizer used by voice search, and the absence of app analytics or ads.
4. Populate App Access with the full HTTPS demo-server address and test password so reviewers can reach the complete experience.
5. Upload at least one unaltered, high-resolution Android TV screenshot from 1.5.42 after installing it on the reference TV.
6. Recheck the target API requirement and Play policy deadlines before each later release.

## Build artifacts

```sh
cd packages/android-tv
./gradlew :app:testDebugUnitTest :app:lintRelease :app:assembleRelease :app:bundleRelease :app:assembleSideload
```

- Play bundle: `app/build/outputs/bundle/release/app-release.aab`
- Release APK (verification only): `app/build/outputs/apk/release/app-release-unsigned.apk`
- Sideload/debug-signed APK: `app/build/outputs/apk/sideload/app-sideload.apk`
