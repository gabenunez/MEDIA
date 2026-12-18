import fs from "node:fs";
import path from "node:path";

export const GITHUB_REPO = "https://github.com/gabenunez/MEDIA";
export const GITHUB_RELEASES = `${GITHUB_REPO}/releases`;
export const GITHUB_LATEST_RELEASE = `${GITHUB_REPO}/releases/latest`;
export const DOCKER_IMAGE = "ghcr.io/gabenunez/media-app:latest";

export const screenshots = {
  tvHome: {
    src: "/screenshots/tv-home.png",
    alt: "MEDIA! Android TV home screen with a featured series, continue watching shelf, and live download status",
  },
  tvSeries: {
    src: "/screenshots/tv-series.png",
    alt: "MEDIA! Android TV series page with episode list and remote-friendly controls",
  },
  tvSettings: {
    src: "/screenshots/tv-settings.png",
    alt: "MEDIA! Android TV settings with library scanning and download status",
  },
  tvSetup: {
    src: "/screenshots/tv-setup.png",
    alt: "MEDIA! Android TV first-run setup with phone pairing QR code and manual connection",
  },
  webHome: {
    src: "/screenshots/web-home.png",
    alt: "MEDIA! desktop web home screen featuring Severance and a continue watching shelf",
  },
  webSeries: {
    src: "/screenshots/web-series.png",
    alt: "MEDIA! desktop series page with episode browser and artwork",
  },
  webSettings: {
    src: "/screenshots/web-settings.png",
    alt: "MEDIA! desktop settings showing library management and integrations",
  },
} as const;

export function getProductVersion(): string {
  const file = path.resolve(process.cwd(), "../..", "package.json");
  const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as { version?: string };
  return parsed.version ?? "0.0.0";
}

export const featureHighlights = [
  {
    icon: "tv",
    eyebrow: "Android TV",
    title: "Made for the remote",
    body: "A full-screen leanback experience with predictable D-pad movement, hidden-by-default navigation, and playback controls that stay out of the way.",
  },
  {
    icon: "sparkles",
    eyebrow: "Player",
    title: "A player that keeps up",
    body: "Direct play when possible, FFmpeg when needed. Choose quality, audio tracks, subtitles, and appearance without losing your place.",
  },
  {
    icon: "server",
    eyebrow: "Self-hosted",
    title: "One compact server",
    body: "Node, SQLite, and FFmpeg. No external database, no account system, and no subscription sitting between you and your library.",
  },
  {
    icon: "refresh",
    eyebrow: "Library",
    title: "Scan from anywhere",
    body: "Browse collections, see active scans, and read live download status from the web or the TV—including what is still unpacking.",
  },
  {
    icon: "smartphone",
    eyebrow: "Offline",
    title: "Take it with you",
    body: "Save compressed copies to your phone or Home Screen app for flights, commutes, and unreliable hotel Wi-Fi.",
  },
  {
    icon: "layers",
    eyebrow: "Plex switch",
    title: "Bring your history",
    body: "Import watched state and resume points from a local Plex database, then keep your existing folders exactly where they are.",
  },
] as const;

export const plexSteps = [
  {
    number: "01",
    title: "Keep your media where it is",
    body: "Point MEDIA! at the same movie and TV folders Plex already uses. MEDIA! reads them in place, so there is no second copy to manage.",
  },
  {
    number: "02",
    title: "Scan a fresh library",
    body: "Add your Movies and TV folders in MEDIA!. The scanner picks up titles, episode structure, and optional artwork without linking a cloud account.",
  },
  {
    number: "03",
    title: "Import Plex watch state",
    body: "Open Settings → Import from Plex and select Plex’s library database. MEDIA! copies watched state and resume points for files it can match.",
  },
  {
    number: "04",
    title: "Keep watching",
    body: "Pick up where you left off on the web, phone, or Android TV. Your Plex server can stay running while you try the switch.",
  },
] as const;

export const plexComparison = [
  { label: "Runs on your own hardware", media: "Docker, Linux, or from source", plex: "Yes, self-hosted" },
  { label: "Modern web player", media: "Built in", plex: "Yes" },
  { label: "Dedicated Android TV app", media: "Included in this repo", plex: "Yes" },
  { label: "Offline phone downloads", media: "Compressed copies on device", plex: "Plex Pass required on many clients" },
  { label: "Import Plex watch state", media: "Watched + resume points", plex: "n/a" },
  { label: "Subscription required", media: "No", plex: "Optional" },
  { label: "Open source", media: "MIT", plex: "No" },
] as const;

export const installOptions = [
  {
    id: "docker",
    eyebrow: "Recommended",
    title: "Docker Compose",
    body: "One container runs the API, web app, and FFmpeg. Mount your media read-only and keep configuration in a local folder.",
  },
  {
    id: "linux",
    eyebrow: "Linux",
    title: "One-line installer",
    body: "Best for a VPS, home server, or mini PC that already has Node and FFmpeg.",
  },
  {
    id: "source",
    eyebrow: "Developers",
    title: "From source",
    body: "Clone the monorepo, install with pnpm, and run the full stack locally.",
  },
  {
    id: "tv",
    eyebrow: "Android TV",
    title: "Sideload the TV app",
    body: "Pair with your phone in seconds. The sideload build supports LAN HTTP and QR setup.",
  },
] as const;
