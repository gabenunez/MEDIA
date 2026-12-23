export const PROFILE_COOKIE = "media_profile";

export const PROFILE_AVATAR_COLORS = [
  "cyan",
  "amber",
  "lime",
  "violet",
  "rose",
  "sky",
] as const;

export type ProfileAvatarColor = (typeof PROFILE_AVATAR_COLORS)[number];

export const PROFILE_AVATAR_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
] as const;

export const PROFILE_AVATAR_MAX_BYTES = 5 * 1024 * 1024;

export const MOVIE_RATINGS = ["G", "PG", "PG-13", "R", "NC-17"] as const;
export const TV_RATINGS = ["TV-Y", "TV-Y7", "TV-G", "TV-PG", "TV-14", "TV-MA"] as const;

export type MovieRating = (typeof MOVIE_RATINGS)[number];
export type TvRating = (typeof TV_RATINGS)[number];
export type ContentRating = MovieRating | TvRating;

export function normalizeMovieRating(value: string | null | undefined): MovieRating | null {
  if (!value) return null;
  const normalized = value.trim().toUpperCase().replace(/\s+/g, "");
  if (normalized === "G") return "G";
  if (normalized === "PG") return "PG";
  if (normalized === "PG-13" || normalized === "PG13") return "PG-13";
  if (normalized === "R") return "R";
  if (normalized === "NC-17" || normalized === "NC17") return "NC-17";
  return null;
}

export function normalizeTvRating(value: string | null | undefined): TvRating | null {
  if (!value) return null;
  const normalized = value.trim().toUpperCase().replace(/\s+/g, "");
  if (normalized === "TV-Y" || normalized === "TVY") return "TV-Y";
  if (
    normalized === "TV-Y7" ||
    normalized === "TVY7" ||
    normalized === "TV-Y7-FV" ||
    normalized === "TVY7FV"
  ) {
    return "TV-Y7";
  }
  if (normalized === "TV-G" || normalized === "TVG") return "TV-G";
  if (normalized === "TV-PG" || normalized === "TVPG") return "TV-PG";
  if (normalized === "TV-14" || normalized === "TV14") return "TV-14";
  if (normalized === "TV-MA" || normalized === "TVMA") return "TV-MA";
  return null;
}

export function normalizeContentRating(
  type: "movie" | "tv",
  value: string | null | undefined,
): ContentRating | null {
  return type === "movie" ? normalizeMovieRating(value) : normalizeTvRating(value);
}

export function movieRatingRank(value: string | null | undefined): number {
  const normalized = normalizeMovieRating(value);
  return normalized ? MOVIE_RATINGS.indexOf(normalized) : -1;
}

export function tvRatingRank(value: string | null | undefined): number {
  const normalized = normalizeTvRating(value);
  return normalized ? TV_RATINGS.indexOf(normalized) : -1;
}

export function isMovieRatingAllowed(limit: string | null | undefined, rating: string | null | undefined): boolean {
  const normalizedLimit = normalizeMovieRating(limit);
  const normalizedRating = normalizeMovieRating(rating);
  if (!normalizedLimit || !normalizedRating) return false;
  return MOVIE_RATINGS.indexOf(normalizedRating) <= MOVIE_RATINGS.indexOf(normalizedLimit);
}

export function isTvRatingAllowed(limit: string | null | undefined, rating: string | null | undefined): boolean {
  const normalizedLimit = normalizeTvRating(limit);
  const normalizedRating = normalizeTvRating(rating);
  if (!normalizedLimit || !normalizedRating) return false;
  return TV_RATINGS.indexOf(normalizedRating) <= TV_RATINGS.indexOf(normalizedLimit);
}

export interface ProfileRatingRules {
  isChild: boolean;
  movieRatingLimit: string;
  tvRatingLimit: string;
  hideUnrated: boolean;
}

export function profileAllowsContentRating(
  profile: ProfileRatingRules,
  type: "movie" | "tv",
  contentRating: string | null | undefined,
): boolean {
  if (!profile.isChild) return true;
  const normalized = normalizeContentRating(type, contentRating);
  if (!normalized) return !profile.hideUnrated;
  return type === "movie"
    ? isMovieRatingAllowed(profile.movieRatingLimit, normalized)
    : isTvRatingAllowed(profile.tvRatingLimit, normalized);
}
