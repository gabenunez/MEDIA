import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import Fastify from "fastify";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PROFILE_COOKIE } from "@media-app/shared";
import { runMigrations } from "../db/index.js";
import { libraries, mediaItems, movieFiles, profiles, tvEpisodes, tvSeasons } from "../db/schema.js";
import { isPublicPath } from "../services/auth.js";
import { watchPartyRoutes } from "./watch-parties.js";

describe("watch party routes", () => {
  let app: ReturnType<typeof Fastify>;
  let db: ReturnType<typeof runMigrations>["db"];
  let sqlite: ReturnType<typeof runMigrations>["sqlite"];

  beforeEach(async () => {
    const fixture = runMigrations(":memory:", fileURLToPath(new URL("../../drizzle", import.meta.url)));
    sqlite = fixture.sqlite;
    db = fixture.db;
    db.insert(libraries).values([
      { id: 1, type: "movies", name: "Movies", path: "/movies" },
      { id: 2, type: "tv", name: "TV", path: "/tv" },
    ]).run();
    db.insert(mediaItems).values([
      { id: 1, libraryId: 1, type: "movie", title: "Test movie", contentRating: "R" },
      { id: 2, libraryId: 2, type: "tv", title: "Test show", contentRating: "TV-G" },
    ]).run();
    db.insert(movieFiles).values({ id: 10, mediaItemId: 1, filePath: "/movies/test.mp4" }).run();
    db.insert(tvSeasons).values({ id: 1, mediaItemId: 2, seasonNumber: 1 }).run();
    db.insert(tvEpisodes).values({ id: 10, seasonId: 1, episodeNumber: 1, filePath: "/tv/test.mp4" }).run();
    db.update(profiles).set({ isConfigured: true }).where(eq(profiles.id, 1)).run();

    app = Fastify();
    await watchPartyRoutes(app, db);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await app.close();
    sqlite.close();
  });

  async function create(type: "movie" | "episode" = "movie", playing = false) {
    const response = await app.inject({
      method: "POST", url: "/api/watch-parties",
      payload: { type, fileId: 10, playback: { positionSeconds: 45, playing } },
    });
    expect(response.statusCode).toBe(201);
    return response.json() as { id: string; hostKey: string };
  }

  it("keeps the invite and host authority separate, and makes closed links unusable", async () => {
    const { id, hostKey } = await create();
    const url = `/api/watch-parties/${id}`;
    const first = await app.inject({ method: "GET", url });
    expect(first.headers["cache-control"]).toBe("private, no-store");
    expect(first.json()).toEqual({
      id, fileId: 10, mediaId: 1, title: "Test movie", type: "movie",
      playing: false, positionSeconds: 45, hostConnected: true,
    });
    const payload = { positionSeconds: 80, playing: false };
    expect((await app.inject({ method: "PUT", url, payload, headers: { "x-media-party-host": id } })).statusCode).toBe(403);
    expect((await app.inject({ method: "DELETE", url })).statusCode).toBe(403);
    const headers = { "x-media-party-host": hostKey };
    expect((await app.inject({ method: "PUT", url, headers, payload })).json()).toEqual({ guestCount: 0 });
    expect((await app.inject({ method: "GET", url })).json()).toMatchObject(payload);
    expect((await app.inject({ method: "DELETE", url, headers })).statusCode).toBe(204);
    expect((await app.inject({ method: "GET", url })).statusCode).toBe(404);
  });

  it("preserves sign-in and profile restrictions and resolves an episode independently of a movie", async () => {
    const movie = await create();
    const episode = await create("episode");
    db.insert(profiles).values({
      id: 2,
      name: "Kids",
      isConfigured: true,
      isChild: true,
      movieRatingLimit: "G",
    }).run();
    const headers = { cookie: `${PROFILE_COOKIE}=2` };
    const url = `/api/watch-parties/${movie.id}`;
    expect(isPublicPath(url, true)).toBe(false);
    expect((await app.inject({ method: "GET", url, headers })).statusCode).toBe(404);
    expect((await app.inject({ method: "PUT", url: `${url}/guest`,
      headers: { ...headers, "x-media-party-guest": "a".repeat(32) },
    })).statusCode).toBe(404);
    expect((await app.inject({ method: "POST", url: "/api/watch-parties", headers,
      payload: { type: "movie", fileId: 10, playback: { positionSeconds: 0, playing: false } },
    })).statusCode).toBe(404);
    const episodeUrl = `/api/watch-parties/${episode.id}`;
    expect((await app.inject({ method: "GET", url: episodeUrl, headers })).json())
      .toMatchObject({ mediaId: 2, type: "episode", title: "Test show" });
    expect((await app.inject({ method: "DELETE", url: episodeUrl,
      headers: { ...headers, "x-media-party-host": episode.hostKey },
    })).statusCode).toBe(404);
  });

  it("advances a playing snapshot and holds it when the host disconnects", async () => {
    const clock = vi.spyOn(performance, "now").mockReturnValue(1000);
    const { id, hostKey } = await create("movie", true);
    const url = `/api/watch-parties/${id}`;
    clock.mockReturnValue(4000);
    expect((await app.inject({ method: "GET", url })).json()).toMatchObject({
      positionSeconds: 48, playing: true, hostConnected: true,
    });
    clock.mockReturnValue(11_000);
    expect((await app.inject({ method: "GET", url })).json()).toMatchObject({
      positionSeconds: 53, playing: false, hostConnected: false,
    });
    const payload = { positionSeconds: 55, playing: false };
    expect((await app.inject({ method: "PUT", url, payload,
      headers: { "x-media-party-host": hostKey },
    })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url })).json()).toMatchObject({
      ...payload, hostConnected: true,
    });
    clock.mockReturnValue(131_001);
    expect((await app.inject({ method: "GET", url })).statusCode).toBe(404);
  });

  it("counts only joined guests, keeps heartbeats idempotent, and removes departures", async () => {
    const clock = vi.spyOn(performance, "now").mockReturnValue(1000);
    const { id, hostKey } = await create();
    const url = `/api/watch-parties/${id}`;
    const hostStatus = async () => {
      const res = await app.inject({
        method: "PUT", url,
        headers: { "x-media-party-host": hostKey },
        payload: { positionSeconds: 45, playing: false },
      });
      expect(res.statusCode).toBe(200);
      return res.json();
    };
    const guest = (guestId: string, method: "PUT" | "DELETE" = "PUT") => app.inject({
      method, url: `${url}/guest`, headers: { "x-media-party-guest": guestId },
    });
    const a = "a".repeat(32);
    const b = "b".repeat(32);
    const c = "c".repeat(32);

    // Reading an invitation doesn't count as joining.
    expect((await app.inject({ method: "GET", url })).statusCode).toBe(200);
    expect(await hostStatus()).toEqual({ guestCount: 0 });
    const first = await guest(a);
    expect(first.statusCode).toBe(200);
    expect(first.json()).toMatchObject({ id, positionSeconds: 45, playing: false });
    expect(first.json()).not.toHaveProperty("guestCount");
    await guest(a);
    expect(await hostStatus()).toEqual({ guestCount: 1 });
    await guest(b);
    await guest(c);
    expect(await hostStatus()).toEqual({ guestCount: 3 });
    expect((await guest(c, "DELETE")).statusCode).toBe(204);
    expect(await hostStatus()).toEqual({ guestCount: 2 });

    // A guest still sending heartbeats stays counted when another drops out.
    clock.mockReturnValue(20_000);
    await guest(b);
    clock.mockReturnValue(31_000);
    expect(await hostStatus()).toEqual({ guestCount: 1 });
    await guest(a);
    expect(await hostStatus()).toEqual({ guestCount: 2 });
  });
});
