<h1 align="center">
  <img src="docs/brand/media-logo.svg" alt="MEDIA!" width="560">
</h1>

<p align="center"><strong>Your movies and TV. Your server. Your rules.</strong></p>

<p align="center">
  <a href="https://github.com/gabenunez/MEDIA/releases"><img src="https://img.shields.io/github/v/release/gabenunez/MEDIA?style=flat-square&color=22d3c5" alt="Latest release"></a>
  <a href="https://github.com/gabenunez/MEDIA/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/gabenunez/MEDIA/ci.yml?branch=main&style=flat-square&label=CI" alt="CI"></a>
</p>

> **MEDIA! 1.1.2 is here.** Install the latest stable release with Docker, on Linux, or from source.

MEDIA! is a self-hosted media server for the movies, shows, and downloads you already own. Keep your files where they are, stream from a browser or Android TV, and pick up on any screen.

[Website](https://www.projectmedia.app) · [Install](#install) · [Docs & FAQ](https://www.projectmedia.app/docs/) · [Features](#features) · [Plex migration](#switching-from-plex) · [Android TV](#android-tv-app) · [Development](#development) · [Privacy](https://www.projectmedia.app/privacy/) · [Changelog](CHANGELOG.md)

## Screenshots

| Web app | Android TV |
| --- | --- |
| ![MEDIA! web Home with a featured series, Continue Watching, and Fresh from your library](packages/site/public/screenshots/web-home.png) | ![MEDIA! Android TV Home with D-pad focus, resume action, and download status](packages/site/public/screenshots/tv-home.png) |

| Web series page | Android TV series page |
| --- | --- |
| ![MEDIA! web series page with synopsis, season picker, and episode list](packages/site/public/screenshots/web-series.png) | ![MEDIA! Android TV series page with selected episode and resume progress](packages/site/public/screenshots/tv-series.png) |

| Studio library settings | Android TV library settings |
| --- | --- |
| ![MEDIA! web Studio settings with tabbed navigation, Media Libraries, and Library Decks](packages/site/public/screenshots/web-settings.png) | ![MEDIA! Android TV settings showing the scan dashboard and live download status](packages/site/public/screenshots/tv-settings.png) |

## Features

| Capability | What it does |
| --- | --- |
| **A living-room Home** | Opens on a featured title with Continue Watching and Fresh from your library ready nearby. The TV sidebar stays hidden until you press Left. |
| **Remote-first Android TV** | D-pad navigation moves one predictable step at a time, keeps whole rows and controls visible, traps focus inside open pickers and PIN prompts, and remembers the current season or setting separately from focus. |
| **A web app that feels the same** | The browser uses the same borderless visual system, full-artwork Home shelves with uncropped posters in borderless rounded frames, whole-card carousel paging, Continue Watching cards filled edge to edge with their stills, and arrow controls, media pages with a cyan selected-season pill, lime checks reserved for fully watched seasons, whole-pill season paging, season arrows outside the full-width selector strip, keyboard navigation, and a guttered visible themed scrollbar for overflowing episode lists, search, tabbed Studio settings with per-tab URLs, a direct Profiles link, and jump navigation, skeletons, and live activity notices as TV. |
| **Finished artwork everywhere** | Missing or failed posters, backdrops, and episode stills fall back to generated artwork that matches the app's dark visual style. Timeline-sprite episode stills load their selected frame immediately, and placeholders appear only when artwork is unavailable. 4K and high-density displays request larger cached posters and original hero art. |
| **Up next notifications** | A compact dot-and-count signal appears in the header only when setup or update tasks need action. It opens a card stack with persistent update alerts and dismissible setup tasks. |
| **Guided first run** | A full-screen welcome transition leads into centered, reversible owner and library setup. Add one or more folders, name each anything, keep drafts across Back, scan Docker shared folders automatically, finish with an optional tested API keys step, and a full-width ready celebration that fades into your library. |
| **Playback built for real libraries** | FFmpeg handles HLS remuxing and CPU or hardware-accelerated transcoding, with direct play, quality selection, multiple audio tracks, embedded subtitles, online subtitle search, chapters, timeline previews, IntroDB timestamps checked first for intros, recaps, outros, and post-credits, local adaptive intro and recap detection as fallback, movie credits detection, embedded episode credits, marked skip regions, themed bottom-right skip controls, a Skip intro prompt that fades after 25% of a title has played, next episode prompts when credits begin, and web theme music with per-device enable and default volume controls under **Settings → Playback → Theme music**. |
| **Libraries and custom Decks** | Scan existing movie and TV folders, combine selected libraries into custom Decks, mark favorites, and move between titles without reorganizing your files. |
| **Watch parties (web beta)** | Share an invite for one movie or episode and see how many guests are connected. Guests with access to the same MEDIA! server follow the host’s play, pause, and seek controls. See the [watch party guide](docs/playback.md#watch-parties-web-beta). |
| **Household profiles** | Owner, Adult, and Kids profiles keep watch history, favorites, and resume points separate. Kids can filter by movie and TV ratings, hide unrated titles, and exclude individual titles. Profiles support optional PINs, custom cropped pictures stored with your data across restarts and updates, and owner-controlled adult permissions. |
| **Useful live activity** | Downloads show Downloading, Unpacking, and Finishing while files remain out of your library. Library scans show their current phase, message, and percentage, and completed scan results stay available in Settings. **Settings → Playback → Playback sessions** shows playback open across profiles, including devices that are currently paused, with Playing and Paused labels, live encoder activity, and clear Transcoding, Remuxing · not transcoding, and Not transcoding states; only Owner and Adult profiles can open it. **Settings → Playback → Background jobs** shows live progress for the IntroDB lookup pass with up to five parallel requests, queued movie credits, episode credits, season intros, and timeline preview sprites, including the current title and stage. Completed marker work is stored in the catalog database, so restarts and upgrades resume only unfinished or changed files. |
| **Casting and downloads** | Cast from the web player to Chromecast from a Cast-capable Chrome browser on desktop or Android over HTTPS, use AirPlay from supported Safari/WebKit devices, send playback from a phone or browser to the Android TV app, download original videos directly to your phone or computer. |
| **Built for switching from Plex** | Reuse your existing folders and import watched status and resume points from a Plex database. |

## Install

### Docker Compose (recommended)

```yaml
# docker-compose.yml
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

Replace `/path/to/movies` and `/path/to/tv` with your own folders. Remove a mount if you only have movies or TV, then run:

```bash
docker compose up -d
```

Open `http://localhost:1818` and add your media folders. When MEDIA! detects Docker, onboarding, Browse, and **Settings → Libraries → Media Libraries** list folders already shared under `/media` so you can add one or more as libraries; the app also shows the exact volume and `docker compose up -d --force-recreate` steps needed to share another drive. **Settings → System → Updates** keeps the Docker pull/recreate command visible for container installs. For proxy setup and more examples, see [docs/docker.md](docs/docker.md).

### Linux VPS without Docker

```bash
curl -fsSL https://raw.githubusercontent.com/gabenunez/MEDIA/main/install.sh | bash
```

When the installer finishes, open `http://YOUR_SERVER:1818` and add your media folders.

### From source

Requirements: Node.js 20 or later, pnpm, and FFmpeg.

```bash
git clone https://github.com/gabenunez/MEDIA.git
cd MEDIA
pnpm install
pnpm build
pnpm start
```

For development with hot reload, run `./scripts/dev.sh`.

### Update

- **Docker:** `docker compose pull && docker compose up -d`
- **Linux/source installs:** open **Settings → System → Updates**, or run `./update.sh`. Updates build in an isolated release directory, start beside the running server, switch traffic only after release-level health checks pass, drain active streams, and keep the previous release for rollback and automatic failover. If promotion fails, the current version stays online and the update dialog shows the captured error reason with a Copy error button.
- **Rollback:** `pnpm rollback` promotes the previously active staged release.
- **Beta releases:** stable releases are used by default. Enable **Beta releases** in **Settings → System → Updates** to include prerelease builds. Update checks use the cached release feed on projectmedia.app, which refreshes from GitHub every five minutes. For Docker, replace `latest` with a prerelease tag from [GitHub Releases](https://github.com/gabenunez/MEDIA/releases) before pulling and recreating the container.

See [docs/upgrades.md](docs/upgrades.md) for the staged release, health check, drain, backup, and rollback flow.

## Setup

1. Open MEDIA! and press **Continue** on the welcome screen.
2. Create the owner profile or skip it for now. You can add Adult and Kids profiles later with PINs, rating limits, hidden titles, and custom cropped pictures.
3. Add one or more libraries for your movies or TV shows. Choose each folder, whether to scan it as Movies or TV Shows, and any library name you like. On Docker installs, onboarding lets you select one or more shared folders under `/media`, `/mnt`, and custom mounts, with on-screen steps when another host drive must be added.
4. Scan the libraries. Before the first title screen, MEDIA! offers an optional API keys step for posters, online subtitles, and TV theme music. Entered keys are tested with each provider before saving, and you can skip the step.
5. Press **Go to your library** on the ready screen to fade into your library. You can change API keys later under **Settings → Connections → API keys**.
6. Use **Settings → Libraries → Media Libraries** to rescan, review the latest result, or create custom Decks.

Playback works without any API keys. Adding a valid TMDB key searches for matching titles and fills in posters, overviews, genres, ratings, and backdrops while keeping existing files and watch progress. When artwork is unavailable or fails to load, generated placeholders fill posters, backdrops, and episode stills. The TMDB key setup task can be dismissed from the notification menu. To separate same-name titles, include the release or premiere year in folder or file names, such as `Little Women (1994).mkv`, `Little Women (2019).mkv`, and `Little Women (2017)/Season 01/`.

## Switching from Plex

Keep your existing movie and TV folders and add them to MEDIA!. To bring over your place in each title:

1. Stop Plex and locate `com.plexapp.plugins.library.db` on the host, or mount Plex's configuration folder read-only for Docker.
2. In MEDIA!, open **Settings → Connections → Import from Plex**.
3. Review the matches and select **Import watch history**.

MEDIA! imports watched status and resume points for matched titles. Plex accounts, ratings, collections, playlists, and custom artwork stay in Plex.

## Integrations

All API keys are optional for playback.

| Integration | What it adds | Setup |
| --- | --- | --- |
| **[TMDB](https://www.themoviedb.org/)** | Posters, descriptions, cast, and metadata matching | [Free API key](https://www.themoviedb.org/settings/api) in **Settings → Connections → API keys** |
| **[fanart.tv](https://fanart.tv/)** | Clear title logos, player backgrounds, and TV theme music | [Free API key](https://fanart.tv/get-an-api-key/) in **Settings → Connections → API keys** |
| **[ThemerrDB](https://app.lizardbyte.dev/ThemerrDB)** | Movie theme music and a TV fallback when fanart.tv has none | Automatic through `yt-dlp` |
| **[IntroDB](https://introdb.app/)** | Community intro, recap, outro, and post-credits timestamps checked before local playback-marker analysis | Automatic anonymous reads from `api.introdb.app`. TMDB-supplied IMDb IDs are stored and missing IDs are backfilled during scans. |
| **[OpenSubtitles](https://www.opensubtitles.com/)** | Subtitle search and downloads during playback | [Consumer API key](https://www.opensubtitles.com/en/consumers) in **Settings → Connections → API keys** |
| **[Wyzie](https://docs.wyzie.io/)** | Additional subtitle sources including SubDL and Podnapisi | [Wyzie key](https://store.wyzie.io/redeem) in **Settings → Connections → API keys** |
| **Plex** | Watched status and resume-point migration | **Settings → Connections → Import from Plex** |
| **Google Chromecast** | Cast from the web player to a Chromecast device | Built in for Cast-capable Chrome browsers on desktop or Android on the same network as the TV. Public casting requires a trusted HTTPS address; FFmpeg handles formats Chromecast cannot play directly. |
| **Apple AirPlay** | Send the current video to AirPlay devices | Built in when the active browser video exposes Safari/WebKit's native AirPlay route picker. |
| **MEDIA! on Android TV** | Send playback from a phone or browser to a TV on the same network | Use the cast button on the watch page while the TV app is open |

Also built in: FFmpeg HLS remuxing and CPU or hardware-accelerated transcoding (VideoToolbox, VAAPI, Quick Sync, NVENC, and AMF when available), runtime client capability detection, selectable audio tracks on web and TV, styled ASS/SSA/SRT subtitles, bitmap PGS/DVD/VobSub burn-in, a one-column **Settings → Playback → Playback sessions** dashboard combining open playing and paused devices with profile details and explicit encoding status, a **Settings → Playback → Background jobs** progress view, local `theme.mp3` support, PWA installation, direct downloads on phones and desktop, and optional timeline preview generation. The server prepares compact preview sprites in the background, one file at a time, so a newly added title may not have previews on its first play. Videos can be downloaded directly from the web player to phones and desktop.

See the [playback guide](docs/playback.md) for codec detection, audio switching, styled and bitmap subtitle behavior, and session telemetry.

## Android TV app

The Android TV client is a lightweight native shell that connects to your MEDIA! server and renders the app in a couch-first TV mode. Native ExoPlayer handles playback behind the interface, including HLS, direct play, audio-track switching, subtitles, and playback progress. If MEDIA! is restarting or unreachable, the TV keeps a focused reconnect state instead of exposing a broken page: the native shell intercepts main-frame 404/5xx responses, and the web TV shell detects failed API requests, retries automatically, and reloads catalog or settings pages once the server returns.

![MEDIA! Android TV quick setup with phone pairing and manual server connection](packages/site/public/screenshots/tv-setup.png)

**Requirements:** JDK 17+, Android SDK, ADB, and a TV on the same network as your server.

Build the sideload APK:

```bash
pnpm android:build:release
```

The APK is written to `packages/android-tv/app/build/outputs/apk/sideload/app-sideload.apk`. To build and install it on a connected TV automatically, run `pnpm tv-deploy:release`.

Manual install:

```bash
adb connect TV_IP
adb install packages/android-tv/app/build/outputs/apk/sideload/app-sideload.apk
```

Open **MEDIA!** from the Android TV launcher, then scan the QR code with your phone or enter the server address and port with the remote. Sideload builds support LAN connections over HTTP. To change servers later, open the left navigation rail and choose **Server settings → Change server**.

For a debug build, use `pnpm android:build`; the output is `packages/android-tv/app/build/outputs/apk/debug/app-debug.apk`. Use `pnpm android:bundle` to create the Play bundle at `packages/android-tv/app/build/outputs/bundle/release/app-release.aab`. Set `MEDIA_UPLOAD_STORE_FILE`, `MEDIA_UPLOAD_STORE_PASSWORD`, `MEDIA_UPLOAD_KEY_ALIAS`, and `MEDIA_UPLOAD_KEY_PASSWORD` to sign it with the Play upload key; without them the bundle is unsigned. Play builds enforce HTTPS, omit sideload-only HTTP and Watch Next support, and include the privacy notice.

The [Android TV quality checklist](docs/android-tv-quality.md) records the current Tier 3 audit, lint and bundle verification, Play Console submission steps, and remaining device-lab checks.

## Development

MEDIA! is a pnpm and Turborepo monorepo:

| Package | Purpose |
| --- | --- |
| `packages/server` | Fastify API, SQLite catalog, scanner, metadata, artwork, subtitles, streaming, and FFmpeg jobs |
| `packages/web` | Next.js app for web and the TV-mode experience embedded by Android TV |
| `packages/android-tv` | Android TV shell, pairing, native ExoPlayer integration, and TV launcher integration |
| `packages/shared` | Shared types, constants, and playback utilities |
| `packages/site` | Next.js promotional site with optimized screenshots, installation guides, Plex migration guide, and changelog |

```bash
pnpm install
pnpm dev          # run the app in development
pnpm build        # build every package
pnpm test         # run the workspace test suites
pnpm typecheck    # type-check every package
```

The promotional site uses the latest screenshots from `packages/site/public/screenshots`:

```bash
pnpm site:dev     # development server at http://localhost:3001
pnpm site:build   # production build with Next.js image optimization
pnpm site:start   # serve the production build at http://localhost:3001
```

## Contributing

Bug reports, design feedback, documentation fixes, and focused pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md), follow the [Code of Conduct](CODE_OF_CONDUCT.md), and report vulnerabilities privately through [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © Gabe Nunez
