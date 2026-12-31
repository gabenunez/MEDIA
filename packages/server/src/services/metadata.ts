import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  TMDB_IMAGE_BASE,
  TMDB_POSTER_SIZE,
  TMDB_BACKDROP_SIZE,
  hdImageSizeForCached,
  parseCachedImageFilename,
} from "@media-app/shared";
import {
  normalizeMovieRating,
  normalizeTvRating,
  type AppConfig,
  type MovieRating,
  type TvRating,
} from "@media-app/shared";
import PQueue from "p-queue";
import type { ConfigManager } from "../config.js";
import { readResponseBytesLimited } from "../utils/safe-external-url.js";

interface TmdbSearchMovie {
  id: number;
  title: string;
  original_title?: string;
  release_date?: string;
  overview?: string;
  poster_path?: string;
  backdrop_path?: string;
  vote_average?: number;
}

interface TmdbSearchTv {
  id: number;
  name: string;
  original_name?: string;
  first_air_date?: string;
  overview?: string;
  poster_path?: string;
  backdrop_path?: string;
  vote_average?: number;
}

interface TmdbMovieReleaseDates {
  results?: Array<{
    iso_3166_1?: string;
    release_dates?: Array<{ certification?: string; type?: number }>;
  }>;
}

interface TmdbTvContentRatings {
  results?: Array<{
    iso_3166_1?: string;
    rating?: string;
  }>;
}

interface TmdbMovieDetails extends TmdbSearchMovie {
  genres?: Array<{ id: number; name: string }>;
  runtime?: number;
  imdb_id?: string | null;
  external_ids?: { imdb_id?: string | null };
  release_dates?: TmdbMovieReleaseDates;
}

interface TmdbTvDetails extends TmdbSearchTv {
  genres?: Array<{ id: number; name: string }>;
  number_of_seasons?: number;
  external_ids?: { imdb_id?: string | null };
  content_ratings?: TmdbTvContentRatings;
}

export function extractMovieContentRating(
  details: TmdbMovieDetails | null | undefined,
): MovieRating | null {
  const results = details?.release_dates?.results ?? [];
  const ordered = [
    ...results.filter((entry) => entry.iso_3166_1 === "US"),
    ...results.filter((entry) => entry.iso_3166_1 !== "US"),
  ];
  for (const country of ordered) {
    const releases = [...(country.release_dates ?? [])].sort((left, right) => {
      const leftPreferred = left.type === 3 ? 0 : 1;
      const rightPreferred = right.type === 3 ? 0 : 1;
      return leftPreferred - rightPreferred;
    });
    for (const release of releases) {
      const normalized = normalizeMovieRating(release.certification);
      if (normalized) return normalized;
    }
  }
  return null;
}

export function extractTvContentRating(
  details: TmdbTvDetails | null | undefined,
): TvRating | null {
  const results = details?.content_ratings?.results ?? [];
  const ordered = [
    ...results.filter((entry) => entry.iso_3166_1 === "US"),
    ...results.filter((entry) => entry.iso_3166_1 !== "US"),
  ];
  for (const country of ordered) {
    const normalized = normalizeTvRating(country.rating);
    if (normalized) return normalized;
  }
  return null;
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

/** Normalize IMDb ids / URLs to `tt#########`. */
export function parseImdbId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const fromUrl = trimmed.match(
    /(?:imdb\.com\/title\/)?(tt\d{5,10})\b/i,
  );
  if (fromUrl) return fromUrl[1].toLowerCase();
  if (/^\d{5,10}$/.test(trimmed)) return `tt${trimmed}`;
  return null;
}

function yearFromDate(date?: string | null): number | null {
  if (!date || date.length < 4) return null;
  const year = parseInt(date.slice(0, 4), 10);
  return Number.isFinite(year) ? year : null;
}

function normalizeImdbId(value?: string | null): string | null {
  if (!value) return null;
  return parseImdbId(value);
}

