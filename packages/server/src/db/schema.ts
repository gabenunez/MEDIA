import {
  sqliteTable,
  text,
  integer,
  real,
  index,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

export const profiles = sqliteTable("profiles", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  avatarColor: text("avatar_color").notNull().default("cyan"),
  avatarPath: text("avatar_path"),
  isChild: integer("is_child", { mode: "boolean" }).notNull().default(false),
  movieRatingLimit: text("movie_rating_limit").notNull().default("NC-17"),
  tvRatingLimit: text("tv_rating_limit").notNull().default("TV-MA"),
  hideUnrated: integer("hide_unrated", { mode: "boolean" }).notNull().default(false),
  pinHash: text("pin_hash"),
  /** False only for the seeded fallback profile until a user sets one up. */
  isConfigured: integer("is_configured", { mode: "boolean" }).notNull().default(true),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const libraries = sqliteTable("libraries", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  type: text("type", { enum: ["movies", "tv"] }).notNull(),
  path: text("path").notNull().unique(),
  lastScannedAt: integer("last_scanned_at", { mode: "timestamp" }),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const mediaItems = sqliteTable(
  "media_items",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    libraryId: integer("library_id")
      .notNull()
      .references(() => libraries.id, { onDelete: "cascade" }),
    tmdbId: integer("tmdb_id"),
    /** IMDb id with tt prefix when known (e.g. tt0094715). */
    imdbId: text("imdb_id"),
    /** When TMDB was last checked to populate a missing IMDb id. */
    imdbIdCheckedAt: integer("imdb_id_checked_at", { mode: "timestamp" }),
    title: text("title").notNull(),
    originalTitle: text("original_title"),
    overview: text("overview"),
    year: integer("year"),
    posterPath: text("poster_path"),
    backdropPath: text("backdrop_path"),
    themePath: text("theme_path"),
    /** When we last attempted theme discovery (used to stop re-fetching a
     * missing theme on every request). Null means never checked. */
    themeCheckedAt: integer("theme_checked_at", { mode: "timestamp" }),
    type: text("type", { enum: ["movie", "tv"] }).notNull(),
    genres: text("genres"),
    rating: real("rating"),
    /** Normalized movie/TV maturity rating (for example PG-13 or TV-PG). */
    contentRating: text("content_rating"),
    /** When the TMDB maturity rating lookup last completed. Null means never checked. */
    contentRatingCheckedAt: integer("content_rating_checked_at", { mode: "timestamp" }),
    matchConfidence: real("match_confidence"),
    needsMatch: integer("needs_match", { mode: "boolean" }).default(false),
    watchedAt: integer("watched_at", { mode: "timestamp" }),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    recentlyAddedAt: integer("recently_added_at", { mode: "timestamp_ms" }),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    libraryIdIdx: index("media_items_library_id_idx").on(table.libraryId),
    createdAtIdx: index("media_items_created_at_idx").on(table.createdAt),
    recentlyAddedAtIdx: index("media_items_recently_added_at_idx").on(
      sql`coalesce(${table.recentlyAddedAt}, ${table.createdAt} * 1000)`,
      table.id,
    ),
    updatedAtIdx: index("media_items_updated_at_idx").on(table.updatedAt),
    libraryUpdatedIdx: index("media_items_library_updated_idx").on(
      table.libraryId,
      table.updatedAt,
    ),
    libraryTypeTitleIdx: index("media_items_library_type_title_idx").on(
      table.libraryId,
      table.type,
      table.title,
    ),
    libraryTypeRatingIdx: index("media_items_library_type_rating_idx").on(
      table.libraryId,
      table.type,
      table.rating,
    ),
    tmdbIdIdx: index("media_items_tmdb_id_idx").on(table.tmdbId),
  }),
);

export const tvSeasons = sqliteTable(
  "tv_seasons",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    mediaItemId: integer("media_item_id")
      .notNull()
      .references(() => mediaItems.id, { onDelete: "cascade" }),
    seasonNumber: integer("season_number").notNull(),
    name: text("name"),
    overview: text("overview"),
    posterPath: text("poster_path"),
    airDate: text("air_date"),
  },
  (table) => ({
    mediaItemIdIdx: index("tv_seasons_media_item_id_idx").on(table.mediaItemId),
    mediaItemSeasonUnique: uniqueIndex("tv_seasons_media_item_season_unique").on(
      table.mediaItemId,
      table.seasonNumber,
    ),
  }),
);

