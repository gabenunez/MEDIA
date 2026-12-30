import path from "node:path";
import { eq } from "drizzle-orm";
import { parseEpisodeFilename } from "@media-app/shared";
import type { DatabaseInstance } from "../db/index.js";
import { mediaItems, tvEpisodes, tvSeasons } from "../db/schema.js";

export interface TmdbEpisodeMetadataCandidate {
  episode_number: number;
  name?: string | null;
  overview?: string | null;
  still_path?: string | null;
  air_date?: string | null;
}

export interface StoredEpisodeMetadataSource {
  id: number;
  seasonId: number;
  title: string | null;
  overview?: string | null;
  stillPath?: string | null;
  filePath: string;
}

export interface AlignedEpisodeMetadata {
  title: string | null;
  overview: string | null;
  stillPath: string | null;
}

const TITLE_STOP_WORDS = new Set([
  "a", "an", "and", "at", "for", "from", "in", "of", "on", "the", "to", "with",
]);

export function normalizeEpisodeTitle(value?: string | null): string {
  return (value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function episodeTitleFromFilePath(filePath: string): string | undefined {
  return parseEpisodeFilename(path.basename(filePath))?.episodeTitle;
}

function significantTokens(normalized: string): string[] {
  return normalized
    .split(" ")
    .filter((token) => token.length > 1 && !TITLE_STOP_WORDS.has(token));
}

function containsWords(haystack: string, needle: string): boolean {
  return ` ${haystack} `.includes(` ${needle} `);
}

/** 3 = exact, 2 = strong lexical match, 0 = conflicting or insufficient evidence. */
function titleMatchScore(filenameTitle: string, candidateTitle: string): number {
  if (!filenameTitle || !candidateTitle) return 0;
  if (filenameTitle === candidateTitle) return 3;
  const shorter = Math.min(filenameTitle.length, candidateTitle.length);
  if (shorter >= 4 && (
    containsWords(filenameTitle, candidateTitle) ||
    containsWords(candidateTitle, filenameTitle)
  )) {
    return 2;
  }

  const left = significantTokens(filenameTitle);
  const right = significantTokens(candidateTitle);
  if (left.length === 0 || right.length === 0) return 0;
  const rightSet = new Set(right);
  const overlap = left.filter((token) => rightSet.has(token)).length;
  return overlap >= 2 && overlap / Math.min(left.length, right.length) >= 0.75
    ? 2
    : 0;
}

export function episodeTitlesAgree(
  left?: string | null,
  right?: string | null,
): boolean {
  return titleMatchScore(
    normalizeEpisodeTitle(left),
    normalizeEpisodeTitle(right),
  ) >= 2;
}

/**
 * Align a TMDB season entry to the actual file. Release numbering can differ
 * from TMDB when a special or TV movie is inserted into the season, so a
 * filename title that strongly matches a different TMDB episode wins.
 * A conflicting numbered entry is never used just because the number matches.
 */
export function chooseTmdbEpisodeMetadata<T extends TmdbEpisodeMetadataCandidate>(
  episodes: readonly T[],
  episodeNumber: number,
  filenameEpisodeTitle?: string | null,
): T | undefined {
  if (episodes.length === 0) return undefined;
  const numbered = episodes.find((episode) => episode.episode_number === episodeNumber);
  const wanted = normalizeEpisodeTitle(filenameEpisodeTitle);
  if (!wanted) return numbered;

  let best: T | undefined;
  let bestScore = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const candidate of episodes) {
    const score = titleMatchScore(wanted, normalizeEpisodeTitle(candidate.name));
    if (score < 2) continue;
    const distance = Math.abs(candidate.episode_number - episodeNumber);
    if (
      score > bestScore ||
      (score === bestScore && distance < bestDistance) ||
      (score === bestScore && distance === bestDistance && candidate.episode_number === episodeNumber)
    ) {
      best = candidate;
      bestScore = score;
      bestDistance = distance;
    }
  }
  if (best) return best;

  // No title evidence anywhere. Keep the old number-based behavior only when
  // TMDB does not give us a contradicting title for this slot.
  if (numbered && !normalizeEpisodeTitle(numbered.name)) return numbered;
  return undefined;
}

/**
 * Correct already-stored metadata at read time. Older scans copied TMDB
 * episode N into local file N even when release numbering was shifted. A
 * stored row whose title matches the filename is a safe donor for the local
 * file with that title; otherwise keep the filename title and drop the
 * mismatched still.
 */
export function resolveStoredEpisodeMetadataByFile(
  episodes: readonly StoredEpisodeMetadataSource[],
): Map<number, AlignedEpisodeMetadata> {
  const donors = new Map<string, AlignedEpisodeMetadata>();
  for (const episode of episodes) {
    const titleKey = normalizeEpisodeTitle(episode.title);
    if (!titleKey) continue;
    const key = `${episode.seasonId}:${titleKey}`;
    const donor: AlignedEpisodeMetadata = {
      title: episode.title,
      overview: episode.overview ?? null,
      stillPath: episode.stillPath ?? null,
    };
    const existing = donors.get(key);
    if (!existing || (!existing.stillPath && donor.stillPath)) donors.set(key, donor);
  }

  const resolved = new Map<number, AlignedEpisodeMetadata>();
  for (const episode of episodes) {
    const stored: AlignedEpisodeMetadata = {
      title: episode.title,
      overview: episode.overview ?? null,
      stillPath: episode.stillPath ?? null,
    };
    const filenameTitle = episodeTitleFromFilePath(episode.filePath);
    const fileKey = normalizeEpisodeTitle(filenameTitle);
    if (!filenameTitle || !fileKey || episodeTitlesAgree(filenameTitle, episode.title)) {
      resolved.set(episode.id, stored);
      continue;
    }

    const donor = donors.get(`${episode.seasonId}:${fileKey}`);
    resolved.set(episode.id, donor
      ? { ...donor, title: donor.title ?? filenameTitle }
      : { title: filenameTitle, overview: null, stillPath: null });
  }
  return resolved;
}

/**
 * Persist metadata alignment for existing rows. Startup scans and manual
 * rescans run this locally so Home rows and stream metadata immediately stop
 * describing the next episode. It derives repairs from local donors and
 * filenames and never makes a TMDB request.
 */
export function reconcileStoredTvEpisodeMetadata(
  db: DatabaseInstance,
  libraryId?: number,
): number {
  const baseQuery = db
    .select({
      id: tvEpisodes.id,
      seasonId: tvEpisodes.seasonId,
      title: tvEpisodes.title,
      overview: tvEpisodes.overview,
      stillPath: tvEpisodes.stillPath,
      filePath: tvEpisodes.filePath,
    })
    .from(tvEpisodes)
    .innerJoin(tvSeasons, eq(tvEpisodes.seasonId, tvSeasons.id))
    .innerJoin(mediaItems, eq(tvSeasons.mediaItemId, mediaItems.id));
  const rows = libraryId == null
    ? baseQuery.all()
    : baseQuery.where(eq(mediaItems.libraryId, libraryId)).all();
  const resolved = resolveStoredEpisodeMetadataByFile(rows);
  let changed = 0;

  for (const row of rows) {
    const next = resolved.get(row.id);
    if (!next) continue;
    if (
      next.title === row.title &&
      next.overview === (row.overview ?? null) &&
      next.stillPath === (row.stillPath ?? null)
    ) {
      continue;
    }
    db.update(tvEpisodes)
      .set({
        title: next.title,
        overview: next.overview,
        stillPath: next.stillPath,
      })
      .where(eq(tvEpisodes.id, row.id))
      .run();
    changed++;
  }
  return changed;
}
