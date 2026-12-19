import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AppConfig } from "@media-app/shared";
import { runMigrations, type DatabaseInstance } from "../db/index.js";
import { libraries, mediaItems, movieFiles } from "../db/schema.js";
import { SubtitleService, subtitleToTrack } from "./subtitles.js";

const ASS = `[Script Info]
ScriptType: v4.00+

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, Bold, Italic, Alignment
Style: Default,Arial,48,&H00FFFFFF,-1,0,2

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,{\\i1}Styled line
`;

describe("subtitle formats and bitmap discovery", () => {
  let dir: string;
  let db: DatabaseInstance;
  let sqlite: ReturnType<typeof runMigrations>["sqlite"];
  let service: SubtitleService;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-subs-"));
    const migrated = runMigrations(
      ":memory:",
      fileURLToPath(new URL("../../drizzle", import.meta.url)),
    );
    db = migrated.db;
    sqlite = migrated.sqlite;
    db.insert(libraries).values({
      id: 1,
      name: "Movies",
      path: dir,
      type: "movies",
    }).run();
    db.insert(mediaItems).values({
      id: 1,
      libraryId: 1,
      title: "Example",
      type: "movie",
    }).run();
    db.insert(movieFiles).values({
      id: 1,
      mediaItemId: 1,
      filePath: path.join(dir, "Example.mkv"),
    }).run();
    service = new SubtitleService(db, { data_dir: dir } as AppConfig);
  });

  afterEach(() => {
    sqlite.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("discovers styled ASS, external Sup/VobSub bitmaps, and embedded bitmaps", async () => {
    fs.writeFileSync(path.join(dir, "Example.en.ass"), ASS);
    fs.writeFileSync(path.join(dir, "Example.sup"), "pgs");
    fs.writeFileSync(path.join(dir, "Example.en.idx"), "idx");
    fs.writeFileSync(path.join(dir, "Example.en.sub"), "sub");
    const cache = path.join(dir, "cache", "subtitles");
    fs.writeFileSync(
      path.join(cache, "movie_1_sub_2.subrip.vtt"),
      "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nEmbedded text\n",
    );

    await service.discoverForMovieFile(1, path.join(dir, "Example.mkv"), {
      durationMs: 30_000,
      audioTracks: [],
      dynamicRange: { dolbyVision: false, dolbyVisionProfile: null, hdr10: false, hlg: false },
      subtitleStreams: [
        { index: 2, language: "eng", codec: "subrip", title: "English" },
        { index: 3, language: "fra", codec: "hdmv_pgs_subtitle", title: "French PGS" },
      ],
    });

    const tracks = await service.listForMovieFile(1);
    expect(tracks).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: "external", codec: "ass", kind: "text", styled: true }),
      expect.objectContaining({ source: "external", codec: "idx", kind: "bitmap" }),
      expect.objectContaining({ source: "external", codec: "sup", kind: "bitmap" }),
      expect.objectContaining({
        source: "embedded",
        codec: "hdmv_pgs_subtitle",
        kind: "bitmap",
        streamIndex: 3,
      }),
      expect.objectContaining({
        source: "embedded",
        codec: "subrip",
        kind: "text",
        streamIndex: 2,
      }),
    ]));
    const externalFiles = tracks.filter((track) => track.source === "external");
    expect(externalFiles.some((track) => track.label === "Example.en.sub")).toBe(false);
  });

  it("serves external ASS as styled WebVTT while rejecting bitmap VTT reads", async () => {
    fs.writeFileSync(path.join(dir, "Example.en.ass"), ASS);
    fs.writeFileSync(path.join(dir, "Example.sup"), "pgs");
    await service.discoverForMovieFile(1, path.join(dir, "Example.mkv"), {
      durationMs: 30_000,
      audioTracks: [],
      dynamicRange: { dolbyVision: false, dolbyVisionProfile: null, hdr10: false, hlg: false },
      subtitleStreams: [],
    });
    const rows = await db.query.subtitles.findMany();
    const ass = rows.find((row) => row.pathOrIndex.endsWith(".ass"))!;
    const sup = rows.find((row) => row.pathOrIndex.endsWith(".sup"))!;

    await expect(service.getSubtitleContent(ass)).resolves.toContain(
      "::cue(.ass-style-0)",
    );
    await expect(service.getSubtitleContent(sup)).rejects.toThrow(/bitmap/i);
    expect(subtitleToTrack(sup)).toMatchObject({ kind: "bitmap", codec: "sup" });
  });
});
