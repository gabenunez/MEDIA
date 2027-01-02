<h1 align="center">
  <img src="docs/brand/media-logo.svg" alt="MEDIA!" width="560">
</h1>

<p align="center"><strong>Your movies and TV. Your server. Your rules.</strong></p>

<p align="center">
  <a href="https://github.com/gabenunez/MEDIA/releases"><img src="https://img.shields.io/github/v/release/gabenunez/MEDIA?style=flat-square&color=22d3c5" alt="Latest release"></a>
  <a href="https://github.com/gabenunez/MEDIA/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/gabenunez/MEDIA/ci.yml?branch=main&style=flat-square&label=CI" alt="CI"></a>
</p>

> **Stable:** [MEDIA! 1.1.10](https://github.com/gabenunez/MEDIA/releases/tag/v1.1.10). Beta builds are on [GitHub Releases](https://github.com/gabenunez/MEDIA/releases).

MEDIA! is a free, self-hosted media server for the movies and TV you already own. Stream from a browser or Android TV without a subscription or cloud account.

[Website](https://www.projectmedia.app) · [Install](#install) · [Docs](https://www.projectmedia.app/docs/) · [Plex migration](#switching-from-plex) · [Android TV](#android-tv-app) · [Changelog](CHANGELOG.md) · [Privacy](https://www.projectmedia.app/privacy/)

## Screenshots

| Web app | Android TV |
| --- | --- |
| ![MEDIA! web Home](packages/site/public/screenshots/web-home.png) | ![MEDIA! Android TV Home](packages/site/public/screenshots/tv-home.png) |

| Web series page | Android TV series page |
| --- | --- |
| ![MEDIA! web series page](packages/site/public/screenshots/web-series.png) | ![MEDIA! Android TV series page](packages/site/public/screenshots/tv-series.png) |

| Web settings | Android TV settings |
| --- | --- |
| ![MEDIA! web Studio settings](packages/site/public/screenshots/web-settings.png) | ![MEDIA! Android TV settings](packages/site/public/screenshots/tv-settings.png) |

## Features

- **Playback:** Direct play, HLS remuxing, hardware transcoding, original 4K buffering, profile-language audio defaults, styled and bitmap subtitles, a readable subtitle language picker, intro and credits skipping, and next-episode prompts.
- **Casting and downloads:** Chromecast, AirPlay, Android TV casting, and direct downloads.
- **Libraries:** Movies, TV, custom Decks, favorites, series-grouped live download cards with matched artwork, and Plex watch-history import.
- **Profiles:** Owner, Adult, and Kids profiles with PINs, signed profile selection, per-profile default languages, ratings, hidden titles, avatars, and TV-native profile sign-up.
- **Artwork:** 4K posters that fill their cards, backdrops, episode stills, timeline previews, and generated placeholders for missing images.
- **Setup and updates:** Guided onboarding, optional API keys tested before saving, Docker and native installs, owner-only update notifications and in-app upgrades, staged updates, and rollback.
- **Monitoring:** Active playback sessions, adaptive encoding, phase-aware scan and metadata progress, downloads, and background marker jobs.

## Install

### Docker Compose (recommended)

```yaml
services:
  media:
    image: ghcr.io/gabenunez/media:latest
    container_name: media
    restart: unless-stopped
    ports:
      - "1818:1818"
    volumes:
      - ./config:/config
      - ./data:/data
      - /path/to/movies:/media/movies:ro
      - /path/to/tv:/media/tv:ro
```

Set your media paths, remove unused mounts, then run:

```bash
docker compose up -d
```

Open `http://localhost:1818`. Docker installs list folders already mounted under `/media` so you can add them as libraries. See [docs/docker.md](docs/docker.md) for reverse proxy and troubleshooting details.

### Linux without Docker

```bash
curl -fsSL https://raw.githubusercontent.com/gabenunez/MEDIA/main/install.sh | bash
```

Open `http://YOUR_SERVER:1818` and add your folders.

### From source

Requires Node.js 20 or later, pnpm, and FFmpeg.

```bash
git clone https://github.com/gabenunez/MEDIA.git
cd MEDIA
pnpm install
pnpm build
pnpm start
```

### Updates

- **Docker:** `docker compose pull && docker compose up -d`
- **Linux or source:** as the server Owner, use **Settings → System → Updates** or run `./update.sh`.
- **Rollback:** `pnpm rollback` restores the previous staged release.
- **Betas:** enable **Beta releases** in **Settings → System → Updates**. For Docker, set the image tag to a beta tag from [GitHub Releases](https://github.com/gabenunez/MEDIA/releases).

Update notifications and in-app upgrade controls are available only to the Owner profile. Other profiles receive no update notifications, and the server rejects update requests from them.

Updates stage a new release beside the running server, check health before switching traffic, drain active streams, and keep the previous release for rollback. See [docs/upgrades.md](docs/upgrades.md).

## Setup

1. Open MEDIA! and press **Continue**.
2. Create an owner profile or skip it for now.
3. Add one or more folders, choosing Movies or TV Shows and a library name for each.
4. Scan the library. Enter optional API keys if you want metadata, subtitle search, or theme music, or skip the step.
5. Press **Go to your library**.

Playback works without API keys. A TMDB key adds posters, descriptions, genres, ratings, and backdrops. Use release or premiere years in file and folder names when titles collide, such as `Little Women (1994).mkv` and `Little Women (2019).mkv`.

## Switching from Plex

1. Stop Plex and locate `com.plexapp.plugins.library.db`, or mount Plex's configuration folder read-only for Docker.
2. In MEDIA!, open **Settings → Connections → Import from Plex**.
3. Review the matches and select **Import watch history**.

MEDIA! imports watched status and resume points for matched titles. Plex accounts, ratings, collections, playlists, and custom artwork stay in Plex.

## Integrations

API keys are optional for playback.

| Integration | Adds | Setup |
| --- | --- | --- |
| **[TMDB](https://www.themoviedb.org/)** | Posters, descriptions, cast, ratings, backdrops, and IMDb IDs | [API key](https://www.themoviedb.org/settings/api) in **Settings → Connections → API keys** |
| **[fanart.tv](https://fanart.tv/)** | Logos, backgrounds, and TV theme music | [API key](https://fanart.tv/get-an-api-key/) in **Settings → Connections → API keys** |
| **[ThemerrDB](https://themerr.lizardbyte.dev/ThemerrDB)** | Movie themes and TV theme fallback | Automatic through `yt-dlp` |
| **[IntroDB](https://introdb.app/)** | Intro, recap, outro, and post-credits timestamps | Automatic |
| **[OpenSubtitles](https://www.opensubtitles.com/)** and **[Wyzie](https://docs.wyzie.io/)** | Online subtitle search and downloads | Optional keys in **Settings → Connections → API keys** |
| **Plex** | Watched status and resume-point migration | **Settings → Connections → Import from Plex** |

## Android TV app

The Android TV client is a native shell for the MEDIA! interface. ExoPlayer handles Direct Play, HLS, audio switching, subtitles, profiles, and playback progress with D-pad navigation. The current app is **1.5.69**.

Sideload and debug builds appear as **MEDIA! (sideloaded)** so they are easy to distinguish from the Google Play build.

Requirements: JDK 17+, Android SDK Platform 35, and ADB.

Build and install the sideload APK:

```bash
pnpm android:build:release
adb connect TV_IP
adb install packages/android-tv/app/build/outputs/apk/sideload/app-sideload.apk
```

Then open **MEDIA!** on the TV and scan the QR code, enter the four-character code at projectmedia.app/link, or enter the server address directly. Sideload builds pair over LAN HTTP. Play builds use encrypted pairing through projectmedia.app and require an HTTPS server address.

Debug APK: `pnpm android:build`. Play bundle: `pnpm android:bundle`. Configure `MEDIA_UPLOAD_STORE_FILE`, `MEDIA_UPLOAD_STORE_PASSWORD`, `MEDIA_UPLOAD_KEY_ALIAS`, and `MEDIA_UPLOAD_KEY_PASSWORD` to sign the bundle. See the [Android TV quality checklist](docs/android-tv-quality.md) for release checks.

## Development

| Package | Purpose |
| --- | --- |
| `packages/server` | Fastify API, SQLite catalog, scanner, metadata, subtitles, streaming, and FFmpeg jobs |
| `packages/web` | Next.js web app and TV interface |
| `packages/android-tv` | Android TV shell and native ExoPlayer integration |
| `packages/shared` | Shared types and playback utilities |
| `packages/site` | Promotional site, docs, screenshots, and changelog |

```bash
pnpm install
pnpm dev          # app at http://localhost:3000
pnpm build
pnpm test
pnpm typecheck
pnpm site:dev     # site at http://localhost:3001
```

## Contributing

Issues and focused pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md), follow the [Code of Conduct](CODE_OF_CONDUCT.md), and report vulnerabilities privately through [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © Gabe Nunez