interface TmdbSeasonDetails {
  season_number: number;
  name?: string;
  overview?: string;
  poster_path?: string;
  air_date?: string;
  episodes?: Array<{
    episode_number: number;
    name?: string;
    overview?: string;
    still_path?: string;
    air_date?: string;
    runtime?: number;
  }>;
}

export const TMDB_REQUEST_TIMEOUT_MS = 8_000;
export const MAX_TV_SEASON_CACHE_ENTRIES = 256;
const MAX_CACHED_IMAGE_BYTES = 20 * 1024 * 1024;

export class MetadataService {
  private queue = new PQueue({ concurrency: 4, interval: 250, intervalCap: 4 });
  private tvSeasonCache = new Map<string, Promise<TmdbSeasonDetails | null>>();
  private imageInFlight?: Map<string, Promise<string | null>>;
  private imageCacheDir: string;

  constructor(private configManager: ConfigManager) {
    this.imageCacheDir = path.join(configManager.get().data_dir, "cache", "images");
    fs.mkdirSync(this.imageCacheDir, { recursive: true });
  }

  setApiKey(apiKey: string): void {
    this.configManager.setTmdbApiKey(apiKey);
  }

  private get config(): AppConfig {
    return this.configManager.get();
  }

  private get apiKey(): string {
    return this.config.metadata.tmdb_api_key;
  }

  private get language(): string {
    return this.config.metadata.language;
  }

