import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { FastifyRequest } from "fastify";
import { and, eq, lte } from "drizzle-orm";
import {
  LEGACY_SESSION_COOKIE,
  MEDIA_INTERNAL_HEADER,
  SESSION_COOKIE,
  mediaInternalTokenMatches,
} from "@media-app/shared";
import type { ConfigManager } from "../config.js";
import type { DatabaseInstance } from "../db/index.js";
import { tvSessions } from "../db/schema.js";

export { SESSION_COOKIE };
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
// Chromium limits cookie lifetimes to 400 days. TV clients refresh the cookie
// when they open the app; the server-side grant has no expiry.
const TV_COOKIE_MAX_AGE_SECONDS = 400 * 24 * 60 * 60;
const TV_SESSION_TOKEN = /^tv_[\w-]{43}$/;
const CAST_TOKEN_TTL_MS = 4 * 60 * 60 * 1000;

export interface CastTokenGrant {
  fileId: number;
  mediaType: "movie" | "episode";
  subtitleId?: number;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;

  const [, salt, hash] = parts;
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");

  try {
    return crypto.timingSafeEqual(
      Buffer.from(hash, "hex"),
      Buffer.from(derived, "hex"),
    );
  } catch {
    return false;
  }
}

export class AuthService {
  private sessionSecret: string;

  constructor(private configManager: ConfigManager, private db: DatabaseInstance) {
    this.sessionSecret = this.loadSessionSecret();
  }

  private loadSessionSecret(): string {
    const secretPath = path.join(
      this.configManager.get().data_dir,
      "auth_secret",
    );
    if (fs.existsSync(secretPath)) {
      const existing = fs.readFileSync(secretPath, "utf-8").trim();
      if (/^[a-f0-9]{64}$/i.test(existing)) {
        try {
          fs.chmodSync(secretPath, 0o600);
        } catch {
          // Best effort on filesystems without POSIX modes.
        }
        return existing;
      }
    }

    return this.replaceSessionSecret();
  }

  private replaceSessionSecret(): string {
    const dataDir = this.configManager.get().data_dir;
    const secret = crypto.randomBytes(32).toString("hex");
    const temp = path.join(dataDir, `auth_secret.${crypto.randomBytes(8).toString("hex")}.tmp`);
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(temp, secret, { mode: 0o600, flag: "wx" });
    try {
      fs.renameSync(temp, path.join(dataDir, "auth_secret"));
    } finally {
      fs.rmSync(temp, { force: true });
    }
    return secret;
  }

  isPasswordRequired(): boolean {
    const hash = this.configManager.get().auth?.password_hash?.trim();
    return Boolean(hash);
  }

  verifyPassword(password: string): boolean {
    const hash = this.configManager.get().auth?.password_hash;
    if (!hash) return false;
    return verifyPassword(password, hash);
  }

  setPassword(password: string): void {
    const passwordHash = hashPassword(password);
    this.revokeAllSessions();
    this.configManager.setPasswordHash(passwordHash);
  }

  clearPassword(): void {
    this.revokeAllSessions();
    this.configManager.clearPasswordHash();
  }

  private revokeAllSessions(): void {
    this.sessionSecret = this.replaceSessionSecret();
    this.db.delete(tvSessions).run();
  }

  createSessionToken(rememberTv = false): string {
    if (rememberTv) {
      this.pruneRevokedUpgrades();
      const token = `tv_${crypto.randomBytes(32).toString("base64url")}`;
      this.db.insert(tvSessions).values({ tokenHash: this.tvTokenHash(token) }).run();
      return token;
    }

    const payload = {
      exp: Date.now() + SESSION_TTL_MS,
      nonce: crypto.randomBytes(16).toString("hex"),
    };
    const data = Buffer.from(JSON.stringify(payload)).toString("base64url");
    const sig = crypto
      .createHmac("sha256", this.sessionSecret)
      .update(data)
      .digest("base64url");
    return `${data}.${sig}`;
  }

  private webSessionExpiry(token: string): number | null {
    const [data, sig, extra] = token.split(".");
    if (!data || !sig || extra !== undefined) return null;

    const expected = crypto
      .createHmac("sha256", this.sessionSecret)
      .update(data)
      .digest("base64url");

    try {
      if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
        return null;
      }
    } catch {
      return null;
    }

