import type { PlaybackMarker } from "@media-app/shared";

const DEFAULT_BASE_URL = "https://api.introdb.app";
const REQUEST_TIMEOUT_MS = 5_000;
const CACHE_TTL_MS = 5 * 60_000;
const FAILURE_BACKOFF_MS = 30_000;
const MAX_CACHE_ENTRIES = 500;
const IMDB_ID_RE = /^tt\d{7,8}$/;

export interface IntroDbSegment {
  startMs: number;
  endMs: number;
  confidence: number;
}

export interface IntroDbSegments {
  isMovie: boolean;
  intro: IntroDbSegment | null;
  recap: IntroDbSegment | null;
  outro: IntroDbSegment | null;
  postCredits: IntroDbSegment | null;
}

export interface IntroDbQuery {
  imdbId: string;
  isMovie: boolean;
  season?: number;
  episode?: number;
}

export interface IntroDbLookup {
  getSegments(query: IntroDbQuery, signal: AbortSignal): Promise<IntroDbSegments | null>;
}

type Fetcher = typeof fetch;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function numeric(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function parseSegment(value: unknown): IntroDbSegment | null {
  const record = asRecord(value);
  if (!record) return null;
  const startMs = numeric(record.start_ms);
  const endMs = numeric(record.end_ms);
  if (startMs == null || endMs == null || startMs < 0 || endMs <= startMs) return null;
  const rawConfidence = numeric(record.confidence);
  return {
    startMs: Math.round(startMs),
    endMs: Math.round(endMs),
    confidence: rawConfidence == null ? 0 : clamp(rawConfidence, 0, 1),
  };
}

function parseSegments(value: unknown, isMovie: boolean): IntroDbSegments | null {
  const record = asRecord(value);
  if (!record) return null;
  return {
    isMovie,
    intro: parseSegment(record.intro),
    recap: parseSegment(record.recap),
    outro: parseSegment(record.outro),
    postCredits: parseSegment(record.post_credits),
  };
}

function validQuery(query: IntroDbQuery): IntroDbQuery | null {
  const imdbId = query.imdbId.trim().toLowerCase();
  if (!IMDB_ID_RE.test(imdbId)) return null;
  if (query.isMovie) return { imdbId, isMovie: true };
  if (
    !Number.isSafeInteger(query.season) || (query.season ?? 0) <= 0 ||
    !Number.isSafeInteger(query.episode) || (query.episode ?? 0) <= 0
  ) {
    return null;
  }
  return {
    imdbId,
    isMovie: false,
    season: query.season,
    episode: query.episode,
  };
}

function queryKey(query: IntroDbQuery): string {
  return query.isMovie
    ? `movie:${query.imdbId}`
    : `tv:${query.imdbId}:${query.season}:${query.episode}`;
}

/** Anonymous IntroDB reader with a short in-memory cache. */
export class IntroDbClient implements IntroDbLookup {
  private readonly fetchImpl: Fetcher;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly cacheTtlMs: number;
  private readonly now: () => number;
  private readonly cache = new Map<string, { expiresAt: number; value: IntroDbSegments | null }>();
  private unavailableUntil = 0;

  constructor(options: {
    fetchImpl?: Fetcher;
    baseUrl?: string;
    timeoutMs?: number;
    cacheTtlMs?: number;
    now?: () => number;
  } = {}) {
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, "");
    this.timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
    this.cacheTtlMs = options.cacheTtlMs ?? CACHE_TTL_MS;
    this.now = options.now ?? Date.now;
  }

  async getSegments(query: IntroDbQuery, signal: AbortSignal): Promise<IntroDbSegments | null> {
    const normalized = validQuery(query);
    if (!normalized) return null;
    signal.throwIfAborted();

    const key = queryKey(normalized);
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > this.now()) return cached.value;
    if (cached) this.cache.delete(key);
    if (this.now() < this.unavailableUntil) return null;

    const url = new URL("/segments", this.baseUrl);
    url.searchParams.set("imdb_id", normalized.imdbId);
    if (normalized.isMovie) {
      url.searchParams.set("is_movie", "true");
    } else {
      url.searchParams.set("season", String(normalized.season));
      url.searchParams.set("episode", String(normalized.episode));
    }

    const controller = new AbortController();
    const abortFromCaller = () => controller.abort(signal.reason);
    signal.addEventListener("abort", abortFromCaller, { once: true });
    const timeout = setTimeout(
      () => controller.abort(new Error("IntroDB request timed out")),
      this.timeoutMs,
    );
    timeout.unref?.();

    try {
      const response = await this.fetchImpl(url.toString(), {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      if (!response.ok) {
        if (response.status === 429 || response.status >= 500) {
          this.unavailableUntil = this.now() + FAILURE_BACKOFF_MS;
        }
        return null;
      }
      const value = parseSegments(await response.json(), normalized.isMovie);
      if (!value) return null;
      this.store(key, value);
      return value;
    } catch (error) {
      if (signal.aborted) throw signal.reason instanceof Error ? signal.reason : error;
      this.unavailableUntil = this.now() + FAILURE_BACKOFF_MS;
      return null;
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener("abort", abortFromCaller);
    }
  }

  private store(key: string, value: IntroDbSegments | null): void {
    if (this.cache.size >= MAX_CACHE_ENTRIES && !this.cache.has(key)) {
      const oldest = this.cache.keys().next().value;
      if (oldest) this.cache.delete(oldest);
    }
    this.cache.set(key, {
      expiresAt: this.now() + this.cacheTtlMs,
      value,
    });
  }
}

function fitSegment(
  segment: IntroDbSegment | null,
  durationMs?: number | null,
): IntroDbSegment | null {
  if (!segment) return null;
  const limit = durationMs && Number.isFinite(durationMs) && durationMs > 0
    ? durationMs
    : Number.POSITIVE_INFINITY;
  const startMs = Math.min(segment.startMs, limit);
  const endMs = Math.min(segment.endMs, limit);
  if (!(startMs >= 0) || !(endMs > startMs)) return null;
  return {
    startMs: Math.round(startMs),
    endMs: Math.round(endMs),
    confidence: segment.confidence,
  };
}

/**
 * Convert IntroDB's public segments into the app's two playback marker kinds.
 * `recap` becomes the intro only when a regular intro is unavailable, and movie
 * end credits stop at the post-credits scene when one is present.
 */
export function playbackMarkersFromIntroDb(
  segments: IntroDbSegments | null,
  durationMs?: number | null,
): PlaybackMarker[] {
  if (!segments) return [];
  const markers: PlaybackMarker[] = [];

  if (!segments.isMovie) {
    const intro = fitSegment(segments.intro ?? segments.recap, durationMs);
    if (intro && intro.endMs > intro.startMs) {
      markers.push({
        kind: "intro",
        startMs: intro.startMs,
        endMs: intro.endMs,
        skipToMs: intro.endMs,
        confidence: intro.confidence,
        source: "introdb",
      });
    }
  }

  const outro = fitSegment(segments.outro, durationMs);
  if (outro) {
    const postCredits = fitSegment(segments.postCredits, durationMs);
    const postSceneStartsInsideCredits = Boolean(
      postCredits && postCredits.startMs > outro.startMs && postCredits.startMs <= outro.endMs,
    );
    const skipToMs = postSceneStartsInsideCredits
      ? postCredits!.startMs
      : outro.endMs;
    if (skipToMs > outro.startMs) {
      markers.push({
        kind: "credits",
        startMs: outro.startMs,
        endMs: skipToMs,
        skipToMs,
        confidence: postSceneStartsInsideCredits
          ? Math.min(outro.confidence, postCredits!.confidence)
          : outro.confidence,
        source: "introdb",
      });
    }
  }

  return markers;
}
