import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PQueue from "p-queue";
import type { ConfigManager } from "../config.js";
import {
  MAX_TV_SEASON_CACHE_ENTRIES,
  MetadataService,
  TMDB_REQUEST_TIMEOUT_MS,
} from "./metadata.js";

describe("MetadataService scanner hardening", () => {
  let dir: string;
  let metadata: MetadataService;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-metadata-hardening-"));
    const config = {
      data_dir: dir,
      metadata: { tmdb_api_key: "fixture-key", language: "en-US" },
    };
    metadata = new MetadataService({ get: () => config } as ConfigManager);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("bounds TMDB requests with a timeout instead of letting scans hang", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation((milliseconds) => {
      expect(milliseconds).toBe(TMDB_REQUEST_TIMEOUT_MS);
      const controller = new AbortController();
      controller.abort(new DOMException("TMDB request timed out", "TimeoutError"));
      return controller.signal;
    });
    const fetchMock = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      expect(init?.signal?.aborted).toBe(true);
      throw init?.signal?.reason;
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(metadata.searchMovie("Dune", 2021)).rejects.toThrow("TMDB request timed out");
    expect(timeout).toHaveBeenCalledWith(TMDB_REQUEST_TIMEOUT_MS);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("keeps the TV season cache bounded while retaining recently used seasons", async () => {
    (metadata as unknown as { queue: PQueue }).queue = new PQueue({ concurrency: 32 });
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const season = Number(new URL(String(input)).pathname.split("/").pop());
      return Response.json({ season_number: season, episodes: [] });
    });
    vi.stubGlobal("fetch", fetchMock);

    for (let season = 1; season <= MAX_TV_SEASON_CACHE_ENTRIES + 1; season++) {
      await metadata.getTvSeason(10_000, season);
    }
    expect(fetchMock).toHaveBeenCalledTimes(MAX_TV_SEASON_CACHE_ENTRIES + 1);

    await metadata.getTvSeason(10_000, 1);
    expect(fetchMock).toHaveBeenCalledTimes(MAX_TV_SEASON_CACHE_ENTRIES + 2);
    await metadata.getTvSeason(10_000, MAX_TV_SEASON_CACHE_ENTRIES + 1);
    expect(fetchMock).toHaveBeenCalledTimes(MAX_TV_SEASON_CACHE_ENTRIES + 2);
  });

  it("shares one image download and writes cache files atomically", async () => {
    const fetchMock = vi.fn(async () => new Response(
      new Uint8Array([1, 2, 3, 4]),
      { status: 200, headers: { "content-type": "image/jpeg" } },
    ));
    vi.stubGlobal("fetch", fetchMock);

    const [first, second] = await Promise.all([
      metadata.cachePoster("/poster.jpg"),
      metadata.cachePoster("/poster.jpg"),
    ]);

    expect(first).toBe(second);
    expect(first).toMatch(/^\/api\/images\//);
    expect(fetchMock).toHaveBeenCalledOnce();
    const imageDir = path.join(dir, "cache", "images");
    const files = fs.readdirSync(imageDir);
    expect(files).toHaveLength(1);
    expect(files[0]).not.toContain(".tmp");
    expect(fs.statSync(path.join(imageDir, files[0])).size).toBe(4);
  });
});
