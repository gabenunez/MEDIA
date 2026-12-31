import { cachedFetch, invalidateApiCache } from "./api-cache";
import { HOME_CLIENT_CACHE_TTL_MS } from "./catalog-cache";
import {
  clearPendingHomeProgress,
  reconcileServerHomeProgress,
  recordOptimisticHomeProgress,
  settleHomeProgressSaves,
  trackHomeProgressSave,
  type HomeProgressContext,
} from "./home-progress";
import { withBasePath } from "./base-path";
import {
  isServerUnreachableError,
  isTemporaryUnavailableStatus,
  reportServerReachable,
  reportServerUnreachable,
  SERVER_UNREACHABLE_MESSAGE,
} from "./server-connection";
import { serializeClientCapabilities, type ClientCapabilities } from "@media-app/shared";
import type {
  BackgroundJobsSnapshot,
  HardwareAccelerationBackend,
  LibraryScanResult,
  MediaAudioTrack,
  MediaChapter,
  PendingDownload,
  PlaybackMarker,
  ResolvedHardwareAccelerationBackend,
  ServerStatus,
  TranscodeSessionReport,
} from "@media-app/shared";
export type { BackgroundJobsSnapshot, ServerStatus } from "@media-app/shared";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "";

export function apiUrl(path: string): string {
  if (API_BASE) return `${API_BASE}${path}`;
  return withBasePath(path);
}

