# Google Play listing assets

These files cover the Android TV graphics and listing copy that are separate from the launcher assets packaged in the APK. Check the current limits in the [Google Play store listing guidance](https://support.google.com/googleplay/android-developer/answer/9866151?hl=en) before uploading.

## Graphics

| Play Console field | File | Format |
| --- | --- | --- |
| App icon | [`packages/site/public/app-icon.png`](../../packages/site/public/app-icon.png) | 512×512, 32-bit RGBA PNG, 16.6 KB |
| Feature graphic | [`feature-graphic-1024x500.png`](feature-graphic-1024x500.png) | 1024×500, 24-bit RGB PNG without alpha, 223 KB |
| Android TV banner | [`android-tv-banner-1280x720.png`](android-tv-banner-1280x720.png) | 1280×720, 24-bit RGB PNG without alpha, 22 KB |

The feature graphic combines the MEDIA! wordmark and tagline with the Home screen capture in `packages/site/public/screenshots/tv-home.png`. The TV banner renders the wordmark from `docs/brand/media-logo.svg` at the full Play listing size.

Suggested alt text:

- **App icon:** Official cyan and lime MEDIA! wordmark on the dark brand background.
- **Feature graphic:** MEDIA! wordmark and the message “Stream your library on the big screen” beside the Android TV Home screen.
- **TV banner:** MEDIA! wordmark in cyan and lime on a dark background.
- **Home screenshot:** Android TV Home with a featured title, Resume and Details actions, and a Continue Watching row.
- **Series screenshot:** Android TV series page with season selection, episode list, and resume progress.
- **Settings screenshot:** Android TV settings with library scanning, download status, and Server settings.
- **Setup screenshot:** Android TV setup screen for entering a MEDIA! server address over HTTPS.

## Screenshot candidates

At least one unaltered screenshot from the current Android TV release is required, and the general listing guidance asks for at least two screenshots. Existing captures in `packages/site/public/screenshots/`:

| File | Dimensions | Color type | Use |
| --- | --- | --- | --- |
| `tv-home.png` | 1920×1080 | 24-bit RGB, no alpha | Valid format; confirm it matches the Play release before upload. |
| `tv-series.png` | 1920×1080 | 24-bit RGB, no alpha | Valid format; confirm it matches the Play release before upload. |
| `tv-settings.png` | 1920×1080 | 24-bit RGB, no alpha | Valid format; confirm it matches the Play release before upload. |
| `tv-setup.png` | 1920×1080 | RGBA with alpha channel | Do not upload as-is; capture an opaque RGB screenshot from the Play release. |

## Listing copy

App name: **MEDIA!**

Short description (59 characters):

> Stream your self-hosted movie and TV library on Android TV.

Full description:

> MEDIA! brings your self-hosted movie and TV library to Android TV with a couch-first interface built for the remote.
>
> Connect to your own MEDIA! server over HTTPS, then browse your libraries, pick up from Continue Watching, explore movies and series, and search with the on-screen keyboard or voice search. Playback runs natively on Android TV, with support for direct play and adaptive streaming when your server transcodes.
>
> MEDIA! for Android TV requires a MEDIA! server that you run or access. The app does not include movies, TV shows, or a hosted media library. There are no subscriptions, ads, or in-app purchases.