export const tvEpisodes = sqliteTable(
  "tv_episodes",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    seasonId: integer("season_id")
      .notNull()
      .references(() => tvSeasons.id, { onDelete: "cascade" }),
    episodeNumber: integer("episode_number").notNull(),
    title: text("title"),
    overview: text("overview"),
    filePath: text("file_path").notNull().unique(),
    durationMs: integer("duration_ms"),
    fileSize: integer("file_size"),
    fileMtimeMs: integer("file_mtime_ms"),
    videoCodec: text("video_codec"),
    audioCodec: text("audio_codec"),
    width: integer("width"),
    height: integer("height"),
    stillPath: text("still_path"),
    markersAnalyzedMtimeMs: integer("markers_analyzed_mtime_ms"),
    markersAnalyzerVersion: integer("markers_analyzer_version"),
    markersIntroDbAnalyzedMtimeMs: integer("markers_introdb_analyzed_mtime_ms"),
    markersIntroDbAnalyzerVersion: integer("markers_introdb_analyzer_version"),
    markersIntroAnalyzedMtimeMs: integer("markers_intro_analyzed_mtime_ms"),
    markersIntroAnalyzerVersion: integer("markers_intro_analyzer_version"),
    airDate: text("air_date"),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    seasonIdIdx: index("tv_episodes_season_id_idx").on(table.seasonId),
    seasonEpisodeIdx: index("tv_episodes_season_episode_idx").on(
      table.seasonId,
      table.episodeNumber,
    ),
  }),
);

export const movieFiles = sqliteTable(
  "movie_files",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    mediaItemId: integer("media_item_id")
      .notNull()
      .references(() => mediaItems.id, { onDelete: "cascade" }),
    filePath: text("file_path").notNull().unique(),
    durationMs: integer("duration_ms"),
    fileSize: integer("file_size"),
    fileMtimeMs: integer("file_mtime_ms"),
    videoCodec: text("video_codec"),
    audioCodec: text("audio_codec"),
    width: integer("width"),
    height: integer("height"),
    markersAnalyzedMtimeMs: integer("markers_analyzed_mtime_ms"),
    markersAnalyzerVersion: integer("markers_analyzer_version"),
    markersIntroDbAnalyzedMtimeMs: integer("markers_introdb_analyzed_mtime_ms"),
    markersIntroDbAnalyzerVersion: integer("markers_introdb_analyzer_version"),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    mediaItemIdIdx: index("movie_files_media_item_id_idx").on(table.mediaItemId),
  }),
);

export const playbackMarkers = sqliteTable(
  "playback_markers",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    fileType: text("file_type", { enum: ["movie", "episode"] }).notNull(),
    fileId: integer("file_id").notNull(),
    kind: text("kind", { enum: ["intro", "credits"] }).notNull(),
    startMs: integer("start_ms").notNull(),
    endMs: integer("end_ms").notNull(),
    skipToMs: integer("skip_to_ms").notNull(),
    confidence: real("confidence").notNull(),
    source: text("source", { enum: ["chapters", "hybrid", "introdb", "manual"] }).notNull(),
    algorithmVersion: integer("algorithm_version").notNull(),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    fileKindUnique: uniqueIndex("playback_markers_file_kind_unique").on(
      table.fileType,
      table.fileId,
      table.kind,
    ),
    fileIdx: index("playback_markers_file_idx").on(table.fileType, table.fileId),
  }),
);

export const subtitles = sqliteTable(
  "subtitles",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    movieFileId: integer("movie_file_id").references(() => movieFiles.id, {
      onDelete: "cascade",
    }),
    episodeId: integer("episode_id").references(() => tvEpisodes.id, {
      onDelete: "cascade",
    }),
    language: text("language").notNull().default("und"),
    label: text("label"),
    source: text("source", {
      enum: ["external", "embedded", "opensubtitles", "wyzie"],
    }).notNull(),
    pathOrIndex: text("path_or_index").notNull(),
    isDefault: integer("is_default", { mode: "boolean" }).default(false),
  },
  (table) => ({
    movieFileIdIdx: index("subtitles_movie_file_id_idx").on(table.movieFileId),
    episodeIdIdx: index("subtitles_episode_id_idx").on(table.episodeId),
  }),
);

