# Android TV quality

The release baseline is Tier 3 (TV Ready) in the [Android TV quality guidelines](https://developer.android.com/docs/quality-guidelines/tv-app-quality). Tiers 2 and 1 describe optional capabilities. The bundle includes a Baseline Profile, and the app uses the system recognizer and a foreground MediaSession. LAN HTTP and phone pairing are available in the sideload build. The browser-to-TV handoff is a MEDIA! feature; it does not implement Google Cast Connect. Engage SDK is not integrated.

| Checklist criteria | What to verify |
| --- | --- |
| TV-LM, TV-LB, TV-BN, TV-ML, TV-MT, TV-PS | Install on Android TV and open MEDIA! from the launcher. The manifest declares Leanback, makes touch hardware optional, and supports Android API 21 and later. The launcher uses an adaptive icon and a 320 × 180 xhdpi banner with the MEDIA! name. |
| TV-LS, TV-LO, TV-OV, TV-TR, TV-DP, TV-DM, TV-DB | Use just D-pad, OK and Back. Pair or enter an address, browse, search, open a title, use player menus, and change servers through the left rail. Back should close the current layer, return to Home, and then leave for the Android TV launcher. Check focus and screen edges at 720p and 1080p; also check UHD artwork at 4K. |
| TV-WB, TV-NP, TV-PC, TV-PP, TV-BU, TV-BY | Web content stays in the in-app WebView. With player controls hidden, press OK to pause/resume and Left/Right to seek. Check the dedicated Play/Pause key too. During active video the app keeps the display awake. Pausing, leaving the video, or switching apps should allow ambient mode; returning should leave the title paused. Video has no background service or system playback card. |
| TV-PN | The Play build does not publish to the optional system Watch Next row. Before enabling it, implement cross-device progress, next/new episode publication, and series deduplication, and verify certified launcher behavior. Sideload builds retain local launcher integration. In-app Continue Watching works independently. |
| TV-ME | Profile on a real device that reports `ActivityManager.isLowRamDevice()`. Use the [Android TV memory measurement procedure](https://developer.android.com/training/tv/playback/memory) during browsing, playback, and transitions. Screen resolution or the emulator heap size does not establish compliance with this limit. |
| TV-G1, TV-G6 | Submit the Android App Bundle. The bundle currently contains no app-supplied native libraries, so there are no ABI-specific libraries or native segments to align. Repeat bundle inspection whenever native dependencies are added, and test on 32-bit and 16 KB page-size devices for release. |
| TV-G2, TV-G3, TV-G4, TV-G5 | The Play build requires HTTPS and contains a privacy notice. The matching [public privacy policy draft](android-tv-privacy.md) needs the publisher's confirmation and a public URL. In Play Console, verify Data safety and other policy declarations and the listing, upload at least one unaltered high-resolution Android TV screenshot, and provide an externally reachable HTTPS demo server with a test catalog and review credentials. Give reviewers both the full server address and the password through App access. |

Game controls, ads, Live-tab feeds, audio-only background playback, and Picture-in-Picture do not apply to this app.

## Verified on the Android TV emulator

- **720p:** Manual sign-in, D-pad access to Server settings, Back to the launcher, and the full first Home shelf in a 640 × 360 WebView. Native playback also worked when the test server required no password.
- **1080p:** Opened a movie using D-pad and played it in ExoPlayer. Left and Right sought backward and forward, Center and the Play/Pause key paused and resumed, and Back returned to the launcher. Android held the display awake only during playback. Switching to Home removed the media session; returning to the app left the movie paused.
- **4K:** The emulator's display mode was 3840 × 2160 while Android kept the WebView surface at 1920 × 1080. The hero requested and loaded the original 3840-pixel image, the first shelf fit below it, and D-pad and Back worked.

## Play artifact verification

The pre-release verification used `com.media.app` version `1.5.35` (51), App Bundle SHA-256 `b249259bc52f9fe333a1a74cd55e4b010522921b9fa488dd46945aa828c7e4fe`. Bundletool validated it and extracted the same APK for `armeabi-v7a`, `x86`, `arm64-v8a`, and `x86_64`. It contains no app native libraries. The extracted APKs used a local test signature; the AAB was unsigned.

- **Android TV, 1080p:** Installed the APK extracted from the bundle. Android lists its Leanback launcher entry. D-pad reached the privacy notice, and entering a plain HTTP server address produced the HTTPS error without connecting. Captured an unaltered 1920 × 1080 setup screenshot.
- **16 KB runtime:** Installed the same APK on Google's ARM64 Android 16 handset image. `getconf PAGE_SIZE` reported `16384`. HTTPS sign-in and native video playback both worked against the fixture server. Its test CA was trusted by that emulator only and was not packaged in the app.

Full release verification is still open. The architecture check verifies Play package delivery; it is not a test of playback on a 32-bit runtime. No physical low-RAM TV or device lab was available to measure TV-ME. The Play Console draft, its public privacy URL, Data safety and App access, screenshot upload, and Play review have not been verified.

## Build the Android artifacts

```sh
cd packages/android-tv
./gradlew :app:testDebugUnitTest :app:assembleDebug :app:bundleRelease
```

The Play bundle is `app/build/outputs/bundle/release/app-release.aab`. Sign it with your Play upload key before uploading. `assembleSideload` produces the separately debug-signed `app/build/outputs/apk/sideload/app-sideload.apk` for ADB installs.
