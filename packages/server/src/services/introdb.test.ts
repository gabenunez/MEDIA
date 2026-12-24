import { describe, expect, it, vi } from "vitest";
import {
  IntroDbClient,
  playbackMarkersFromIntroDb,
  type IntroDbSegments,
} from "./introdb.js";

const segment = (startMs: number, endMs: number, confidence = 0.9) => ({
  startMs,
  endMs,
  confidence,
});

describe("IntroDB segment client", () => {
  it("queries TV episodes and movies with the documented parameters", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      imdb_id: "tt0903747",
      media_type: "tv",
      is_movie: false,
      season: 1,
      episode: 2,
      intro: {
        start_ms: 12_000,
        end_ms: 52_000,
        confidence: 0.94,
        submission_count: 4,
        updated_at: "2026-09-12T21:03:17.409Z",
      },
      recap: null,
      outro: null,
      post_credits: null,
      no_intro: false,
      no_recap: false,
      no_outro: false,
    }), { status: 200, headers: { "content-type": "application/json" } }));
    const client = new IntroDbClient({ fetchImpl });
    const signal = new AbortController().signal;

    const tv = await client.getSegments({
      imdbId: "TT0903747",
      isMovie: false,
      season: 1,
      episode: 2,
    }, signal);
    expect(tv?.intro).toEqual({ startMs: 12_000, endMs: 52_000, confidence: 0.94 });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      "https://api.introdb.app/segments?imdb_id=tt0903747&season=1&episode=2",
    );

    fetchImpl.mockResolvedValueOnce(new Response(JSON.stringify({
      imdb_id: "tt0371746",
      media_type: "movie",
      is_movie: true,
      season: 0,
      episode: 0,
      intro: null,
      recap: null,
      outro: null,
      post_credits: null,
      no_intro: false,
      no_recap: false,
      no_outro: false,
    }), { status: 200, headers: { "content-type": "application/json" } }));
    await client.getSegments({ imdbId: "tt0371746", isMovie: true }, signal);
    expect(fetchImpl.mock.calls[1]?.[0]).toBe(
      "https://api.introdb.app/segments?imdb_id=tt0371746&is_movie=true",
    );
  });

  it("caches successful reads and returns null for unavailable data", async () => {
    let now = 1_000;
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        imdb_id: "tt0903747",
        media_type: "tv",
        is_movie: false,
        season: 1,
        episode: 1,
        intro: null,
        recap: null,
        outro: null,
        post_credits: null,
        no_intro: true,
        no_recap: true,
        no_outro: true,
      }), { status: 200, headers: { "content-type": "application/json" } }))
      .mockResolvedValueOnce(new Response("rate limited", { status: 429 }));
    const client = new IntroDbClient({
      fetchImpl,
      cacheTtlMs: 5_000,
      now: () => now,
    });
    const signal = new AbortController().signal;
    const query = { imdbId: "tt0903747", isMovie: false, season: 1, episode: 1 };

    const first = await client.getSegments(query, signal);
    const cached = await client.getSegments(query, signal);
    expect(first).toMatchObject({ intro: null, outro: null });
    expect(cached).toEqual(first);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    now = 10_000;
    await expect(client.getSegments(query, signal)).resolves.toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("skips invalid IMDb or episode identifiers without making a request", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const client = new IntroDbClient({ fetchImpl });
    const signal = new AbortController().signal;

    await expect(client.getSegments({ imdbId: "bad", isMovie: true }, signal))
      .resolves.toBeNull();
    await expect(client.getSegments({
      imdbId: "tt0903747",
      isMovie: false,
      season: 0,
      episode: 1,
    }, signal)).resolves.toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("backs off after a network failure and lets the fallback run", async () => {
    let now = 1_000;
    const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("offline"));
    const client = new IntroDbClient({ fetchImpl, now: () => now });
    const query = { imdbId: "tt0903747", isMovie: false, season: 1, episode: 1 };
    const signal = new AbortController().signal;

    await expect(client.getSegments(query, signal)).resolves.toBeNull();
    now += 10_000;
    await expect(client.getSegments(query, signal)).resolves.toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe("IntroDB playback marker mapping", () => {
  const base: IntroDbSegments = {
    isMovie: false,
    intro: null,
    recap: null,
    outro: null,
    postCredits: null,
  };

  it("maps intro and outro segments with IntroDB priority and confidence", () => {
    expect(playbackMarkersFromIntroDb({
      ...base,
      intro: segment(12_000, 58_000, 0.94),
      recap: segment(1_000, 11_000, 0.8),
      outro: segment(2_400_000, 2_700_000, 0.97),
    }, 2_760_000)).toEqual([
      {
        kind: "intro",
        startMs: 12_000,
        endMs: 58_000,
        skipToMs: 58_000,
        confidence: 0.94,
        source: "introdb",
      },
      {
        kind: "credits",
        startMs: 2_400_000,
        endMs: 2_700_000,
        skipToMs: 2_700_000,
        confidence: 0.97,
        source: "introdb",
      },
    ]);
  });

  it("uses a recap as the intro when there is no regular intro", () => {
    expect(playbackMarkersFromIntroDb({
      ...base,
      recap: segment(0, 44_000, 0.9),
    })).toEqual([{
      kind: "intro",
      startMs: 0,
      endMs: 44_000,
      skipToMs: 44_000,
      confidence: 0.9,
      source: "introdb",
    }]);
  });

  it("skips movie credits only up to a post-credits scene", () => {
    expect(playbackMarkersFromIntroDb({
      ...base,
      isMovie: true,
      intro: segment(7_512_000, 7_545_000, 1),
      outro: segment(7_038_000, 7_540_000, 0.98),
      postCredits: segment(7_540_000, 7_580_000, 0.86),
    }, 7_600_000)).toEqual([{
      kind: "credits",
      startMs: 7_038_000,
      endMs: 7_540_000,
      skipToMs: 7_540_000,
      confidence: 0.86,
      source: "introdb",
    }]);
  });

  it("ignores missing, reversed, and out-of-duration segments", () => {
    expect(playbackMarkersFromIntroDb(null)).toEqual([]);
    expect(playbackMarkersFromIntroDb({
      ...base,
      intro: segment(50_000, 40_000),
      outro: segment(2_500_000, 2_700_000),
    }, 2_000_000)).toEqual([]);
  });
});