export const watchProgress = sqliteTable(
  "watch_progress",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    profileId: integer("profile_id")
      .notNull()
      .default(1)
      .references(() => profiles.id, { onDelete: "cascade" }),
    itemType: text("item_type", { enum: ["movie", "episode"] }).notNull(),
    itemId: integer("item_id").notNull(),
    positionMs: integer("position_ms").notNull().default(0),
    durationMs: integer("duration_ms"),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    updatedAtIdx: index("watch_progress_updated_at_idx").on(table.updatedAt),
    itemLookupIdx: index("watch_progress_item_lookup_idx").on(
      table.itemType,
      table.itemId,
    ),
    profileUpdatedIdx: index("watch_progress_profile_updated_idx").on(
      table.profileId,
      table.updatedAt,
    ),
    profileItemLookupIdx: index("watch_progress_profile_item_lookup_idx").on(
      table.profileId,
      table.itemType,
      table.itemId,
    ),
  }),
);

export const tvSessions = sqliteTable("tv_sessions", {
  tokenHash: text("token_hash").primaryKey().notNull(),
  legacyExpiresAt: integer("legacy_expires_at"),
  revoked: integer("revoked", { mode: "boolean" }).notNull().default(false),
});

export const favorites = sqliteTable(
  "favorites",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    profileId: integer("profile_id")
      .notNull()
      .default(1)
      .references(() => profiles.id, { onDelete: "cascade" }),
    mediaItemId: integer("media_item_id")
      .notNull()
      .references(() => mediaItems.id, { onDelete: "cascade" }),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    createdAtIdx: index("favorites_created_at_idx").on(table.createdAt),
    profileMediaUnique: uniqueIndex("favorites_profile_media_unique").on(
      table.profileId,
      table.mediaItemId,
    ),
    profileCreatedIdx: index("favorites_profile_created_idx").on(
      table.profileId,
      table.createdAt,
    ),
  }),
);

export const profileTitleExclusions = sqliteTable(
  "profile_title_exclusions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    profileId: integer("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    mediaItemId: integer("media_item_id")
      .notNull()
      .references(() => mediaItems.id, { onDelete: "cascade" }),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    profileMediaUnique: uniqueIndex("profile_title_exclusions_profile_media_unique").on(
      table.profileId,
      table.mediaItemId,
    ),
    profileIdx: index("profile_title_exclusions_profile_idx").on(table.profileId),
  }),
);

export const profileWatchedItems = sqliteTable(
  "profile_watched_items",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    profileId: integer("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    mediaItemId: integer("media_item_id")
      .notNull()
      .references(() => mediaItems.id, { onDelete: "cascade" }),
    watchedAt: integer("watched_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    profileMediaUnique: uniqueIndex("profile_watched_items_profile_media_unique").on(
      table.profileId,
      table.mediaItemId,
    ),
    profileIdx: index("profile_watched_items_profile_idx").on(table.profileId),
  }),
);

export const libraryDecks = sqliteTable("library_decks", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  paths: text("paths").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const scanJobs = sqliteTable("scan_jobs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  libraryId: integer("library_id")
    .notNull()
    .references(() => libraries.id, { onDelete: "cascade" }),
  status: text("status", {
    enum: ["pending", "running", "completed", "failed"],
  })
    .notNull()
    .default("pending"),
  progress: integer("progress").notNull().default(0),
  message: text("message"),
  startedAt: integer("started_at", { mode: "timestamp" }),
  completedAt: integer("completed_at", { mode: "timestamp" }),
});

export type Profile = typeof profiles.$inferSelect;
export type ProfileTitleExclusion = typeof profileTitleExclusions.$inferSelect;
export type ProfileWatchedItem = typeof profileWatchedItems.$inferSelect;
export type Library = typeof libraries.$inferSelect;
export type MediaItem = typeof mediaItems.$inferSelect;
export type TvSeason = typeof tvSeasons.$inferSelect;
export type TvEpisode = typeof tvEpisodes.$inferSelect;
export type MovieFile = typeof movieFiles.$inferSelect;
export type Subtitle = typeof subtitles.$inferSelect;
export type WatchProgress = typeof watchProgress.$inferSelect;
export type PlaybackMarkerRow = typeof playbackMarkers.$inferSelect;
export type Favorite = typeof favorites.$inferSelect;
export type ScanJob = typeof scanJobs.$inferSelect;
export type LibraryDeck = typeof libraryDecks.$inferSelect;
