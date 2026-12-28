import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, URL } from "node:url";
import vm from "node:vm";
import { expect, it, vi } from "vitest";

it("leaves authenticated API responses to the network, even with a public prefix", () => {
  const events = new Map<string, (event: unknown) => void>();
  const source = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public/sw.js"), "utf8");
  vm.runInNewContext(source, {
    URL,
    caches: { open: async () => ({ match: async () => undefined, put: async () => {} }) },
    fetch: async () => new Response(null, { status: 204 }),
    self: {
      location: new URL("https://media.example/media-app/sw.js"),
      addEventListener: (name: string, listener: (event: unknown) => void) => events.set(name, listener),
    },
  });
  for (const url of [
    "/media-app/api/settings",
    "/media-app/api/settings/playback-activity",
    "/media-app/api/status",
    "/media-app/api/profiles",
    "/media-app/api/profiles/1",
    "/media-app/api/images/profile-avatar-1-test.webp",
    "/media-app/api/media/42?slim=1",
    "/media-app/api/media/42/logo",
    "/media-app/api/updates/check?force=1",
    "/media-app/api/updates/progress",
    "/media-app/api/background-jobs",
    "/media-app/api/subtitles/search?fileId=4585&type=episode&languages=en",
    "/media-app/api/subtitles/list?fileId=4585&type=episode",
    "/media-app/api/favorites",
    "/media-app/api/continue-watching",
    "/media-app/api/recent",
    "/media-app/api/libraries",
    "/media-app/api/decks",
    "/media-app/api/media/42/related",
    "/media-app/api/profiles/2/exclusions/search?q=test",
    "/media-app/api/cast/tv/status",
  ]) {
    const respondWith = vi.fn();
    events.get("fetch")!({
      request: { url: `https://media.example${url}`, method: "GET", headers: new Headers() },
      respondWith,
    });
    expect(respondWith).not.toHaveBeenCalled();
  }
});


it("still caches public poster artwork but never a profile avatar", async () => {
  const events = new Map<string, (event: unknown) => void>();
  const source = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public/sw.js"), "utf8");
  const fetched: string[] = [];
  vm.runInNewContext(source, {
    URL,
    Headers,
    Response,
    caches: { open: async () => ({ match: async () => undefined, put: async () => {} }) },
    fetch: async (request: { url: string }) => {
      fetched.push(request.url);
      return new Response("artwork", { status: 200 });
    },
    self: {
      location: new URL("https://media.example/media-app/sw.js"),
      addEventListener: (name: string, listener: (event: unknown) => void) => events.set(name, listener),
    },
  });
  const posterRespondWith = vi.fn();
  events.get("fetch")!({
    request: {
      url: "https://media.example/media-app/api/images/w500_poster.jpg",
      method: "GET",
      mode: "cors",
      headers: new Headers(),
    },
    respondWith: posterRespondWith,
  });
  expect(posterRespondWith).toHaveBeenCalledOnce();
  const posterResponse = await posterRespondWith.mock.calls[0]?.[0] as Response;
  expect(await posterResponse.text()).toBe("artwork");
  expect(fetched).toEqual(["https://media.example/media-app/api/images/w500_poster.jpg"]);

  const avatarRespondWith = vi.fn();
  events.get("fetch")!({
    request: {
      url: "https://media.example/media-app/api/images/profile-avatar-1-test.webp",
      method: "GET",
      mode: "cors",
      headers: new Headers(),
    },
    respondWith: avatarRespondWith,
  });
  expect(avatarRespondWith).not.toHaveBeenCalled();
});


it("bypasses cached responses when a request explicitly opts out of caching", () => {
  const events = new Map<string, (event: unknown) => void>();
  const source = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public/sw.js"), "utf8");
  vm.runInNewContext(source, {
    URL,
    caches: { open: async () => ({ match: async () => undefined, put: async () => {} }) },
    fetch: async () => new Response(null, { status: 204 }),
    self: {
      location: new URL("https://media.example/media-app/sw.js"),
      addEventListener: (name: string, listener: (event: unknown) => void) => events.set(name, listener),
    },
  });
  const respondWith = vi.fn();
  events.get("fetch")!({
    request: {
      url: "https://media.example/media-app/api/libraries",
      method: "GET",
      cache: "no-store",
      headers: new Headers(),
    },
    respondWith,
  });
  expect(respondWith).not.toHaveBeenCalled();
});

it("serves watch navigations from the network even when the Cache API cannot open", async () => {
  const events = new Map<string, (event: unknown) => void>();
  const source = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public/sw.js"), "utf8");
  const networkResponse = new Response("watch page", { status: 200 });
  vm.runInNewContext(source, {
    URL,
    Headers,
    Response,
    caches: { open: async () => { throw new Error("cache unavailable"); } },
    fetch: async () => networkResponse.clone(),
    self: {
      location: new URL("https://media.example/reel/sw.js"),
      addEventListener: (name: string, listener: (event: unknown) => void) => events.set(name, listener),
    },
  });
  let responsePromise: Promise<Response> | undefined;
  events.get("fetch")!({
    request: {
      url: "https://media.example/reel/watch/movie/51/?media=49",
      method: "GET",
      mode: "navigate",
      headers: new Headers(),
    },
    respondWith: (promise: Promise<Response>) => { responsePromise = promise; },
  });
  expect(responsePromise).toBeTruthy();
  const response = await responsePromise;
  expect(response?.status).toBe(200);
  expect(await response?.text()).toBe("watch page");
});


it("resolves cache misses to a Response when a background fetch is aborted", async () => {
  const events = new Map<string, (event: unknown) => void>();
  const source = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public/sw.js"), "utf8");
  vm.runInNewContext(source, {
    URL,
    Headers,
    Response,
    caches: { open: async () => ({ match: async () => undefined, put: async () => {} }) },
    fetch: async () => { throw new TypeError("Failed to fetch"); },
    self: {
      location: new URL("https://media.example/reel/sw.js"),
      addEventListener: (name: string, listener: (event: unknown) => void) => events.set(name, listener),
    },
  });
  let responsePromise: Promise<Response> | undefined;
  events.get("fetch")!({
    request: {
      url: "https://media.example/reel/watch/movie/281/?media=356",
      method: "GET",
      mode: "cors",
      headers: new Headers(),
    },
    respondWith: (promise: Promise<Response>) => { responsePromise = promise; },
  });
  expect(responsePromise).toBeTruthy();
  const response = await responsePromise;
  expect(response).toBeInstanceOf(Response);
  expect(response?.status).toBe(503);
});
