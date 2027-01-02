export interface FaqItem {
  id: string;
  question: string;
  answer: string;
  category: "Access" | "Playback" | "Libraries" | "Maintenance" | "Privacy";
}

export const FAQ_ITEMS: FaqItem[] = [
  {
    id: "remote-access",
    category: "Access",
    question: "Can I watch MEDIA! outside my home network?",
    answer:
      "MEDIA! runs on the server you control and does not provide a cloud relay. At home, open the server address on port 1818. For access away from home, connect through a VPN or publish the server through an HTTPS reverse proxy and enable the server password in Settings first.",
  },
  {
    id: "https",
    category: "Access",
    question: "How do I enable HTTPS?",
    answer:
      "MEDIA! listens over HTTP on port 1818. Terminate TLS at Apache, nginx, or another reverse proxy and forward every path under the chosen hostname or subpath. Forward X-Forwarded-Proto so Chromecast and other clients receive HTTPS stream URLs. Chromecast playback requires a Cast-capable Chrome browser on desktop or Android on the same network as the TV and a publicly trusted certificate when casting through a public hostname. AirPlay uses Safari/WebKit’s native route picker when the browser supports it.",
  },
  {
    id: "android-tv-pairing",
    category: "Access",
    question: "How do I connect an Android TV?",
    answer:
      "Open MEDIA! on the TV and scan the QR code, or open projectmedia.app/link and enter the four-character code shown on the TV. Compare the code, then enter your MEDIA! server address and optional password. Your phone encrypts those details for that TV, and projectmedia.app relays only ciphertext before deleting it after delivery. Play builds require an HTTPS server address. Sideload builds can also enter a LAN address and pair over HTTP.",
  },
  {
    id: "accounts",
    category: "Access",
    question: "Does MEDIA! support separate user accounts?",
    answer:
      "MEDIA! supports household profiles rather than separate sign-in accounts. Each profile keeps its own watch progress, favorites, watched history, hidden titles, and default language. The default language preselects matching audio when available and supplies the initial language for subtitle search. The Owner controls adult permissions, adults can update their own name, picture, and default language and manage Kids profiles, and Kids profiles can filter by movie and TV ratings or hide unrated titles. Profiles can use optional PINs and custom cropped pictures, which are stored in your data directory and survive restarts and updates. The profile chooser stays focused on profile cards, keeps every profile reachable on Android TV, and PIN prompts keep keyboard and remote navigation inside the dialog. Android TV can create the first Owner profile and add profiles directly from the Profiles page, with role limits enforced, and successful PIN unlocks open Home. Switching profiles clears the previous account's cached catalog and playback state immediately, and Android TV app 1.5.69 preserves the signed active profile cookie on native playback, subtitle, and progress requests. Owners and adults can open Profiles from the Settings header or the profile menu. Server access still uses one optional shared password, and per-person libraries are not supported. Profile selection is signed so editing a browser cookie cannot enter a PIN-protected profile, and an unselected client uses the most restrictive configured profile.",
  },
  {
    id: "transcoding",
    category: "Playback",
    question: "What happens when a file cannot direct play?",
    answer:
      "Browsers and Android TV direct-play compatible files. When a format, codec, quality level, or cast target is incompatible, FFmpeg can remux or transcode the media to HLS so playback can continue. The Docker image bundles FFmpeg.",
  },
  {
    id: "watch-parties",
    category: "Playback",
    question: "How do I start a watch party?",
    answer:
      "In the web player, open a movie or episode and select Watch party → Start watch party. Share the invite and check the live guest count before you press Play. Guests follow the host’s play, pause, and seek controls. They need to reach and sign in to the same MEDIA! server if it requires a password, and profile restrictions still apply. The party lasts for one movie or episode and ends when the host ends it or closes the tab.",
  },
  {
    id: "hardware",
    category: "Playback",
    question: "Does MEDIA! support hardware-accelerated transcoding?",
    answer:
      "Yes. MEDIA! detects VideoToolbox on macOS and compatible VAAPI, Intel Quick Sync, NVIDIA NVENC, or AMD AMF encoders on supported hosts, runs a startup encode before enabling one, and automatically falls back to CPU encoding for ordinary transcodes if hardware initialization or an encode fails. The active hardware encoder must also pass a real 4K encode probe before 4K transcoding is offered. 4K hardware failures stop instead of falling back to CPU encoding. Hardware devices must be passed into Docker containers; compatible files still direct-play or remux without re-encoding.",
  },
  {
    id: "tracks-subtitles",
    category: "Playback",
    question: "Can I switch audio tracks and use styled or bitmap subtitles?",
    answer:
      "Yes. The web player probes the current browser for supported codecs and containers, then direct-plays when possible or remuxes/transcodes only what is needed. Files with multiple audio mixes show an audio selector on desktop web and TV. Before original playback starts on Android TV, MEDIA! chooses a compatible embedded track when the primary mix needs a hardware decoder the TV may not provide, such as AC3 5.1 alongside a TrueHD primary track. Direct Play audio menus hide unsupported switches, and the native player rejects an unsafe override while keeping the current audio and original video running. SRT and ASS/SSA dialogue keep supported emphasis, colors, fonts, and placement. Subtitles default to Small with white text and an outline, with size, font, color, opacity, background, and edge style adjustable while watching. Android TV app 1.5.69 selects Media3's cue-wrapped PGS, VobSub, and DVB bitmap tracks by their original codec, keeps them visible after playback becomes ready, and allows native bitmap selection without a transcode when the TV supports it; external bitmap files such as SUP and DVD/DVB pairs are burned into HLS video when transcoding is enabled. Profiles can choose a default language, which MEDIA! uses to preselect matching audio tracks when available. Subtitle search starts with that language and uses readable language names in a D-pad friendly TV picker or a web dropdown. Both the server and client restrict returned results to the selected language. Search recommends results using file hashes, release names, technical tags, and frame rate, always renders every returned option in one ranked list even when no result is a strong match, retries a temporary provider failure, and still shows results from the other provider. It never serves cached search or track-list responses, and it warns when a downloaded subtitle's runtime is far shorter or longer than the video.",
  },
  {
    id: "theme-music",
    category: "Playback",
    question: "Can I disable theme music or change its default volume?",
    answer:
      "Yes. Open Settings → Playback → Theme music to enable or disable web theme music and choose a default volume. These preferences are stored on that browser or device. When enabled, a title with theme music fades in at the chosen volume on its web media page and fades out automatically.",
  },
  {
    id: "server-restarting",
    category: "Playback",
    question: "What does the TV app do if MEDIA! is restarting or unreachable?",
    answer:
      "It keeps a focused reconnect screen instead of exposing a broken 404 or gateway page. The native Android TV shell intercepts main-frame 404 and 5xx responses and offers Try again or Change server. During playback, the TV stays on the video and uses its remaining buffer before showing the reconnect screen. If the server returns before the buffer drains, playback continues without an interruption. The in-app TV shell also detects failed API requests and gateway outages during navigation, retries automatically, reloads catalog and settings pages after recovery, and recovers watch pages in place so playback progress is not lost.",
  },
  {
    id: "android-tv-buffering",
    category: "Playback",
    question: "How does MEDIA! buffer original 4K on Android TV?",
    answer:
      "Android TV app 1.5.69 keeps up to three adjacent ranges of an original 4K stream in flight, so high-bitrate movies continue filling the buffer while earlier cached bytes drain. Cropped and scope 4K sources with a long side of at least 3800 pixels use the same UHD buffer path. It measures available memory when playback starts, reserves memory for cached and in-flight ranges, and builds a larger buffer during playback when there is room. Devices under memory pressure keep their existing limits. Original playback stays direct after a decoder or buffer error instead of switching to HLS mid-playback.",
  },
  {
    id: "intro-credits",
    category: "Playback",
    question: "Can MEDIA! skip intros and detect credits?",
    answer:
      "Yes. When an IMDb ID is available, MEDIA! checks IntroDB first for intro, recap, outro, and post-credits timestamps. TMDB supplies those IMDb IDs, and library scans backfill missing IDs from previously matched movies and shows. A submitted intro or recap becomes Skip intro, an outro becomes Skip credits, and movie credits stop at a submitted post-credits scene. Missing submissions fall back to embedded chapters and local detection. Locally, MEDIA! learns intros per TV season, compares representative episodes with quarter-second audio alignment, widens the opening scan when cold opens run long, reads on-screen Previously on and Coming up lower-thirds for recap-style shows, and detects sustained credits transitions near the end of movies. Manual overrides stay highest priority, and both regions are highlighted on the seek bar. The intro prompt fades after 25% of a title has played. In the web player, Skip intro uses a filled accent action that shows the destination time. On Android TV, Skip theme appears on its own as a high-contrast focused button that shows the destination time, and skipping does not open hidden controls. Episode credits immediately open the animated next-episode card when there is another episode to watch. You can play it now, cancel, or press Back. If another scene follows the credits, the card does not auto-advance. The preview and playback share the same ordered episode list and release-aligned title, so an inserted special cannot make them point at different episodes. Analysis runs in the background only while the server is idle.",
  },
  {
    id: "background-jobs",
    category: "Playback",
    question: "Can I see the progress of background analysis?",
    answer:
      "Yes. Open Settings → Playback → Background jobs to see live progress for IntroDB lookups, queued movie credits, episode credits, season intros, and timeline preview sprites. IntroDB runs as the first pass across the library with up to five lookups in parallel, then unresolved titles move into sequential local analysis. Each job shows completed and total counts, the title currently being processed and its stage, and whether work is waiting for playback to finish. Completed work is stored in the catalog database, so regular installs and Docker volumes resume only unfinished or changed files after a restart or upgrade. Background analysis resumes automatically once streaming stops. The progress dashboard refreshes only while visible and backs off when jobs are idle.",
  },
  {
    id: "playback-sessions",
    category: "Playback",
    question: "Can I see what is currently being watched or transcoding?",
    answer:
      "Open Settings → Playback → Playback sessions to see playback open across profiles together with live HLS encoding. Browser and Android TV watch pages report whether they are Playing or Paused while open, so a paused title stays visible on its device. Each row shows its profile when profiles are configured, watch percentage, time left, last heartbeat, and whether it is Transcoding, Remuxing · not transcoding, or Not transcoding. Active encodes also show quality, audio selection, burned subtitles, CPU or hardware encoder, progress, elapsed time, and fallback details, with Stop controls for one session or all active sessions. Only Owner and Adult profiles can open this view. The dashboard refreshes faster while playback or encoding is active and pauses while the browser is hidden.",
  },
  {
    id: "naming",
    category: "Libraries",
    question: "How should I name movies and TV folders?",
    answer:
      "Keep movies as files or folders and include the release year when titles could be ambiguous, such as Little Women (1994).mkv and Little Women (2019). Organize TV shows under a show folder and season folders such as Season 01. A TMDB key improves matching, and Fix match in the app handles exceptions. If you skip TMDB, the setup task can be dismissed from the notification menu.",
  },
  {
    id: "scanning",
    category: "Libraries",
    question: "Why has a new file not appeared in my library yet?",
    answer:
      "Open Settings → Libraries → Media Libraries and check the latest scan result. Files may still be downloading, the configured path may not match the folder inside Docker, or the scanner may still be fetching metadata or artwork. The activity banner names each phase, so metadata and artwork work are not reported as a library scan. Inside Docker, onboarding, Browse, and Settings → Libraries → Media Libraries list folders already shared under /media and /mnt, and show the volume plus docker compose up -d --force-recreate steps needed to add a host drive. Downloads in your configured folder appear immediately on Home, Recently Added, and their matching library as non-playable cards while in progress. Multiple pending episodes from the same TV series share one series card with the combined episode count. When TMDB is configured, those cards use matched poster and backdrop artwork; otherwise they keep generated artwork. Finished downloads are linked automatically and imported in bounded batches so large season packs do not interrupt the server. Unchanged files are skipped on later scans. Settings → Playback → Missing download aliases can retry or link files manually. If a title has no poster, backdrop, or episode still, or an image fails to load, MEDIA! fills the space with generated artwork so cards remain readable.",
  },
  {
    id: "backups",
    category: "Maintenance",
    question: "What should I back up?",
    answer:
      "Back up both your config directory, which contains config.yaml, and your data directory, which contains the catalog database, watch progress, uploaded profile pictures, authentication and profile-selection secrets, artwork cache, and other generated state. Your media files remain in your own folders and are mounted read-only in the Docker example.",
  },
  {
    id: "updates",
    category: "Maintenance",
    question: "How do updates work?",
    answer:
      "Docker installs update with docker compose pull followed by docker compose up -d, which briefly replaces the container. Source and Linux installations upgrade from Settings → System → Updates or ./update.sh: MEDIA! builds an isolated release, preflights database migrations, starts the candidate beside the live server, switches traffic after release-level health checks pass, drains active streams, and keeps the previous release for rollback and automatic failover if a release later becomes unhealthy. Update notifications and in-app upgrade controls are visible only to the Owner profile, and the server rejects update requests from other profiles. The in-app updater is disabled inside containers; the Owner profile can view the Docker pull and recreate command in Settings → System → Updates. In-app installs always fetch the exact release tag selected in the dialog, even when the running slot was launched from an older pinned ref. The Owner can enable Beta releases in Settings → System → Updates to include prerelease builds. Update checks use the cached release feed on projectmedia.app, which reads public releases from GitHub every five minutes. Releases and an Atom feed are also published on GitHub. If a candidate fails to build or pass health checks, the current release stays online, the failure remains visible in the update dialog and Settings, and the captured reason can be copied for troubleshooting.",
  },
  {
    id: "release-status",
    category: "Maintenance",
    question: "Is MEDIA! stable?",
    answer:
      "Yes. Stable releases are the default. Opt in to new betas under Settings → System → Updates. The release cards and changelog show the latest stable and beta versions. Back up your config and data before upgrading.",
  },
  {
    id: "plex",
    category: "Maintenance",
    question: "What transfers from Plex?",
    answer:
      "MEDIA! imports watched state and resume points for titles that match the Plex library database. Plex accounts, ratings, collections, playlists, and custom artwork stay in Plex. You can review matches before importing.",
  },
  {
    id: "external-services",
    category: "Privacy",
    question: "Which external services can MEDIA! contact?",
    answer:
      "No cloud account is required, and your library database stays on your server. During playback-marker analysis, MEDIA! makes anonymous IntroDB lookups containing an IMDb ID and, for TV, a season and episode number. When you enable the related features, MEDIA! can contact TMDB for metadata and artwork, fanart.tv for artwork and themes, ThemerrDB and yt-dlp for theme music, OpenSubtitles or Wyzie for subtitle search, Chromecast services for casting, projectmedia.app for cached update checks and end-to-end encrypted Android TV setup, and GitHub when you follow project links. API keys remain in your local configuration. The web app only keeps public artwork in its service worker cache and leaves authenticated library, watch-progress, and profile responses on the network.",
  },
];

export const FAQ_BY_ID = Object.fromEntries(FAQ_ITEMS.map((item) => [item.id, item]));
