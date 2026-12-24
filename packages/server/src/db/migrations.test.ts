import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { runMigrations } from "./index.js";
import {
  movieFiles,
  playbackMarkers,
  tvEpisodes,
} from "./schema.js";

const migrations = fileURLToPath(new URL("../../drizzle", import.meta.url));
const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("IntroDB pass migration", () => {
  it("keeps completed local marker results valid while adding the IntroDB pass", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-migration-"));
    tempDirs.push(dir);
    const dbPath = path.join(dir, "media.db");
    const legacy = path.join(dir, "drizzle-v19");
    fs.mkdirSync(path.join(legacy, "meta"), { recursive: true });
    const journal = JSON.parse(
      fs.readFileSync(path.join(migrations, "meta", "_journal.json"), "utf8"),
    ) as { entries: Array<{ idx: number; tag: string }> };
    const legacyEntries = journal.entries.filter((entry) => entry.idx <= 19);
    for (const entry of legacyEntries) {
      fs.copyFileSync(
        path.join(migrations, `${entry.tag}.sql`),
        path.join(legacy, `${entry.tag}.sql`),
      );
    }
    fs.writeFileSync(
      path.join(legacy, "meta", "_journal.json"),
      JSON.stringify({ ...journal, entries: legacyEntries }),
    );

    const before = runMigrations(dbPath, legacy);
    before.sqlite.exec(`
      INSERT INTO libraries (id, name, type, path, created_at)
      VALUES (1, 'Media', 'movies', '/media', 0);
      INSERT INTO media_items (id, library_id, title, type, created_at, updated_at)
      VALUES (1, 1, 'Test', 'movie', 0, 0);
      INSERT INTO movie_files
        (id, media_item_id, file_path, file_mtime_ms, markers_analyzed_mtime_ms, markers_analyzer_version, created_at)
      VALUES (1, 1, '/media/movie.mkv', 100, 100, 2, 0);
      INSERT INTO tv_seasons (id, media_item_id, season_number)
      VALUES (1, 1, 1);
      INSERT INTO tv_episodes
        (id, season_id, episode_number, file_path, file_mtime_ms,
         markers_analyzed_mtime_ms, markers_analyzer_version,
         markers_intro_analyzed_mtime_ms, markers_intro_analyzer_version, created_at)
      VALUES (1, 1, 1, '/media/episode.mkv', 200, 200, 2, 200, 3, 0);
      INSERT INTO playback_markers
        (file_type, file_id, kind, start_ms, end_ms, skip_to_ms, confidence, source,
         algorithm_version, created_at, updated_at)
      VALUES
        ('movie', 1, 'credits', 500, 700, 700, 0.9, 'hybrid', 2, 0, 0),
        ('episode', 1, 'intro', 10, 40, 40, 0.9, 'hybrid', 3, 0, 0);
    `);
    before.sqlite.close();

    const after = runMigrations(dbPath, migrations);
    try {
      expect(after.db.select().from(movieFiles).get()).toMatchObject({
        markersAnalyzerVersion: 3,
        markersIntroDbAnalyzerVersion: null,
      });
      expect(after.db.select().from(tvEpisodes).get()).toMatchObject({
        markersAnalyzerVersion: 3,
        markersIntroAnalyzerVersion: 4,
        markersIntroDbAnalyzerVersion: null,
      });
      expect(after.db.select().from(playbackMarkers).all()).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ kind: "credits", algorithmVersion: 3 }),
          expect.objectContaining({ kind: "intro", algorithmVersion: 4 }),
        ]),
      );
    } finally {
      after.sqlite.close();
    }
  });
});