    try {
      const payload = JSON.parse(
        Buffer.from(data, "base64url").toString("utf-8"),
      ) as { exp?: number; nonce?: string };
      // Cast tokens share the signing key but do not have a session nonce.
      return payload && typeof payload.nonce === "string" &&
        /^[0-9a-f]{32}$/.test(payload.nonce) && typeof payload.exp === "number" &&
        Number.isFinite(payload.exp) && payload.exp > Date.now()
        ? payload.exp
        : null;
    } catch {
      return null;
    }
  }

  private tvTokenHash(token: string): string {
    return crypto.createHmac("sha256", this.sessionSecret)
      .update("tv-session:\0")
      .update(this.configManager.get().auth?.password_hash ?? "")
      .update("\0")
      .update(token)
      .digest("hex");
  }

  private upgradedTvToken(token: string): string {
    // Repeated upgrades of the same cookie converge on one revocable grant.
    return `tv_${crypto.createHmac("sha256", this.sessionSecret)
      .update("tv-session-upgrade:\0")
      .update(token)
      .digest("base64url")}`;
  }

  private getTvSession(token: string) {
    return this.db.select().from(tvSessions)
      .where(eq(tvSessions.tokenHash, this.tvTokenHash(token))).get();
  }

  private pruneRevokedUpgrades(): void {
    this.db.delete(tvSessions)
      .where(and(eq(tvSessions.revoked, true), lte(tvSessions.legacyExpiresAt, Date.now())))
      .run();
  }

  verifySessionToken(token: string): boolean {
    if (!token || token.length > 2048) return false;
    if (TV_SESSION_TOKEN.test(token)) return this.getTvSession(token)?.revoked === false;
    return this.webSessionExpiry(token) !== null &&
      this.getTvSession(this.upgradedTvToken(token))?.revoked !== true;
  }

  rememberTvSession(token: string): string | null {
    if (TV_SESSION_TOKEN.test(token)) return this.verifySessionToken(token) ? token : null;
    const legacyExpiresAt = this.webSessionExpiry(token);
    if (legacyExpiresAt === null) return null;

    this.pruneRevokedUpgrades();
    const upgraded = this.upgradedTvToken(token);
    this.db.insert(tvSessions).values({ tokenHash: this.tvTokenHash(upgraded), legacyExpiresAt })
      .onConflictDoNothing().run();
    return this.verifySessionToken(upgraded) ? upgraded : null;
  }

  revokeSession(token: string): void {
    this.pruneRevokedUpgrades();
    if (TV_SESSION_TOKEN.test(token)) {
      const row = this.getTvSession(token);
      if (!row) return;
      if (row.legacyExpiresAt !== null && row.legacyExpiresAt > Date.now()) {
        // Keep a tombstone until the original signed cookie expires so it
        // cannot be exchanged for this grant again after sign-out.
        this.db.update(tvSessions).set({ revoked: true })
          .where(eq(tvSessions.tokenHash, row.tokenHash)).run();
      } else {
        this.db.delete(tvSessions).where(eq(tvSessions.tokenHash, row.tokenHash)).run();
      }
      return;
    }

    const legacyExpiresAt = this.webSessionExpiry(token);
    if (legacyExpiresAt === null) return;
    const tokenHash = this.tvTokenHash(this.upgradedTvToken(token));
    this.db.insert(tvSessions).values({ tokenHash, legacyExpiresAt, revoked: true })
      .onConflictDoUpdate({ target: tvSessions.tokenHash, set: { revoked: true } }).run();
  }

  getSessionToken(request: FastifyRequest): string | null {
    const cookieHeader = request.headers.cookie;
    if (!cookieHeader) return null;

    for (const part of cookieHeader.split(";")) {
      const [name, ...rest] = part.trim().split("=");
      if (name === SESSION_COOKIE || name === LEGACY_SESSION_COOKIE) {
        try {
          const token = decodeURIComponent(rest.join("="));
          if (token) return token;
        } catch {
          // A malformed cookie cannot authorize the request.
        }
      }
    }

    return null;
  }

  isAuthenticated(request: FastifyRequest): boolean {
    if (!this.isPasswordRequired()) return true;
    const token = this.getSessionToken(request);
    return token ? this.verifySessionToken(token) : false;
  }

  sessionCookie(token: string): string {
    return this.allSessionCookies(token)[0]!;
  }

  allSessionCookies(token: string, secure = false): string[] {
    const maxAge = TV_SESSION_TOKEN.test(token)
      ? TV_COOKIE_MAX_AGE_SECONDS
      : Math.floor(SESSION_TTL_MS / 1000);
    const value = encodeURIComponent(token);
    const attrs = `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
    return [
      `${SESSION_COOKIE}=${value}; ${attrs}`,
      `${LEGACY_SESSION_COOKIE}=${value}; ${attrs}`,
    ];
  }

  clearSessionCookie(): string {
    return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
  }

  clearLegacySessionCookie(): string {
    return `${LEGACY_SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
  }

  clearAllSessionCookies(): string[] {
    return [this.clearSessionCookie(), this.clearLegacySessionCookie()];
  }

  createCastToken(grant: CastTokenGrant): string {
    const payload = {
      exp: Date.now() + CAST_TOKEN_TTL_MS,
      fid: grant.fileId,
      mt: grant.mediaType,
      sid: grant.subtitleId ?? null,
    };
    const data = Buffer.from(JSON.stringify(payload)).toString("base64url");
    const sig = crypto
      .createHmac("sha256", this.sessionSecret)
      .update(data)
      .digest("base64url");
    return `${data}.${sig}`;
  }

  verifyCastToken(token: string, target: string): boolean {
    if (!token || token.length > 2048) return false;
    const parts = token.split(".");
    if (parts.length !== 2) return false;
    const [data, sig] = parts;
    if (!data || !sig) return false;

    const expected = crypto
      .createHmac("sha256", this.sessionSecret)
      .update(data)
      .digest("base64url");

    try {
      if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
        return false;
      }
    } catch {
      return false;
    }

    let payload: {
      exp?: number;
      fid?: number;
      mt?: string;
      sid?: number | null;
    };
    try {
      payload = JSON.parse(
        Buffer.from(data, "base64url").toString("utf-8"),
      ) as typeof payload;
    } catch {
      return false;
    }

    if (
      typeof payload.exp !== "number" ||
      !Number.isFinite(payload.exp) ||
      payload.exp <= Date.now()
    ) {
      return false;
    }
    if (
      typeof payload.fid !== "number" ||
      !Number.isSafeInteger(payload.fid) ||
      payload.fid <= 0 ||
      (payload.mt !== "movie" && payload.mt !== "episode")
    ) {
      return false;
    }

    let targetUrl: URL;
    try {
      targetUrl = new URL(target, "http://localhost");
    } catch {
      return false;
    }

    const streamMatch = targetUrl.pathname.match(
      /^\/api\/stream\/(\d+)(?:\/hls\/[A-Za-z0-9._-]+)?$/,
    );
    if (streamMatch) {
      const requestedType = targetUrl.searchParams.get("type") ?? "movie";
      return parseInt(streamMatch[1], 10) === payload.fid && requestedType === payload.mt;
    }

    const subtitleMatch = targetUrl.pathname.match(/^\/api\/subtitles\/(\d+)$/);
    if (subtitleMatch) {
      const subtitleId = parseInt(subtitleMatch[1], 10);
      return payload.sid === subtitleId;
    }

    return false;
  }
}