async function fetchApi<T>(path: string, options?: RequestInit): Promise<T> {
  // Fastify 5 rejects Content-Type: application/json with an empty body
  // (FST_ERR_CTP_EMPTY_JSON_BODY). Only set it when we actually send JSON.
  const headers = new Headers(options?.headers);
  if (options?.body != null && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let res: Response;
  try {
    res = await fetch(apiUrl(path), {
      ...options,
      credentials: "include",
      headers,
    });
  } catch (err) {
    if (
      isServerUnreachableError(err, {
        aborted: Boolean(options?.signal?.aborted),
      })
    ) {
      reportServerUnreachable("api");
      throw new Error(SERVER_UNREACHABLE_MESSAGE);
    }
    throw err;
  }

  if (isTemporaryUnavailableStatus(res.status)) {
    reportServerUnreachable("gateway");
    throw new Error(SERVER_UNREACHABLE_MESSAGE);
  }

  reportServerReachable();

  if (!res.ok) {
    let message = `API error: ${res.status}`;
    try {
      const body = (await res.json()) as { error?: string; message?: string };
      if (body.error && body.error !== "Bad Request") message = body.error;
      else if (body.message) message = body.message;
      else if (body.error) message = body.error;
    } catch {
      // ignore parse errors
    }
    throw new Error(message);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  return res.json() as Promise<T>;
}

export interface MediaItem {
  id: number;
  libraryId: number;
  tmdbId?: number | null;
  imdbId?: string | null;
  title: string;
  overview?: string | null;
  year?: number | null;
  posterPath?: string | null;
  backdropPath?: string | null;
  type: "movie" | "tv";
  genres?: string | null;
  rating?: number | null;
  contentRating?: string | null;
  needsMatch?: boolean | null;
  matchConfidence?: number | null;
  watchedAt?: string | null;
  /** Present only on temporary catalog tiles for an in-progress download. */
  pendingDownload?: PendingDownload;
  /** Grouped presentation for multiple pending episodes of one series. */
  pendingDownloadDisplay?: {
    id: string;
    stateLabel: string;
    detail: string;
  };
}

export interface MetadataSearchCandidate {
  tmdbId: number;
  title: string;
  year: number | null;
  overview: string | null;
  posterPath: string | null;
  imdbId: string | null;
  type: "movie" | "tv";
}

export interface Library {
  id: number;
  name: string;
  type: "movies" | "tv";
  path: string;
  itemCount?: number;
  lastScannedAt?: string | null;
}

export interface SettingsLibrary extends Library {
  pathExists: boolean;
  scanResult?: LibraryScanResult | null;
}

export interface HardwareAccelerationInfo {
  requested: HardwareAccelerationBackend;
  active: ResolvedHardwareAccelerationBackend;
  encoder: string;
  hevcEncoder: string | null;
  supports4K?: boolean;
  available: ResolvedHardwareAccelerationBackend[];
  device: string | null;
  reason: string | null;
}

export interface BrowseEntry {
  name: string;
  path: string;
}

export interface BrowseResult {
  current: string;
  parent: string | null;
  entries: BrowseEntry[];
  exists: boolean;
  isDirectory: boolean;
}

export interface BrowseShortcut {
  label: string;
  path: string;
}

export interface LibraryEnvironment {
  container: boolean;
  mediaFolders: Array<BrowseShortcut & { kind: "movies" | "tv" | "other" }>;
}

export interface LibraryDeck {
  id: number;
  name: string;
  paths: string[];
  sortOrder: number;
  itemCount: number;
  libraryNames: string[];
  types?: Array<"movies" | "tv">;
  createdAt: string;
}

export interface AppSettings {
  ffmpegAvailable: boolean;
  hardwareAcceleration: HardwareAccelerationInfo;
  passwordConfigured: boolean;
  publicPrefix: string;
  libraries: SettingsLibrary[];
  decks: LibraryDeck[];
  metadata: {
    tmdbConfigured: boolean;
    tmdbApiKeyPreview: string;
    fanartConfigured: boolean;
    fanartApiKeyPreview: string;
    language: string;
  };
  subtitles: {
    opensubtitlesConfigured: boolean;
    opensubtitlesApiKeyPreview: string;
    wyzieConfigured: boolean;
    wyzieApiKeyPreview: string;
  };
  browseShortcuts: BrowseShortcut[];
  downloadsDir: string;
}

export interface PlexImportPreview {
  detected: boolean;
  dbPath: string | null;
  candidates: string[];
  plexEntries: number;
  resumeEntries: number;
  watchedEntries: number;
  matchableEntries: number;
  mediaMovieFiles: number;
  mediaEpisodes: number;
  warning?: string;
}

export interface PlexImportResult {
  success: boolean;
  dbPath: string;
  imported: number;
  updated: number;
  skipped: number;
  unmatched: number;
  samples: {
    unmatchedTitles: string[];
  };
}

export interface AliasCandidate {
  sourcePath: string;
  fileName: string;
  size: number;
  kind: "movie" | "episode";
  title: string;
  year?: number;
  season?: number;
  episode?: number;
  libraryId: number;
  libraryName: string;
  aliasPath: string;
}

export interface AliasScanResult {
  downloadPath: string;
  scanned: number;
  alreadyAliased: number;
  skipped: number;
  /** Files ignored because they are still downloading (incomplete/unsettled). */
  incomplete: number;
  candidates: AliasCandidate[];
}

export interface AliasCreateResult {
  created: number;
  failed: Array<{ sourcePath: string; error: string }>;
  scannedLibraries: number[];
}

export interface UpdateStatus {
  currentVersion: string;
  latestVersion: string | null;
  latestReleaseName: string | null;
  latestIsPrerelease: boolean;
  includeBetaReleases: boolean;
  updateAvailable: boolean;
  releaseUrl: string | null;
  releaseNotes: string | null;
  publishedAt: string | null;
  updateSupported: boolean;
  updateInProgress: boolean;
  container?: boolean;
  installDir: string;
  updateProgress: UpdateProgress | null;
  updateCheckWarning: string | null;
}

export type UpdatePhase =
  | "preparing"
  | "downloading"
  | "building"
  | "restarting"
  | "complete"
  | "failed"
  | "unknown";

export type UpdateStepStatus = "pending" | "active" | "complete" | "failed";

export interface UpdateStep {
  id: UpdatePhase;
  label: string;
  status: UpdateStepStatus;
}

export interface UpdateProgress {
  phase: UpdatePhase;
  message: string;
  /** Detailed, copyable failure reason when phase is failed. */
  error: string | null;
  releaseTag: string | null;
  startedAt: string | null;
  updatedAt: string | null;
  elapsedMs: number;
  steps: UpdateStep[];
  logTail: string[];
}

export interface SubtitleTrack {
  id: number;
  language: string;
  label?: string | null;
  source?: "external" | "embedded" | "opensubtitles" | "wyzie";
  /** Subtitle codec or extension reported by discovery. */
  codec?: string | null;
  /** Text tracks render in the overlay; bitmap tracks require FFmpeg burn-in. */
  kind?: "text" | "bitmap";
  /** ASS/SSA or styled SRT/WebVTT markup is preserved. */
  styled?: boolean;
  /** Absolute embedded stream index, when applicable. */
  streamIndex?: number | null;
}

export type SubtitleMatchConfidence =
  | "exact"
  | "strong"
  | "possible"
  | "unverified"
  | "mismatch";

export type SubtitleTimingVerdict = "unknown" | "within-range" | "ends-early" | "ends-late";

export interface SubtitleTimingAssessment {
  verdict: SubtitleTimingVerdict;
  subtitleEndMs: number | null;
  videoDurationMs: number | null;
  /** Subtitle end minus video duration: negative ends early, positive runs late. */
  differenceMs: number | null;
}

export interface SubtitleSearchResult {
  id: string;
  fileId: number;
  language: string;
  release: string;
  downloadCount: number;
  hearingImpaired: boolean;
  fileName: string;
  fps?: number;
  uploader?: string;
  provider?: "opensubtitles" | "wyzie";
  sourceLabel?: string;
  downloadToken: string;
  /** Evidence-based estimate of how likely this subtitle fits this video file. */
  matchConfidence: SubtitleMatchConfidence;
  matchScore: number;
  /** Short, user-facing reasons behind the match confidence. */
  matchReasons: string[];
}

export interface HomePlayTarget {
  type: "movie" | "episode";
  fileId: number;
  mediaId: number;
}

export interface HomeData {
  /** Profile that produced this payload; absent on older servers and cached data. */
  profileId?: number;
  continueWatching: ContinueWatchingItem[];
  recentlyAdded: MediaItem[];
  favorites: MediaItem[];
  libraries: Library[];
  decks: LibraryDeck[];
  tmdbConfigured: boolean;
  recentPlay: HomePlayTarget | null;
  /** Prepared clear logo for whichever title Home features in the spotlight. */
  spotlightLogoPath?: string | null;
  spotlightLogoDataUrl?: string | null;
  spotlightLogoSize?: { width: number; height: number } | null;
  /** Legacy next-episode fields retained for older clients and cached payloads. */
  nextEpisodeLogoPath?: string | null;
  nextEpisodeLogoDataUrl?: string | null;
  nextEpisodeLogoSize?: { width: number; height: number } | null;
  /** Older servers and cached home responses may omit this. */
  tvShelfPriority?: "recentlyAdded" | "continueWatching";
}

export interface ContinueWatchingItem {
  id: number;
  itemType: "movie" | "episode";
  itemId: number;
  mediaId: number;
  title: string;
  subtitle?: string;
  posterPath?: string | null;
  backdropPath?: string | null;
  seriesBackdropPath?: string | null;
  year?: number | null;
  positionMs: number;
  durationMs?: number | null;
  percent: number;
}

export interface WatchStatusProfile {
  id: number;
  name: string;
  avatarColor: string;
  avatarPath: string | null;
  isChild: boolean;
}

export type PlaybackPresenceState = "playing" | "paused";

export interface WatchStatusItem extends Omit<ContinueWatchingItem, "durationMs"> {
  durationMs: number;
  profile: WatchStatusProfile;
  updatedAt: string | null;
  playbackState: PlaybackPresenceState | null;
  presenceUpdatedAt: string | null;
}

export interface WatchStatusSnapshot {
  profilesIncluded: boolean;
  activityWindowMs: number;
  items: WatchStatusItem[];
}

export interface PlaybackActivitySnapshot {
  watchStatus: WatchStatusSnapshot;
  transcodeSessions: TranscodeSessionReport;
}

export interface CastPrepareResponse {
  contentUrl: string;
  contentType: string;
  title: string;
  durationSeconds?: number | null;
  posterUrl?: string | null;
  subtitleUrl?: string | null;
  startTime: number;
  castBaseUrl: string;
}

export interface CastConfigResponse {
  requestBaseUrl: string;
  lanBaseUrl: string;
  castBaseUrl: string;
  transcodingEnabled: boolean;
}

export interface TvCastStatusResponse {
  available: boolean;
  label: string | null;
}

export type StreamQuality = "original" | "480p" | "720p" | "1080p" | "2160p";

export interface StreamInfo {
  id: number;
  type: "movie" | "episode";
  mimeType: string;
  fileSize: number;
  fileName: string;
  /** Removed from API response for security; kept optional for backward compat. */
  filePath?: string;
  isSymlink: boolean;
  symlinkTarget?: string | null;
  width?: number | null;
  height?: number | null;
  durationMs?: number | null;
  videoCodec?: string | null;
  audioCodec?: string | null;
  /** Every audio stream reported by ffprobe; older servers omit this. */
  audioTracks?: MediaAudioTrack[];
  /** Absolute container stream index for the server's preferred mix. */
  audioStreamIndex?: number | null;
  bitrate?: number | null;
  /** Reported source frame rate from ffprobe (avg/r). */
  fps?: number | null;
  availableQualities: StreamQuality[];
  transcodingEnabled: boolean;
  /** False when the server has no active hardware encoder for 4K transcodes. */
  transcode4KSupported?: boolean;
  directPlayAudioSupported: boolean;
  directPlayVideoSupported?: boolean;
  originalPlaybackMode?: "direct" | "remux" | "transcode" | "unsupported";
  /** True when the server resolved playback from this client's runtime probe. */
  capabilitiesApplied?: boolean;
  nativeTvPlaybackMode?: "direct" | "remux" | "transcode" | "unsupported";
  /** Short-lived, file-scoped token for AirPlay's device-side media fetches. */
  airPlayToken?: string | null;
  dynamicRange?: {
    dolbyVision: boolean;
    dolbyVisionProfile: number | null;
    hdr10: boolean;
    hlg: boolean;
  } | null;
  thumbnailsReady?: boolean;
  chapters?: MediaChapter[];
  markers?: PlaybackMarker[];
  markersAnalyzed?: boolean;
  posterPath?: string | null;
  previewPath?: string | null;
  mediaId?: number | null;
  watchProgress?: {
    positionMs: number;
    durationMs?: number | null;
  } | null;
}

export interface AuthStatus {
  required: boolean;
  authenticated: boolean;
  /** Present when server.public_prefix is configured (e.g. /media-app). */
  publicPrefix?: string;
}

export interface ProfileStats {
  totalTitles: number;
  visibleTitles: number;
  hiddenTitles: number;
  hiddenByRating: number;
  handPickedExclusions: number;
}

export interface UserProfile {
  id: number;
  name: string;
  avatarColor: string;
  avatarPath: string | null;
  /** Lowercase language code used for default audio and subtitle search. */
  defaultLanguage?: string;
  isChild: boolean;
  movieRatingLimit: string;
  tvRatingLimit: string;
  hideUnrated: boolean;
  hasPin: boolean;
  createdAt: string;
  updatedAt: string;
  totalTitleCount: number;
  visibleTitleCount: number;
  stats: ProfileStats;
}

export interface ProfileExclusion {
  id: number;
  title: string;
  year: number | null;
  type: "movie" | "tv";
  posterPath: string | null;
  contentRating: string | null;
  addedAt: string;
}

export interface ProfileDetail extends UserProfile {
  exclusions: ProfileExclusion[];
}

export interface ProfileSearchResult extends MediaItem {
  excluded: boolean;
  allowedByRating: boolean;
}

export interface ProfilesResponse {
  profiles: UserProfile[];
  currentProfileId: number | null;
  selected: boolean;
}

export interface ProfileCreateInput {
  name: string;
  avatarColor?: string;
  defaultLanguage?: string;
  isChild?: boolean;
  movieRatingLimit?: string;
  tvRatingLimit?: string;
  hideUnrated?: boolean;
  pin?: string;
  verifyPin?: string;
}

export interface ProfileUpdateInput extends Partial<ProfileCreateInput> {
  removePin?: boolean;
}

export const api = {
  getAuthStatus: () => fetchApi<AuthStatus>("/api/auth/status"),
  login: (password: string, rememberTv = false) =>
    fetchApi<{ success: boolean }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(rememberTv ? { password, rememberTv } : { password }),
    }),
  rememberTvSession: () =>
    fetchApi<{ success: boolean }>("/api/auth/tv-session", {
      method: "POST",
      body: JSON.stringify({}),
    }),
  logout: () =>
    fetchApi<{ success: boolean }>("/api/auth/logout", {
      method: "POST",
      body: JSON.stringify({}),
    }),
  updatePassword: (data: {
    password?: string;
    currentPassword?: string;
    remove?: boolean;
  }) =>
    fetchApi<{ success: boolean; passwordConfigured: boolean }>(
      "/api/settings/password",
      {
        method: "PUT",
        body: JSON.stringify(data),
      },
    ),
  getStatus: () => fetchApi<ServerStatus>("/api/status", { cache: "no-store" }),
  getBackgroundJobs: () =>
    fetchApi<BackgroundJobsSnapshot>("/api/background-jobs", { cache: "no-store" }),
  getProfiles: () => fetchApi<ProfilesResponse>("/api/profiles", { cache: "no-store" }),
  getProfile: (id: number) =>
    fetchApi<ProfileDetail>(`/api/profiles/${id}`, { cache: "no-store" }),
  createProfile: (data: ProfileCreateInput) =>
    fetchApi<{ success: boolean; profile: ProfileDetail }>("/api/profiles", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  updateProfile: (id: number, data: ProfileUpdateInput) =>
    fetchApi<{ success: boolean; profile: ProfileDetail }>(`/api/profiles/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  deleteProfile: (id: number) =>
    fetchApi<{ success: boolean }>(`/api/profiles/${id}`, { method: "DELETE" }),
  uploadProfileAvatar: (id: number, file: File, verifyPin?: string) =>
    fetchApi<{ success: boolean; profile: ProfileDetail }>(`/api/profiles/${id}/avatar`, {
      method: "PUT",
      headers: {
        "Content-Type": file.type,
        ...(verifyPin ? { "X-Profile-Pin": verifyPin } : {}),
      },
      body: file,
    }),
  deleteProfileAvatar: (id: number, verifyPin?: string) =>
    fetchApi<{ success: boolean; profile: ProfileDetail }>(`/api/profiles/${id}/avatar`, {
      method: "DELETE",
      ...(verifyPin ? { headers: { "X-Profile-Pin": verifyPin } } : {}),
    }),
  switchProfile: (id: number, pin?: string) =>
    fetchApi<{ success: boolean; profile: UserProfile }>(`/api/profiles/${id}/switch`, {
      method: "POST",
      body: JSON.stringify(pin ? { pin } : {}),
    }).then((result) => {
      clearPendingHomeProgress();
      invalidateApiCache();
      return result;
    }),
  addProfileExclusion: (profileId: number, mediaItemId: number) =>
    fetchApi<{ success: boolean; profile: ProfileDetail }>(
      `/api/profiles/${profileId}/exclusions`,
      {
        method: "PUT",
        body: JSON.stringify({ mediaItemId }),
      },
    ),
  removeProfileExclusion: (profileId: number, mediaItemId: number) =>
    fetchApi<{ success: boolean; profile: ProfileDetail }>(
      `/api/profiles/${profileId}/exclusions/${mediaItemId}`,
      { method: "DELETE" },
    ),
  searchProfileExclusions: (profileId: number, query: string) =>
    fetchApi<{ results: ProfileSearchResult[] }>(
      `/api/profiles/${profileId}/exclusions/search?q=${encodeURIComponent(query)}`,
    ),
  getHome: (options?: { force?: boolean }) =>
    cachedFetch(
      "home",
      async () => {
        const revision = await settleHomeProgressSaves();
        const data = await fetchApi<HomeData>("/api/home");
        return reconcileServerHomeProgress(data, revision);
      },
      HOME_CLIENT_CACHE_TTL_MS,
      { waitForFresh: true, force: options?.force },
    ),
  getDecks: () =>
    cachedFetch("decks", () => fetchApi<LibraryDeck[]>("/api/decks"), 60_000),
  getDeck: (id: number) =>
    cachedFetch(`deck:${id}`, () => fetchApi<LibraryDeck>(`/api/decks/${id}`), 60_000),
  getDeckItems: (id: number, page = 1) =>
    cachedFetch(`deck:${id}:items:${page}`, () =>
      fetchApi<{
        items: MediaItem[];
        page: number;
        total: number;
        totalPages: number;
      }>(`/api/decks/${id}/items?page=${page}`),
    ),
  getLibraries: () =>
    cachedFetch("libraries", () => fetchApi<Library[]>("/api/libraries"), 60_000),
  getLibraryItems: (id: number, page = 1) =>
    cachedFetch(`library:${id}:items:${page}`, () =>
      fetchApi<{
        items: MediaItem[];
        page: number;
        total: number;
        totalPages: number;
      }>(`/api/libraries/${id}/items?page=${page}`),
    ),
  getMedia: (id: number, options?: { slim?: boolean; force?: boolean }) =>
    cachedFetch(
      `media:${id}`,
      () =>
        fetchApi<Record<string, unknown>>(
          `/api/media/${id}${options?.slim ? "?slim=1" : ""}`,
        ),
      60_000,
      { force: options?.force },
    ),
  getRelatedMedia: (id: number) =>
    cachedFetch(`media:${id}:related`, () =>
      fetchApi<{ items: MediaItem[] }>(`/api/media/${id}/related`),
    ),
  search: (q: string, options?: { mode?: "tv" }) =>
    cachedFetch(
      `search:${options?.mode ?? "default"}:${q}`,
      () => fetchApi<{ results: MediaItem[] }>(
        `/api/search?q=${encodeURIComponent(q)}${options?.mode === "tv" ? "&mode=tv" : ""}`,
      ),
      10_000,
      { waitForFresh: options?.mode === "tv" },
    ),
  scanLibrary: (id: number) =>
    fetchApi<{ success: boolean }>(`/api/libraries/${id}/scan`, {
      method: "POST",
    }).then((result) => {
      invalidateApiCache();
      return result;
    }),
  getSettings: () => fetchApi<AppSettings>("/api/settings"),
  updateServerSettings: (data: { public_prefix?: string }) =>
    fetchApi<{ success: boolean; restarting: boolean; rebuild: boolean }>(
      "/api/settings/server",
      {
        method: "PUT",
        body: JSON.stringify(data),
      },
    ),
  updateTranscodingSettings: (data: {
    hardware_acceleration: HardwareAccelerationBackend;
    hardware_device?: string;
  }) =>
    fetchApi<{ success: boolean; hardwareAcceleration: HardwareAccelerationInfo }>(
      "/api/settings/transcoding",
      {
        method: "PUT",
        body: JSON.stringify(data),
      },
    ),
  previewPlexImport: (path?: string) =>
    fetchApi<PlexImportPreview>(
      `/api/settings/plex-import${path ? `?path=${encodeURIComponent(path)}` : ""}`,
    ),
  importPlexWatchProgress: (data?: { plexDbPath?: string; overwrite?: boolean }) =>
    fetchApi<PlexImportResult>("/api/settings/plex-import", {
      method: "POST",
      body: JSON.stringify(data ?? {}),
    }),
  saveDownloadsDir: (path: string) =>
    fetchApi<{ success: boolean; downloadsDir: string }>("/api/settings/downloads", {
      method: "PUT",
      body: JSON.stringify({ path }),
    }),
  scanMissingAliases: (path?: string) =>
    fetchApi<AliasScanResult>("/api/settings/aliases/scan", {
      method: "POST",
      body: JSON.stringify({ path }),
    }),
  createAliases: (sourcePaths: string[]) =>
    fetchApi<AliasCreateResult>("/api/settings/aliases", {
      method: "POST",
      body: JSON.stringify({ sourcePaths }),
    }),
  getLibraryEnvironment: () => fetchApi<LibraryEnvironment>("/api/library-environment"),
  browse: (path?: string) =>
    fetchApi<BrowseResult>(
      `/api/browse${path ? `?path=${encodeURIComponent(path)}` : ""}`,
    ),
  validatePath: (path: string, options?: { libraryId?: number; scope?: "library" | "deck" }) =>
    fetchApi<{ valid: boolean; error?: string; resolvedPath?: string }>(
      "/api/browse/validate",
      {
        method: "POST",
        body: JSON.stringify({ path, ...options }),
      },
    ),
  createLibrary: (data: { name: string; type: "movies" | "tv"; path: string }) =>
    fetchApi<{ success: boolean; library?: Library }>("/api/libraries", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  updateLibrary: (
    id: number,
    data: { name?: string; type?: "movies" | "tv"; path?: string },
  ) =>
    fetchApi<{ success: boolean }>(`/api/libraries/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  deleteLibrary: (id: number) =>
    fetchApi<{ success: boolean }>(`/api/libraries/${id}`, {
      method: "DELETE",
    }),
  createDeck: (data: { name: string; paths: string[]; sortOrder?: number }) =>
    fetchApi<{ success: boolean }>("/api/decks", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  updateDeck: (
    id: number,
    data: { name?: string; paths?: string[]; sortOrder?: number },
  ) =>
    fetchApi<{ success: boolean }>(`/api/decks/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  deleteDeck: (id: number) =>
    fetchApi<{ success: boolean }>(`/api/decks/${id}`, {
      method: "DELETE",
    }),
  getFavorites: (page = 1, type?: "movie" | "tv") =>
    cachedFetch(`favorites:${page}:${type ?? "all"}`, () =>
      fetchApi<{
        items: MediaItem[];
        page: number;
        total: number;
        totalPages: number;
      }>(`/api/favorites?page=${page}${type ? `&type=${type}` : ""}`),
    ),
  getContinueWatching: (page = 1) =>
    cachedFetch(`continue:${page}`, () =>
      fetchApi<{
        items: ContinueWatchingItem[];
        page: number;
        total: number;
        totalPages: number;
      }>(`/api/continue-watching?page=${page}`),
    ),
  getRecentlyAdded: (page = 1) =>
    cachedFetch(`recent:${page}`, () =>
      fetchApi<{
        items: MediaItem[];
        page: number;
        total: number;
        totalPages: number;
      }>(`/api/recent?page=${page}`),
    ),
  addFavorite: (mediaItemId: number) =>
    fetchApi<{ success: boolean }>("/api/favorites", {
      method: "POST",
      body: JSON.stringify({ mediaItemId }),
    }).then((result) => {
      invalidateApiCache("home");
      invalidateApiCache("favorites");
      invalidateApiCache(`media:${mediaItemId}`);
      return result;
    }),
  removeFavorite: (mediaItemId: number) =>
    fetchApi<{ success: boolean }>(`/api/favorites/${mediaItemId}`, {
      method: "DELETE",
    }).then((result) => {
      invalidateApiCache("home");
      invalidateApiCache("favorites");
      invalidateApiCache(`media:${mediaItemId}`);
      return result;
    }),
  setMediaWatched: (mediaItemId: number, watched: boolean) =>
    fetchApi<{ success: boolean; watched: boolean; watchedAt?: string | null }>(`/api/media/${mediaItemId}/watched`, {
      method: "PATCH",
      body: JSON.stringify({ watched }),
    }).then((result) => {
      invalidateApiCache("home");
      invalidateApiCache("continue");
      invalidateApiCache(`media:${mediaItemId}`);
      invalidateApiCache("recent:");
      invalidateApiCache("library:");
      invalidateApiCache("deck:");
      return result;
    }),
  updateMetadata: (tmdb_api_key: string) =>
    fetchApi<{
      success: boolean;
      tmdbConfigured: boolean;
      metadataRefresh?: { updated: number; skipped: number };
    }>("/api/settings/metadata", {
      method: "PUT",
      body: JSON.stringify({ tmdb_api_key }),
    }).then((result) => {
      invalidateApiCache("home");
      return result;
    }),
  updateOpenSubtitlesKey: (opensubtitles_api_key: string) =>
    fetchApi<{
      success: boolean;
      opensubtitlesConfigured: boolean;
      wyzieConfigured: boolean;
    }>("/api/settings/subtitles", {
      method: "PUT",
      body: JSON.stringify({ opensubtitles_api_key }),
    }),
  updateWyzieKey: (wyzie_api_key: string) =>
    fetchApi<{
      success: boolean;
      opensubtitlesConfigured: boolean;
      wyzieConfigured: boolean;
    }>("/api/settings/subtitles", {
      method: "PUT",
      body: JSON.stringify({ wyzie_api_key }),
    }),
  updateFanartKey: (fanart_api_key: string) =>
    fetchApi<{
      success: boolean;
      fanartConfigured: boolean;
      themesSynced?: number;
    }>("/api/settings/fanart", {
      method: "PUT",
      body: JSON.stringify({ fanart_api_key }),
    }),
  getPlaybackActivity: () =>
    fetchApi<PlaybackActivitySnapshot>("/api/settings/playback-activity", {
      cache: "no-store",
    }),
  updatePlaybackPresence: (
    sessionId: string,
    data: {
      itemType: "movie" | "episode";
      itemId: number;
      state: PlaybackPresenceState;
    },
  ) =>
    fetchApi<{ success: boolean }>(
      `/api/playback-presence/${encodeURIComponent(sessionId)}`,
      {
        method: "PUT",
        body: JSON.stringify(data),
        keepalive: true,
      },
    ),
  clearPlaybackPresence: (sessionId: string) =>
    fetchApi<{ success: boolean; closed: boolean }>(
      `/api/playback-presence/${encodeURIComponent(sessionId)}`,
      {
        method: "DELETE",
        keepalive: true,
      },
    ),
  getTranscodeSessions: () =>
    fetchApi<TranscodeSessionReport>("/api/settings/transcode-sessions"),
  stopTranscodeSession: (id: string) =>
    fetchApi<{ success: boolean; report: TranscodeSessionReport }>(
      `/api/settings/transcode-sessions/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    ),
  stopAllTranscodeSessions: () =>
    fetchApi<{ success: boolean; report: TranscodeSessionReport }>(
      "/api/settings/transcode-sessions/stop-all",
      { method: "POST" },
    ),
  listSubtitles: (fileId: number, type: "movie" | "episode") =>
    fetchApi<{
      tracks: SubtitleTrack[];
      opensubtitlesConfigured: boolean;
      wyzieConfigured: boolean;
    }>(`/api/subtitles/list?fileId=${fileId}&type=${type}`, { cache: "no-store" }),
  searchSubtitles: (fileId: number, type: "movie" | "episode", languages = "en") =>
    fetchApi<{
      results: SubtitleSearchResult[];
      context: {
        title: string;
        year?: number | null;
        type: "movie" | "episode";
        seasonNumber?: number;
        episodeNumber?: number;
      };
    }>(
      `/api/subtitles/search?fileId=${fileId}&type=${type}&languages=${encodeURIComponent(languages)}`,
      { cache: "no-store" },
    ),
  downloadSubtitle: (data: {
    fileId: number;
    type: "movie" | "episode";
    provider?: "opensubtitles" | "wyzie";
    downloadToken: string;
  }) =>
    fetchApi<{
      success: boolean;
      track: SubtitleTrack;
      /** Post-download runtime comparison; absent on older servers. */
      timing?: SubtitleTimingAssessment;
    }>("/api/subtitles/download", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  deleteSubtitle: (id: number) =>
    fetchApi<{ success: boolean }>(`/api/subtitles/${id}`, {
      method: "DELETE",
    }),
  refreshMetadata: () =>
    fetchApi<{ success: boolean; updated: number; skipped: number }>(
      "/api/metadata/refresh",
      { method: "POST" },
    ),
  searchMetadata: (params: {
    query: string;
    year?: number | null;
    type: "movie" | "tv";
  }) => {
    const search = new URLSearchParams({
      q: params.query,
      type: params.type,
    });
    if (params.year != null && Number.isFinite(params.year)) {
      search.set("year", String(params.year));
    }
    return fetchApi<{ results: MetadataSearchCandidate[] }>(
      `/api/metadata/search?${search.toString()}`,
    );
  },
  applyMediaMatch: (mediaId: number, tmdbId: number) =>
    fetchApi<{ success: boolean; item: MediaItem }>(`/api/media/${mediaId}/match`, {
      method: "POST",
      body: JSON.stringify({ tmdbId }),
    }).then((result) => {
      // Drop client caches before the page navigates so the new listing paints.
      invalidateApiCache(`media:${mediaId}`);
      invalidateApiCache("home");
      invalidateApiCache("search:");
      invalidateApiCache("library:");
      invalidateApiCache("deck:");
      invalidateApiCache("recent:");
      invalidateApiCache("favorites:");
      invalidateApiCache("continue:");
      return result;
    }),
  getPlaybackMarkers: (fileId: number, type: "movie" | "episode") =>
    fetchApi<{ markers: PlaybackMarker[]; analyzed: boolean }>(
      `/api/stream/${fileId}/markers?type=${type}`,
    ),
  checkForUpdates: (force = false) =>
    fetchApi<UpdateStatus>(`/api/updates/check${force ? "?force=1" : ""}`, {
      cache: "no-store",
    }),
  getUpdateProgress: () =>
    fetchApi<{ updateInProgress: boolean; progress: UpdateProgress | null }>(
      "/api/updates/progress",
      { cache: "no-store" },
    ),
  dismissUpdateFailure: () =>
    fetchApi<{ success: boolean; dismissed: boolean }>("/api/updates/dismiss", {
      method: "POST",
    }),
  saveUpdateSettings: (includeBetaReleases: boolean) =>
    fetchApi<{ success: boolean; includeBetaReleases: boolean }>("/api/settings/updates", {
      method: "PUT",
      body: JSON.stringify({ include_beta_releases: includeBetaReleases }),
    }),
  applyUpdate: (releaseTag?: string) =>
    fetchApi<{ success: boolean; message: string; releaseTag: string }>(
      "/api/updates/apply",
      {
        method: "POST",
        body: JSON.stringify(releaseTag ? { releaseTag } : {}),
      },
    ),
  originalDownloadUrl: (fileId: number, type: "movie" | "episode") =>
    apiUrl(`/api/stream/${fileId}?type=${type}&download=1`),
  saveProgress: (
    data: {
      itemType: "movie" | "episode";
      itemId: number;
      positionMs: number;
      durationMs?: number;
    },
    options?: {
      keepalive?: boolean;
      mediaId?: number;
      homeProgress?: HomeProgressContext;
    },
  ) => {
    const homeProgress = options?.homeProgress;
    if (homeProgress) {
      recordOptimisticHomeProgress(homeProgress);
    }

    const rawRequest = options?.keepalive
      ? fetch(apiUrl("/api/watch-progress"), {
          method: "POST",
          credentials: "include",
          keepalive: true,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }).then((response) => {
          if (!response.ok) {
            throw new Error(`Save progress failed (${response.status})`);
          }
          return response.json() as Promise<{ success: boolean }>;
        })
      : fetchApi<{ success: boolean }>("/api/watch-progress", {
          method: "POST",
          body: JSON.stringify(data),
        });
    const request = homeProgress
      ? trackHomeProgressSave(rawRequest)
      : rawRequest;

    return request.then((result) => {
      if (!homeProgress) invalidateApiCache("home");
      invalidateApiCache("continue");
      if (options?.mediaId && Number.isFinite(options.mediaId)) {
        invalidateApiCache(`media:${options.mediaId}`);
      }
      return result;
    });
  },
  getCastConfig: () => fetchApi<CastConfigResponse>("/api/cast/config"),
  prepareCast: (data: {
    fileId: number;
    type: "movie" | "episode";
    subtitleId?: number;
    title?: string;
    posterPath?: string | null;
    startTimeMs?: number;
  }) =>
    fetchApi<CastPrepareResponse>("/api/cast/prepare", {
      method: "POST",
      body: JSON.stringify({
        ...data,
        senderOrigin:
          typeof window !== "undefined" ? window.location.origin : undefined,
      }),
    }),
  getTvCastStatus: () => fetchApi<TvCastStatusResponse>("/api/cast/tv/status"),
  sendTvCast: (data: {
    fileId: number;
    type: "movie" | "episode";
    title?: string;
    posterPath?: string | null;
    mediaId?: number | null;
    startTimeMs?: number;
  }) =>
    fetchApi<{ success: boolean }>("/api/cast/tv/send", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  getStreamInfo: (
    fileId: number,
    type: "movie" | "episode",
    clientCapabilities?: ClientCapabilities | null,
  ) => {
    const params = new URLSearchParams({ type });
    if (clientCapabilities) {
      params.set("caps", serializeClientCapabilities(clientCapabilities));
    }
    return fetchApi<StreamInfo>(`/api/stream/${fileId}/info?${params.toString()}`);
  },
  stopStream: (
    fileId: number,
    type: "movie" | "episode",
    options?: { keepalive?: boolean },
  ) =>
    Number.isSafeInteger(fileId) && fileId > 0
      ? fetchApi<{ success: boolean }>(`/api/stream/${fileId}/stop`, {
          method: "POST",
          body: JSON.stringify({ type }),
          ...(options?.keepalive ? { keepalive: true } : {}),
        })
      : Promise.resolve({ success: true }),
  setPlaybackActive: (sessionId: string, active: boolean) =>
    fetchApi<void>("/api/stream/activity", {
      method: "POST",
      body: JSON.stringify({ sessionId, active }),
      keepalive: true,
    }),
  thumbnailVttUrl: (fileId: number, type: "movie" | "episode") =>
    apiUrl(`/api/stream/${fileId}/thumbnails/thumbs.vtt?type=${type}`),
  thumbnailSpriteUrl: (
    fileId: number,
    type: "movie" | "episode",
    sprite: "sprite" | "sprite.jpg" | "sprite.webp" = "sprite.jpg",
  ) =>
    apiUrl(`/api/stream/${fileId}/thumbnails/${sprite}?type=${type}`),
  streamUrl: (
    fileId: number,
    type: "movie" | "episode",
    quality: StreamQuality = "original",
    startSeconds?: number,
    cacheKey?: number,
    hlsQuality?: StreamQuality | "remux",
    audioTrackIndex?: number | null,
    burnSubtitleId?: number | null,
    airPlayToken?: string | null,
  ) => {
    if (quality === "original" && !hlsQuality && burnSubtitleId == null) {
      const direct = apiUrl(`/api/stream/${fileId}?type=${type}`);
      return airPlayToken
        ? `${direct}&castToken=${encodeURIComponent(airPlayToken)}`
        : direct;
    }
    const effectiveQuality = hlsQuality ?? quality;
    const params = new URLSearchParams({ type, quality: effectiveQuality });
    // Preserve sub-second precision (ms) instead of flooring: ffmpeg seeks to
    // the exact requested time and the client's hlsStartOffset is the same
    // float, so a resume/restart doesn't drop up to ~1s backward each time.
    const start = Math.max(0, startSeconds ?? 0);
    params.set("start", String(Math.round(start * 1000) / 1000));
    if (audioTrackIndex != null && Number.isInteger(audioTrackIndex) && audioTrackIndex >= 0) {
      params.set("audio", String(audioTrackIndex));
    }
    if (burnSubtitleId != null && Number.isInteger(burnSubtitleId) && burnSubtitleId > 0) {
      params.set("burn", String(burnSubtitleId));
    }
    if (cacheKey !== undefined) {
      params.set("_", String(cacheKey));
    }
    if (airPlayToken) {
      params.set("castToken", airPlayToken);
    }
    return apiUrl(`/api/stream/${fileId}/hls/master.m3u8?${params.toString()}`);
  },
  subtitleUrl: (id: number, offsetSeconds = 0, syncDelaySeconds = 0) => {
    const base = apiUrl(`/api/subtitles/${id}`);
    const params = new URLSearchParams();
    if (Number.isFinite(offsetSeconds) && offsetSeconds > 0) {
      // Keep millisecond precision so native TV HLS resume stays in sync.
      params.set("offset", String(Math.round(offsetSeconds * 1000) / 1000));
    }
    if (Number.isFinite(syncDelaySeconds) && Math.abs(syncDelaySeconds) >= 0.05) {
      params.set("sync", (Math.round(syncDelaySeconds * 10) / 10).toFixed(1));
    }
    const query = params.toString();
    return query ? `${base}?${query}` : base;
  },
  themeMusicUrl: (mediaId: number) => apiUrl(`/api/media/${mediaId}/theme`),
  imageUrl: (path?: string | null, options?: { hd?: boolean | "original" }) => {
    if (!path) return null;
    if (path.startsWith("http")) return path;
    const url = apiUrl(path);
    if (options?.hd) {
      return `${url}${url.includes("?") ? "&" : "?"}hd=${options.hd === "original" ? "original" : "1"}`;
    }
    return url;
  },
};
