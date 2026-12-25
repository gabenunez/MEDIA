import type { HardwareAccelerationBackend } from "./hardware-acceleration.js";

export type LibraryType = "movies" | "tv";
export type MediaType = "movie" | "tv";
export type SubtitleSource = "external" | "embedded" | "opensubtitles" | "wyzie";

export function isOnlineSubtitleSource(
  source: string | null | undefined,
): source is "opensubtitles" | "wyzie" {
  return source === "opensubtitles" || source === "wyzie";
}

export type ScanJobStatus = "pending" | "running" | "completed" | "failed";
export type WatchItemType = "movie" | "episode";

export interface LibraryConfig {
  name: string;
  type: LibraryType;
  path: string;
}

export interface ServerConfig {
  port: number;
  host: string;
  /** Reverse-proxy public path prefix (e.g. /media-app). */
  public_prefix?: string;
}

export interface MetadataConfig {
  tmdb_api_key: string;
  language: string;
  fanart_api_key?: string;
}

export interface TranscodingConfig {
  enabled: boolean;
  hls_segment_duration: number;
  cache_dir: string;
  hardware_acceleration?: HardwareAccelerationBackend;
  hardware_device?: string;
}

export interface AuthConfig {
  password_hash?: string;
}

export interface UpdatesConfig {
  include_beta?: boolean;
}

export interface SubtitlesConfig {
  opensubtitles_api_key?: string;
  wyzie_api_key?: string;
}

export interface AppConfig {
  server: ServerConfig;
  libraries: LibraryConfig[];
  metadata: MetadataConfig;
  transcoding: TranscodingConfig;
  data_dir: string;
  /** Completed-torrent / download folder used to find missing library aliases. */
  downloads_dir?: string;
  auth?: AuthConfig;
  subtitles?: SubtitlesConfig;
  updates?: UpdatesConfig;
}

export interface ParsedMovie {
  title: string;
  year?: number;
  rawFilename: string;
}

export interface ParsedEpisode {
  showName: string;
  showYear?: number;
  season: number;
  episode: number;
  rawFilename: string;
  filePath: string;
}

export interface MediaItemSummary {
  id: number;
  title: string;
  type: MediaType;
  year?: number | null;
  posterPath?: string | null;
  backdropPath?: string | null;
  overview?: string | null;
}

export interface ContinueWatchingItem {
  id: number;
  itemType: WatchItemType;
  itemId: number;
  title: string;
  subtitle?: string;
  posterPath?: string | null;
  positionMs: number;
  durationMs?: number | null;
  percent: number;
}

export type ScanPhase = "discovery" | "import" | "reconcile" | "metadata" | "fanart" | "catalog";

export interface ActiveLibraryScan {
  libraryId: number;
  libraryName: string;
  progress: number;
  status: ScanJobStatus;
  phase?: ScanPhase;
  message?: string;
  detail?: string;
}

export interface LibraryScanResult {
  status: "completed" | "failed";
  message: string | null;
  completedAt: string | null;
}

export type PendingDownloadState = "downloading" | "unpacking" | "finishing";

/** A file in the configured download folder that is not ready to enter a library yet. */
export interface PendingDownload {
  id: string;
  kind: "movie" | "episode";
  title: string;
  year?: number;
  season?: number;
  episode?: number;
  /** First matching movie or TV library that will receive the finished file. */
  libraryId?: number | null;
  fileName: string;
  size: number;
  state: PendingDownloadState;
  lastActivityAt: string;
}

export interface ServerStatus {
  ffmpegAvailable: boolean;
  tmdbConfigured: boolean;
  libraries: Array<{
    id: number;
    name: string;
    type: LibraryType;
    itemCount: number;
    lastScannedAt?: string | null;
  }>;
  activeScan?: ActiveLibraryScan | null;
  activeScans?: ActiveLibraryScan[];
  pendingDownloads?: PendingDownload[];
}


export type BackgroundJobStatus = "running" | "waiting" | "paused" | "complete" | "empty";

export type BackgroundJobWaitReason = "playback" | "other-job";

export interface BackgroundJobActivity {
  label: string;
  stage?: string | null;
}

export interface BackgroundJobCount {
  completed: number;
  total: number;
}

export type PlaybackMarkerJobType =
  | "movie-introdb"
  | "episode-introdb"
  | "movie-credits"
  | "episode-credits"
  | "season-intros";

export interface PlaybackMarkersBackgroundProgress {
  status: BackgroundJobStatus;
  waitingFor?: BackgroundJobWaitReason | null;
  current: (BackgroundJobActivity & { job: PlaybackMarkerJobType }) | null;
  introDbLookups: BackgroundJobCount;
  movieCredits: BackgroundJobCount;
  episodeCredits: BackgroundJobCount;
  seasonIntros: BackgroundJobCount;
}

export interface TimelinePreviewsBackgroundProgress {
  status: BackgroundJobStatus;
  waitingFor?: BackgroundJobWaitReason | null;
  completed: number;
  total: number;
  current: (BackgroundJobActivity & {
    framesCompleted?: number;
    framesTotal?: number;
  }) | null;
}

export interface BackgroundJobsSnapshot {
  playbackMarkers: PlaybackMarkersBackgroundProgress;
  timelinePreviews: TimelinePreviewsBackgroundProgress;
}

/** An embedded chapter on the original media timeline. */
export interface MediaChapter {
  startMs: number;
  title: string;
}

/** A high-confidence region that can be skipped during playback. */
export type PlaybackMarkerKind = "intro" | "credits";

export interface PlaybackMarker {
  kind: PlaybackMarkerKind;
  /** Start of the suggested skip span on the original media timeline. */
  startMs: number;
  /** End of the highlighted span in the seek bar. */
  endMs: number;
  /** Target playhead position when the viewer chooses Skip. */
  skipToMs: number;
  /** Detection confidence from 0 to 1. */
  confidence: number;
  source: "chapters" | "hybrid" | "introdb" | "manual";
}

/** One selectable audio stream reported by ffprobe. */
export interface MediaAudioTrack {
  /** 0-based position among the file's audio streams. */
  index: number;
  /** Absolute container stream index used by ffmpeg's `-map 0:<index>`. */
  streamIndex: number;
  language?: string | null;
  title?: string | null;
  codec?: string | null;
  channels?: number | null;
  channelLayout?: string | null;
  isDefault?: boolean;
  isOriginal?: boolean;
}