/** Read-only API paths Next.js may fetch during SSR/ISR (localhost or internal header). */
export function isInternalNextApiPath(pathname: string): boolean {
  if (pathname.startsWith("/api/images/")) {
    return true;
  }

  if (
    pathname === "/api/media/ids" ||
    pathname === "/api/home" ||
    pathname === "/api/libraries" ||
    pathname === "/api/decks" ||
    pathname === "/api/favorites" ||
    pathname === "/api/continue-watching" ||
    pathname === "/api/recent"
  ) {
    return true;
  }

  return (
    /^\/api\/media\/\d+(?:\/related)?$/.test(pathname) ||
    /^\/api\/libraries\/\d+\/items$/.test(pathname) ||
    /^\/api\/decks\/\d+(?:\/items)?$/.test(pathname)
  );
}

export function isInternalMediaApiRequest(
  pathname: string,
  headers: Record<string, string | string[] | undefined>,
): boolean {
  if (!isInternalNextApiPath(pathname)) return false;
  const token =
    headers[MEDIA_INTERNAL_HEADER] ?? headers[MEDIA_INTERNAL_HEADER.toLowerCase()];
  const value = Array.isArray(token) ? token[0] : token;
  return mediaInternalTokenMatches(typeof value === "string" ? value : null);
}

export function isPublicPath(pathname: string, passwordRequired: boolean): boolean {
  if (
    pathname === "/api/health" ||
    pathname === "/api/auth/status" ||
    pathname === "/api/auth/login" ||
    pathname === "/api/auth/logout" ||
    // Opaque hashed artwork files — required so Next `/_next/image` can fetch
    // without a browser session cookie (optimizer does not forward auth).
    pathname.startsWith("/api/images/")
  ) {
    return true;
  }

  if (!passwordRequired && pathname === "/api/settings/password") {
    return true;
  }

  if (
    !passwordRequired &&
    (pathname === "/api/settings" ||
      pathname.startsWith("/api/browse"))
  ) {
    return true;
  }

  return false;
}

export function isCastMediaPath(pathname: string): boolean {
  return (
    /^\/api\/stream\/\d+(?:\/hls\/[A-Za-z0-9._-]+)?$/.test(pathname) ||
    /^\/api\/subtitles\/\d+$/.test(pathname)
  );
}
