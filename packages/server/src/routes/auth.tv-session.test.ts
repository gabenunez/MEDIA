import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConfigManager } from "../config.js";
import { runMigrations } from "../db/index.js";
import { AuthService, hashPassword, SESSION_COOKIE } from "../services/auth.js";
import { TRUSTED_PROXIES } from "../utils/network.js";
import { authRoutes } from "./auth.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const START = Date.UTC(2026, 0, 1);
const PASSWORD = "household-password";
const MIGRATIONS = fileURLToPath(new URL("../../drizzle", import.meta.url));
const cookie = (token: string) => ({ cookie: `${SESSION_COOKIE}=${token}` });
const webTokenFrom = (response: { cookies: Array<{ name: string; value: string }> }) =>
  response.cookies.find((entry) => entry.name === SESSION_COOKIE)!.value;

describe("remembered TV sessions", () => {
  let dir: string;
  let config: ConfigManager;
  let server: Awaited<ReturnType<typeof openServer>> | undefined;

  async function openServer() {
    const { db, sqlite } = runMigrations(path.join(dir, "test.sqlite"), MIGRATIONS);
    const auth = new AuthService(config, db);
    const app = Fastify({ trustProxy: TRUSTED_PROXIES });
    await authRoutes(app, auth, config);
    return {
      auth,
      app,
      async close() {
        await app.close();
        sqlite.close();
      },
    };
  }

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(START);
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-tv-session-"));
    const settings = { data_dir: dir, server: {}, auth: { password_hash: hashPassword(PASSWORD) } };
    config = {
      get: () => settings,
      setPasswordHash: (hash: string) => { settings.auth.password_hash = hash; },
    } as unknown as ConfigManager;
    server = await openServer();
  });

  afterEach(async () => {
    await server?.close();
    server = undefined;
    fs.rmSync(dir, { recursive: true, force: true });
    vi.useRealTimers();
  });

  function login(rememberTv: boolean, password = PASSWORD) {
    return server!.app.inject({
      method: "POST", url: "/api/auth/login", remoteAddress: "127.0.0.1",
      headers: { "x-forwarded-proto": "https" },
      payload: rememberTv ? { password, rememberTv } : { password },
    });
  }

  async function authenticated(token: string) {
    const response = await server!.app.inject({ url: "/api/auth/status", headers: cookie(token) });
    return response.json<{ authenticated: boolean }>().authenticated;
  }

  function remember(token?: string) {
    return server!.app.inject({ method: "POST", url: "/api/auth/tv-session", headers: token ? cookie(token) : {} });
  }

  function logout(token: string) {
    return server!.app.inject({ method: "POST", url: "/api/auth/logout", headers: cookie(token) });
  }

  it("keeps a TV login after a server restart and 400 days of inactivity", async () => {
    const tv = await login(true);
    const web = await login(false);
    expect(tv.statusCode).toBe(200);
    expect(web.statusCode).toBe(200);
    expect(tv.headers["set-cookie"]).toEqual([
      expect.stringContaining("Max-Age=34560000; Secure"),
      expect.stringContaining("Max-Age=34560000; Secure"),
    ]);
    expect(web.cookies.find((entry) => entry.name === SESSION_COOKIE)?.maxAge).toBe(2592000);

    const tvToken = tv.json<{ token: string }>().token;
    const webToken = webTokenFrom(web);
    vi.setSystemTime(START + 31 * DAY_MS);
    expect(await authenticated(webToken)).toBe(false);
    expect((await remember(webToken)).statusCode).toBe(401);

    await server!.close();
    server = undefined;
    vi.setSystemTime(START + 401 * DAY_MS);
    server = await openServer();
    expect(await authenticated(tvToken)).toBe(true);
    const renewed = await remember(tvToken);
    expect(renewed.statusCode).toBe(200);
    expect(renewed.cookies.find((entry) => entry.name === SESSION_COOKIE)).toMatchObject({
      value: tvToken, maxAge: 34560000, httpOnly: true,
    });
    expect((await logout(tvToken)).statusCode).toBe(200);
    expect(await authenticated(tvToken)).toBe(false);
  });

  it("upgrades a valid old login once and prevents its reuse after TV logout", async () => {
    const legacy = webTokenFrom(await login(false));
    const otherTv = (await login(true)).json<{ token: string }>().token;
    const responses = await Promise.all([remember(legacy), remember(legacy)]);
    const upgraded = responses[0]!.cookies.find((entry) => entry.name === SESSION_COOKIE)?.value;
    expect(upgraded).toMatch(/^tv_/);
    for (const response of responses) {
      expect(response.statusCode).toBe(200);
      expect(response.cookies.find((entry) => entry.name === SESSION_COOKIE)?.value).toBe(upgraded);
      expect(response.json()).toEqual({ success: true });
    }

    expect(await authenticated(upgraded!)).toBe(true);
    expect((await logout(upgraded!)).statusCode).toBe(200);
    expect(await authenticated(upgraded!)).toBe(false);
    expect(await authenticated(legacy)).toBe(false);
    expect((await remember(legacy)).statusCode).toBe(401);
    expect(await authenticated(otherTv)).toBe(true);
  });

  it("does not issue a TV session for anonymous, logged out, or cast credentials", async () => {
    const legacy = webTokenFrom(await login(false));
    await logout(legacy);
    const cast = server!.auth.createCastToken({ mediaType: "movie", fileId: 1 });
    for (const token of [undefined, legacy, cast]) {
      const response = await remember(token);
      expect(response.statusCode).toBe(401);
      expect(response.headers["set-cookie"]).toBeUndefined();
    }
  });

  it("enforces eight-character passwords and marks new cookies Secure over HTTPS", async () => {
    const web = webTokenFrom(await login(false));
    const short = await server!.app.inject({
      method: "PUT",
      url: "/api/settings/password",
      headers: { ...cookie(web), "x-forwarded-proto": "https" },
      payload: { currentPassword: PASSWORD, password: "short" },
    });
    expect(short.statusCode).toBe(400);
    expect(short.json().error).toContain("at least 8");

    const updated = await server!.app.inject({
      method: "PUT",
      url: "/api/settings/password",
      headers: { ...cookie(web), "x-forwarded-proto": "https" },
      payload: { currentPassword: PASSWORD, password: "new-secure-password" },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.headers["set-cookie"]).toEqual([
      expect.stringContaining("; Secure"),
      expect.stringContaining("; Secure"),
    ]);
  });

  it("revokes saved TV sessions when the password changes", async () => {
    const tv = (await login(true)).json<{ token: string }>().token;
    const web = webTokenFrom(await login(false));
    const newPassword = "new-household-password";
    const updated = await server!.app.inject({
      method: "PUT", url: "/api/settings/password", headers: cookie(web),
      payload: { currentPassword: PASSWORD, password: newPassword },
    });
    expect(updated.statusCode).toBe(200);
    expect(await authenticated(tv)).toBe(false);
    expect((await remember(web)).statusCode).toBe(401);
    const newLogin = await login(true, newPassword);
    expect(newLogin.statusCode).toBe(200);
    expect(await authenticated(newLogin.json<{ token: string }>().token)).toBe(true);
  });
});