  private async fetchTmdb<T>(
    endpoint: string,
    params: Record<string, string> = {},
    timeoutMs: number = TMDB_REQUEST_TIMEOUT_MS,
  ): Promise<T> {
    const url = new URL(`https://api.themoviedb.org/3${endpoint}`);
    url.searchParams.set("api_key", this.apiKey);
    url.searchParams.set("language", this.language);
    for (const [k, v] of Object.entries(params)) {
      url.searchParams.set(k, v);
    }

    const res = await fetch(url.toString(), {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      throw new Error(`TMDB API error: ${res.status} ${res.statusText}`);
    }
    return res.json() as Promise<T>;
  }

  async searchMovie(title: string, year?: number): Promise<{
    match: TmdbMovieDetails | null;
    confidence: number;
  }> {
    if (!this.apiKey || this.apiKey === "YOUR_KEY_HERE" || this.apiKey.trim() === "") {
      return { match: null, confidence: 0 };
    }

    return this.queue.add(async () => {
      const data = await this.fetchTmdb<{ results: TmdbSearchMovie[] }>(
        "/search/movie",
        { query: title, ...(year ? { year: String(year) } : {}) },
      );

      const titleLower = title.toLowerCase();
      const candidates = (data.results ?? []).filter(
        (item) => year == null || yearFromDate(item.release_date) === year,
      );
      const best = candidates.find((item) =>
        item.title.toLowerCase() === titleLower || item.original_title?.toLowerCase() === titleLower,
      ) ?? candidates[0];
      if (!best) return { match: null, confidence: 0 };

      let confidence = 0.7;
      if (best.title.toLowerCase() === titleLower) confidence += 0.2;
      else if (best.title.toLowerCase().includes(titleLower)) confidence += 0.1;
      if (year != null) confidence += 0.1;

      const details = await this.fetchTmdb<TmdbMovieDetails>(`/movie/${best.id}`, {
        append_to_response: "release_dates,external_ids",
      });
      const detailsYear = yearFromDate(details.release_date);
      if (year != null && detailsYear != null && detailsYear !== year) {
        return { match: null, confidence: 0 };
      }
      return { match: details, confidence: Math.min(confidence, 1) };
    }) as Promise<{ match: TmdbMovieDetails | null; confidence: number }>;
  }

  async searchTv(showName: string, year?: number): Promise<{
    match: TmdbTvDetails | null;
    confidence: number;
  }> {
    if (!this.apiKey || this.apiKey === "YOUR_KEY_HERE" || this.apiKey.trim() === "") {
      return { match: null, confidence: 0 };
    }

    return this.queue.add(async () => {
      const data = await this.fetchTmdb<{ results: TmdbSearchTv[] }>(
        "/search/tv",
        { query: showName, ...(year != null ? { first_air_date_year: String(year) } : {}) },
      );

      const nameLower = showName.toLowerCase();
      const candidates = (data.results ?? []).filter(
        (item) => year == null || yearFromDate(item.first_air_date) === year,
      );
      const best = candidates.find((item) =>
        item.name.toLowerCase() === nameLower || item.original_name?.toLowerCase() === nameLower,
      ) ?? candidates[0];
      if (!best) return { match: null, confidence: 0 };

      let confidence = 0.7;
      if (best.name.toLowerCase() === nameLower) confidence += 0.25;
      else if (best.name.toLowerCase().includes(nameLower)) confidence += 0.1;
      if (year != null) confidence += 0.1;

      const details = await this.fetchTmdb<TmdbTvDetails>(`/tv/${best.id}`, {
        append_to_response: "content_ratings,external_ids",
      });
      const detailsYear = yearFromDate(details.first_air_date);
      if (year != null && detailsYear != null && detailsYear !== year) {
        return { match: null, confidence: 0 };
      }
      return { match: details, confidence: Math.min(confidence, 1) };
    }) as Promise<{ match: TmdbTvDetails | null; confidence: number }>;
  }

  async getTvdbId(tmdbId: number): Promise<number | null> {
    if (!this.apiKey || this.apiKey === "YOUR_KEY_HERE") return null;

    return this.queue.add(async () => {
      try {
        const data = await this.fetchTmdb<{ tvdb_id?: number | null }>(
          `/tv/${tmdbId}/external_ids`,
          {},
          5000,
        );
        return data.tvdb_id ?? null;
      } catch {
        return null;
      }
    }) as Promise<number | null>;
  }

  async getMovieDetails(tmdbId: number): Promise<TmdbMovieDetails | null> {
    if (!this.isConfigured()) return null;
    return this.queue.add(async () => {
      try {
        return await this.fetchTmdb<TmdbMovieDetails>(`/movie/${tmdbId}`, {
          append_to_response: "release_dates,external_ids",
        });
      } catch {
        return null;
      }
    }) as Promise<TmdbMovieDetails | null>;
  }

  async getTvDetails(tmdbId: number): Promise<TmdbTvDetails | null> {
    if (!this.isConfigured()) return null;
    return this.queue.add(async () => {
      try {
        return await this.fetchTmdb<TmdbTvDetails>(`/tv/${tmdbId}`, {
          append_to_response: "content_ratings,external_ids",
        });
      } catch {
        return null;
      }
    }) as Promise<TmdbTvDetails | null>;
  }

  /**
   * Search TMDB for rematch candidates. Accepts a title (+ optional year)
   * or an IMDb id / URL (tt0094715).
   */
  async searchCandidates(options: {
    query: string;
    year?: number;
    type: "movie" | "tv";
    limit?: number;
  }): Promise<MetadataSearchCandidate[]> {
    if (!this.isConfigured()) return [];

    const limit = Math.min(Math.max(options.limit ?? 8, 1), 20);
    const imdbId = parseImdbId(options.query);

    if (imdbId) {
      const found = await this.findByImdbId(imdbId, options.type);
      return found ? [found] : [];
    }

    const query = options.query.trim();
    if (query.length < 1) return [];

    return this.queue.add(async () => {
      if (options.type === "movie") {
        const data = await this.fetchTmdb<{ results: TmdbSearchMovie[] }>(
          "/search/movie",
          {
            query,
            ...(options.year ? { year: String(options.year) } : {}),
          },
        );
        const top = (data.results ?? []).slice(0, limit);
        return Promise.all(
          top.map(async (item) => {
            const imdb = await this.fetchImdbId("movie", item.id);
            return {
              tmdbId: item.id,
              title: item.title,
              year: yearFromDate(item.release_date),
              overview: item.overview ?? null,
              posterPath: item.poster_path ?? null,
              imdbId: imdb,
              type: "movie" as const,
            };
          }),
        );
      }

      const data = await this.fetchTmdb<{ results: TmdbSearchTv[] }>(
        "/search/tv",
        { query },
      );
      const top = (data.results ?? []).slice(0, limit);
      return Promise.all(
        top.map(async (item) => {
          const imdb = await this.fetchImdbId("tv", item.id);
          return {
            tmdbId: item.id,
            title: item.name,
            year: yearFromDate(item.first_air_date),
            overview: item.overview ?? null,
            posterPath: item.poster_path ?? null,
            imdbId: imdb,
            type: "tv" as const,
          };
        }),
      );
    }) as Promise<MetadataSearchCandidate[]>;
  }

  private async fetchImdbId(
    type: "movie" | "tv",
    tmdbId: number,
  ): Promise<string | null> {
    try {
      const data = await this.fetchTmdb<{ imdb_id?: string | null }>(
        `/${type}/${tmdbId}/external_ids`,
      );
      return normalizeImdbId(data.imdb_id);
    } catch {
      return null;
    }
  }

  private async findByImdbId(
    imdbId: string,
    preferredType: "movie" | "tv",
  ): Promise<MetadataSearchCandidate | null> {
    return this.queue.add(async () => {
      try {
        const data = await this.fetchTmdb<{
          movie_results?: TmdbSearchMovie[];
          tv_results?: TmdbSearchTv[];
        }>(`/find/${imdbId}`, { external_source: "imdb_id" });

        if (preferredType === "movie" && data.movie_results?.[0]) {
          const item = data.movie_results[0];
          return {
            tmdbId: item.id,
            title: item.title,
            year: yearFromDate(item.release_date),
            overview: item.overview ?? null,
            posterPath: item.poster_path ?? null,
            imdbId,
            type: "movie",
          };
        }
        if (preferredType === "tv" && data.tv_results?.[0]) {
          const item = data.tv_results[0];
          return {
            tmdbId: item.id,
            title: item.name,
            year: yearFromDate(item.first_air_date),
            overview: item.overview ?? null,
            posterPath: item.poster_path ?? null,
            imdbId,
            type: "tv",
          };
        }
        // Fall through to the other media type if preferred is empty.
        if (data.movie_results?.[0]) {
          const item = data.movie_results[0];
          return {
            tmdbId: item.id,
            title: item.title,
            year: yearFromDate(item.release_date),
            overview: item.overview ?? null,
            posterPath: item.poster_path ?? null,
            imdbId,
            type: "movie",
          };
        }
        if (data.tv_results?.[0]) {
          const item = data.tv_results[0];
          return {
            tmdbId: item.id,
            title: item.name,
            year: yearFromDate(item.first_air_date),
            overview: item.overview ?? null,
            posterPath: item.poster_path ?? null,
            imdbId,
            type: "tv",
          };
        }
        return null;
      } catch {
        return null;
      }
    }) as Promise<MetadataSearchCandidate | null>;
  }

  async getTvSeason(tmdbId: number, seasonNumber: number): Promise<TmdbSeasonDetails | null> {
    if (!this.apiKey || this.apiKey === "YOUR_KEY_HERE") return null;

    const key = `${this.language}:${tmdbId}:${seasonNumber}`;
    const cached = this.tvSeasonCache.get(key);
    if (cached) {
      // Refresh recency without changing the in-flight promise.
      this.tvSeasonCache.delete(key);
      this.tvSeasonCache.set(key, cached);
      return cached;
    }

    const pending = (
      this.queue.add(async () => {
        try {
          return await this.fetchTmdb<TmdbSeasonDetails>(
            `/tv/${tmdbId}/season/${seasonNumber}`,
          );
        } catch {
          return null;
        }
      }) as Promise<TmdbSeasonDetails | null>
    ).then(
      (season) => {
        if (!season) this.tvSeasonCache.delete(key);
        return season;
      },
      (err: unknown) => {
        this.tvSeasonCache.delete(key);
        throw err;
      },
    );

    this.tvSeasonCache.delete(key);
    while (this.tvSeasonCache.size >= MAX_TV_SEASON_CACHE_ENTRIES) {
      const oldest = this.tvSeasonCache.keys().next().value;
      if (oldest === undefined) break;
      this.tvSeasonCache.delete(oldest);
    }
    this.tvSeasonCache.set(key, pending);
    return pending;
  }

  async cacheImage(
    imagePath: string | null | undefined,
    size: string = TMDB_POSTER_SIZE,
  ): Promise<string | null> {
    if (!imagePath || !/^[A-Za-z0-9_./-]+$/.test(imagePath)) return null;
    if (!/^(?:w\d+|original)$/.test(size) || imagePath.includes("..")) return null;

    const filename = `${size}${imagePath.replace(/\//g, "_")}`;
    if (path.basename(filename) !== filename) return null;
    const localPath = path.join(this.imageCacheDir, filename);
    const publicPath = `/api/images/${filename}`;

    if (await fs.promises.access(localPath).then(() => true, () => false)) {
      return publicPath;
    }

    const inFlight = this.imageInFlight ??= new Map<string, Promise<string | null>>();
    const pending = inFlight.get(filename);
    if (pending) return pending;

    const task = (async (): Promise<string | null> => {
      const url = `${TMDB_IMAGE_BASE}/${size}${imagePath}`;
      try {
        const res = await fetch(url, {
          redirect: "error",
          signal: AbortSignal.timeout(size === "original" ? 8_000 : 12_000),
        });
        if (!res.ok || !res.body) {
          await res.body?.cancel().catch(() => {});
          return null;
        }

        const buffer = await readResponseBytesLimited(res, MAX_CACHED_IMAGE_BYTES);
        if (buffer.length === 0) return null;
        await fs.promises.mkdir(this.imageCacheDir, { recursive: true });
        const temporary = `${localPath}.${process.pid}.${randomUUID()}.tmp`;
        try {
          await fs.promises.writeFile(temporary, buffer);
          await fs.promises.rename(temporary, localPath);
        } finally {
          await fs.promises.rm(temporary, { force: true }).catch(() => {});
        }
        return `/api/images/${filename}`;
      } catch {
        return null;
      }
    })().finally(() => {
      if (inFlight.get(filename) === task) {
        inFlight.delete(filename);
      }
    });
    inFlight.set(filename, task);
    return task;
  }

  async cachePoster(imagePath?: string | null): Promise<string | null> {
    return this.cacheImage(imagePath, TMDB_POSTER_SIZE);
  }

  async cacheBackdrop(imagePath?: string | null): Promise<string | null> {
    return this.cacheImage(imagePath, TMDB_BACKDROP_SIZE);
  }

  /** Resolve the full source for large hero artwork, with HD and cached fallbacks. */
  async resolveHdImageFilename(filename: string, preferOriginal = false): Promise<string> {
    const parsed = parseCachedImageFilename(filename);
    if (!parsed || parsed.size === "original") return filename;
    if (path.basename(filename) !== filename) return filename;
    if (preferOriginal) {
      const originalPath = await this.cacheImage(parsed.imagePath, "original");
      if (originalPath) return originalPath.replace(/^\/api\/images\//, "");
    }

    const targetSize = hdImageSizeForCached(parsed.size);
    if (!targetSize || targetSize === parsed.size) return filename;

    const hdPath = await this.cacheImage(parsed.imagePath, targetSize);
    if (!hdPath) return filename;

    return hdPath.replace(/^\/api\/images\//, "");
  }

  isConfigured(): boolean {
    const key = this.apiKey?.trim();
    return Boolean(key && key !== "YOUR_KEY_HERE");
  }
}

export type { TmdbMovieDetails, TmdbTvDetails, TmdbSeasonDetails };
