import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Fastify, { type FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppConfig } from "@media-app/shared";
import type { ConfigManager } from "../config.js";
import { runMigrations, type DatabaseInstance } from "../db/index.js";
import { libraries, mediaItems, movieFiles, profiles } from "../db/schema.js";
import { SubtitleService } from "../services/subtitles.js";
import { subtitleSearchRoutes } from "./subtitles-search.js";

vi.mock("../utils/safe-external-url.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../utils/safe-external-url.js")>();
  return {
    ...actual,
    fetchPublicHttps: vi.fn(async (
      input: string,
      options: { headers?: Record<string, string>; maxBytes: number },
    ) => {
      const response = await fetch(input, { headers: options.headers });
      return {
        status: response.status,
        ok: response.ok,
        body: Buffer.from(await response.arrayBuffer()),
      };
    }),
  };
});

const RELEASE = "The.Martian.2015.1080p.WEB-DL.DDP5.1.H.264-FLAME";

function openSubtitlesResponse(results: Array<{
  id: string;
  fileId: number;
  release: string;
  fileName: string;
  downloadCount: number;
  fps?: number;
  language?: string;
}>) {
  return new Response(JSON.stringify({
    data: results.map((result) => ({
      id: result.id,
      attributes: {
        language: result.language ?? "en",
        release: result.release,
        download_count: result.downloadCount,
        hearing_impaired: false,
        fps: result.fps,
        files: [{ file_id: result.fileId, file_name: result.fileName }],
      },
    })),
  }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

describe("subtitle search matching", () => {
  let app: FastifyInstance;
  let db: DatabaseInstance;
  let sqlite: ReturnType<typeof runMigrations>["sqlite"];
  let dir: string;
  let config: AppConfig;

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-subtitle-ranking-"));
    const migrated = runMigrations(
      ":memory:",
      fileURLToPath(new URL("../../drizzle", import.meta.url)),
    );
    db = migrated.db;
    sqlite = migrated.sqlite;
    db.update(profiles).set({ isConfigured: true, name: "Owner" })
      .where(eq(profiles.id, 1)).run();
    db.insert(libraries).values({ id: 1, name: "Movies", path: dir, type: "movies" }).run();
    db.insert(mediaItems).values({
      id: 1,
      libraryId: 1,
      type: "movie",
      title: "The Martian",
      tmdbId: 286217,
      year: 2015,
      contentRating: "PG-13",
    }).run();
    db.insert(movieFiles).values({
      id: 10,
      mediaItemId: 1,
      filePath: path.join(dir, `${RELEASE}.mkv`),
      durationMs: 8_000_000,
    }).run();
    fs.writeFileSync(path.join(dir, `${RELEASE}.mkv`), "video");

    config = {
      server: { port: 8096, host: "127.0.0.1" },
      libraries: [],
      metadata: { tmdb_api_key: "", language: "en-US" },
      transcoding: {
        enabled: true,
        hls_segment_duration: 6,
        cache_dir: path.join(dir, "transcode"),
        hardware_acceleration: "auto",
      },
      data_dir: dir,
      subtitles: {
        opensubtitles_api_key: "test-key",
      },
      updates: { include_beta: false },
    } as AppConfig;
    const manager = { get: () => config } as ConfigManager;
    const service = new SubtitleService(db, config);
    app = Fastify();
    await subtitleSearchRoutes(app, db, manager, service);
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await app.close();
    sqlite.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("returns the release match first with confidence evidence for the picker", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      calls.push(url);
      if (calls.length === 1) {
        // No subtitle has this test file's hash, so the route falls back to
        // identity search and must rank those results itself.
        return openSubtitlesResponse([]);
      }
      return openSubtitlesResponse([
        {
          id: "popular-wrong-release",
          fileId: 101,
          release: "The.Martian.2015.2160p.BluRay.HEVC-OTHER",
          fileName: "The.Martian.2015.2160p.BluRay.HEVC-OTHER.srt",
          downloadCount: 90_000,
        },
        {
          id: "matching-release",
          fileId: 202,
          release: RELEASE.replaceAll(".", " "),
          fileName: `${RELEASE}.srt`,
          downloadCount: 4,
        },
      ]);
    }));

    const response = await app.inject({ url: "/api/subtitles/search?fileId=10&type=movie&languages=en" });
    expect(response.statusCode).toBe(200);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toContain("moviehash=");
    expect(calls[1]).not.toContain("moviehash=");

    const body = response.json();
    expect(body.results).toHaveLength(2);
    expect(body.results[0]).toMatchObject({
      fileId: 202,
      matchConfidence: "strong",
    });
    expect(body.results[0].downloadToken).toEqual(expect.any(String));
    expect(body.results[0].matchReasons).toContain("Release filename matches your video exactly");
    expect(body.results[0].matchReasons.join(" ")).toContain("1080p · WEB-DL · H.264");
    expect(body.results[1]).toMatchObject({
      fileId: 101,
      matchConfidence: "unverified",
    });
    expect(body.results[0].matchScore).toBeGreaterThan(body.results[1].matchScore);
  });

  it("uses the active profile language when the request omits a language", async () => {
    db.update(profiles).set({ defaultLanguage: "es" })
      .where(eq(profiles.id, 1)).run();
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      calls.push(String(input));
      return openSubtitlesResponse([]);
    }));

    const response = await app.inject({ url: "/api/subtitles/search?fileId=10&type=movie" });
    expect(response.statusCode).toBe(200);
    expect(calls).toHaveLength(2);
    expect(calls.every((url) => url.includes("languages=es"))).toBe(true);
  });

  it("keeps initial results in the requested profile language when a provider returns extras", async () => {
    let searchCalls = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      searchCalls += 1;
      if (searchCalls === 1) return openSubtitlesResponse([]);
      return openSubtitlesResponse([
        {
          id: "english",
          fileId: 301,
          release: `${RELEASE}.en`,
          fileName: `${RELEASE}.en.srt`,
          downloadCount: 20,
          language: "en",
        },
        {
          id: "spanish",
          fileId: 302,
          release: `${RELEASE}.es`,
          fileName: `${RELEASE}.es.srt`,
          downloadCount: 90,
          language: "es",
        },
      ]);
    }));

    const response = await app.inject({ url: "/api/subtitles/search?fileId=10&type=movie&languages=en" });
    expect(response.statusCode).toBe(200);
    expect(response.json().results.map((item: { fileId: number }) => item.fileId)).toEqual([301]);
  });

  it("still returns downloadable results when none of them are a strong match", async () => {
    let searchCalls = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      searchCalls += 1;
      if (searchCalls === 1) return openSubtitlesResponse([]);
      return openSubtitlesResponse([
        {
          id: "weak-other-cut",
          fileId: 401,
          release: "The.Martian.2015.2160p.BluRay.HEVC-OTHER",
          fileName: "The.Martian.2015.2160p.BluRay.HEVC-OTHER.srt",
          downloadCount: 12_000,
        },
        {
          id: "weak-generic",
          fileId: 402,
          release: "English",
          fileName: "English.srt",
          downloadCount: 800,
        },
      ]);
    }));

    const response = await app.inject({ url: "/api/subtitles/search?fileId=10&type=movie&languages=en" });
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("private, no-store");

    const body = response.json();
    expect(body.results).toHaveLength(2);
    expect(body.results.map((result: { matchConfidence: string }) => result.matchConfidence))
      .toEqual(["unverified", "unverified"]);
    expect(body.results.map((result: { fileId: number }) => result.fileId).sort()).toEqual([401, 402]);
    expect(body.results.every((result: { downloadToken?: string }) => Boolean(result.downloadToken))).toBe(true);
  });

  it("reports a post-download runtime warning when a subtitle ends far too early", async () => {
    let searchCalls = 0;
    const subtitleSrt = [
      "1",
      "00:00:01,000 --> 00:00:03,000",
      "Opening line",
      "",
      "2",
      "01:29:55,000 --> 01:30:00,000",
      "Last line of dialogue",
      "",
    ].join("\n");

    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("/subtitles?")) {
        searchCalls += 1;
        if (searchCalls === 1) return openSubtitlesResponse([]);
        return openSubtitlesResponse([{
          id: "short-subtitle",
          fileId: 303,
          release: "The Martian 2015 1080p WEB-DL H.264",
          fileName: `${RELEASE}.srt`,
          downloadCount: 10,
        }]);
      }
      if (url.endsWith("/download")) {
        return new Response(JSON.stringify({
          link: "https://downloads.example/subtitle.srt",
          file_name: `${RELEASE}.srt`,
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (url === "https://downloads.example/subtitle.srt") {
        return new Response(subtitleSrt, { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }));

    const search = await app.inject({ url: "/api/subtitles/search?fileId=10&type=movie&languages=en" });
    expect(search.statusCode).toBe(200);
    const searchResult = search.json().results[0];

    const download = await app.inject({
      method: "POST",
      url: "/api/subtitles/download",
      payload: {
        fileId: 10,
        type: "movie",
        provider: "opensubtitles",
        downloadToken: searchResult.downloadToken,
      },
    });

    expect(download.statusCode).toBe(200);
    const body = download.json();
    expect(body.track).toMatchObject({ language: "English", source: "opensubtitles" });
    expect(body.timing).toEqual({
      verdict: "ends-early",
      subtitleEndMs: 5_400_000,
      videoDurationMs: 8_000_000,
      differenceMs: -2_600_000,
    });
  });
  it("retries a failed subtitle provider once and returns its recovered results", async () => {
    config.subtitles = { opensubtitles_api_key: "test-key", wyzie_api_key: "test-key" };
    let wyzieCalls = 0;
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("sub.wyzie.io/search")) {
        wyzieCalls += 1;
        if (wyzieCalls === 1) {
          return new Response(JSON.stringify({ error: "busy" }), {
            status: 429,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify([{
          id: "wyzie-recovered",
          url: "https://sub.wyzie.io/c/1?format=srt",
          language: "en",
          release: "The.Martian.2015.1080p.WEB-DL.DDP5.1.H.264-FLAME",
          fileName: "The.Martian.2015.1080p.WEB-DL.DDP5.1.H.264-FLAME.srt",
          downloadCount: 4,
          source: "opensubtitles",
        }]), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return openSubtitlesResponse([]);
    }));

    const response = await app.inject({
      url: "/api/subtitles/search?fileId=10&type=movie&languages=en",
    });
    expect(response.statusCode).toBe(200);
    expect(wyzieCalls).toBe(2);
    expect(response.json().results).toHaveLength(1);
    expect(response.json().results[0]).toMatchObject({
      provider: "wyzie",
      release: "The.Martian.2015.1080p.WEB-DL.DDP5.1.H.264-FLAME",
    });
  });

  it("shows a provider error instead of claiming there are no subtitles", async () => {
    config.subtitles = { opensubtitles_api_key: "", wyzie_api_key: "test-key" };
    const fetchMock = vi.fn(async () => new Response(
      JSON.stringify({ error: "rate limit exceeded" }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    ));
    vi.stubGlobal("fetch", fetchMock);

    const response = await app.inject({
      url: "/api/subtitles/search?fileId=10&type=movie&languages=en",
    });
    expect(response.statusCode).toBe(400);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(response.json().error).toContain("Wyzie API error: rate limit exceeded");
  });

});
