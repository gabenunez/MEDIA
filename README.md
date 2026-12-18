# MEDIA!

Self-hosted movies and TV. One Node app, SQLite, FFmpeg for transcoding.

**[github.com/gabenunez/media-app](https://github.com/gabenunez/media-app)**

![MEDIA! home screen — library stats, recently added, and continue watching](docs/screenshots/home.png)

## Promotional website

The marketing site lives in `packages/site` as a static Next.js export. It includes the product tour, installation guide, Plex migration walkthrough, searchable changelog, and real web and Android TV screenshots.

```bash
pnpm site:dev     # http://localhost:3001
pnpm site:build   # static output in packages/site/out
```

## Install

**Docker (recommended)**

```yaml
# docker-compose.yml
services:
  media:
    image: ghcr.io/gabenunez/media-app:latest
    container_name: media
    restart: unless-stopped
    ports:
      - "8096:8096"
    volumes:
      - ./config:/config
      - ./data:/data
      - /path/to/movies:/media/movies:ro
      - /path/to/tv:/media/tv:ro
```

Replace `/path/to/movies` and `/path/to/tv` with your own folders. Remove either mount if you only have one type of media, then run:

```bash
docker compose up -d
```

Open `http://localhost:8096` and add your first library using the path inside the container (such as `/media/movies`). Full guide: **[docs/docker.md](docs/docker.md)**.

**Linux VPS (no Docker)**

```bash
curl -fsSL https://raw.githubusercontent.com/gabenunez/media-app/main/install.sh | bash
```

Open `http://YOUR_SERVER:8096` to add your first library if you haven't already added folders in the installer.

**From source**

```bash
git clone https://github.com/gabenunez/media-app.git && cd media-app
pnpm install && pnpm build && pnpm start
```

Dev with hot reload: `./scripts/dev.sh`

**Update**

- **Docker:** `docker compose pull && docker compose up -d`
- **Other installs:** Settings → Updates in the app, or `./update.sh`

## Setup

1. On Home, choose **Movies** or **TV Shows** and pick a folder on the server.
2. Select **Add and scan**. Open your first title when it's ready, or expand **Make it yours** for optional posters, subtitle search, and TV theme music. Add more folders in **Settings → Media Libraries**.

**Settings → Media Libraries** shows each library's current scan phase and latest result, including Fanart searches, saved artwork, and images the scanner couldn't use.

You can browse and watch without an API key. To add posters and descriptions, enter a [TMDB API key](https://www.themoviedb.org/settings/api) in **Settings → API keys** whenever you're ready.

If two movies or shows share a title, include the release or premiere year so they appear separately. For example, use `Little Women (1994).mkv` and `Little Women (2019).mkv` for the movies, and `Little Women (2017)/Season 01/` for the TV adaptation.

## Integrations

MEDIA! connects to a few external services. All API keys are optional for playback.

| Integration | What it does | Setup |
|-------------|--------------|-------|
| **[TMDB](https://www.themoviedb.org/)** | Posters, descriptions, cast, and library matching | **Settings → API keys** — free key at [themoviedb.org/settings/api](https://www.themoviedb.org/settings/api) |
| **[fanart.tv](https://fanart.tv/)** | Library scans download clear logos and player backgrounds for new and existing titles. Fanart.tv also provides TV show theme music. | **Settings → API keys** — free key at [fanart.tv/get-an-api-key](https://fanart.tv/get-an-api-key/) |
| **[ThemerrDB](https://app.lizardbyte.dev/ThemerrDB)** | Movie theme music (and TV fallback when fanart.tv has none) | Automatic via yt-dlp — no key needed |
| **[OpenSubtitles](https://www.opensubtitles.com/)** | Search and download subtitles during playback | **Settings → API keys** — free key at [opensubtitles.com/en/consumers](https://www.opensubtitles.com/en/consumers) |
| **[Wyzie](https://docs.wyzie.io/)** | Extra subtitle sources (SubDL, Podnapisi, and more) during playback | **Settings → API keys** — free key at [store.wyzie.io/redeem](https://store.wyzie.io/redeem) |
| **Plex** | Import resume points and watched state from a local Plex library database | **Settings → Import from Plex** — reads `com.plexapp.plugins.library.db` on the server host |
| **Google Chromecast** | Cast from the web player to Chromecast devices | Built in — requires FFmpeg for formats Chromecast can't play directly |
| **Cast to TV** | Send playback from a phone/browser to the Android TV app on the same LAN | Use the cast button on the watch page when a TV receiver is online |
| **GitHub** | In-app update checks and one-click upgrades | Automatic — uses git tags and `CHANGELOG.md` from [github.com/gabenunez/media-app](https://github.com/gabenunez/media-app) |

**Also built in:** FFmpeg transcoding (HLS remux/transcode), embedded subtitle tracks, local `theme.mp3` files in media folders, and TV-mode web UI for browsers and the Android TV shell.

The server fills in missing timeline and chapter previews while playback is idle, starting with the most recently added movies and episodes. It processes one file at a time and caches compact sprites (WebP when available, JPEG otherwise). A title may not have previews on its first play while the library is still being processed.

## Android TV app

The Android TV client is a thin shell that connects to your MEDIA! server over the LAN and loads the web UI in TV mode.

**Requirements:** JDK 17+, Android SDK (Android Studio recommended).

```bash
pnpm android:build
```

APK output: `packages/android-tv/app/build/outputs/apk/debug/app-debug.apk`

**Sideload on Android TV**

If your server uses `http://`, use the sideload APK and enter its full address, including the port if it uses one (for example, `http://192.168.1.50:8096`). Build and install it with `pnpm tv-deploy:release`, or follow the ADB steps below with the debug APK.

1. Enable developer options and USB/network debugging on the TV (or use `adb connect TV_IP`).
2. Install: `adb install packages/android-tv/app/build/outputs/apk/debug/app-debug.apk`
3. Open **MEDIA!** from the Android TV launcher.
4. Enter your server address (e.g. `192.168.1.50` port `8096`).

Pair from your phone using the QR code, or enter the address and password with the remote. To switch servers after setup, open the left navigation rail and select **Server settings → Change server**. Native **ExoPlayer** handles video behind the web UI; voice search is available when the device has a system speech recognizer.

Use `pnpm android:bundle` to build the unsigned Android App Bundle for Google Play. The Play build takes a server URL over HTTPS and includes its privacy notice in setup and Server settings. `pnpm android:build:release` still builds an APK signed with the debug key for sideloading, with LAN HTTP and QR pairing. See the [Android TV quality checklist](docs/android-tv-quality.md) for verification and Play submission steps.

## License

MIT
