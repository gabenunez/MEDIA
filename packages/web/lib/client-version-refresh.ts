export const CLIENT_VERSION_POLL_MS = 60_000;
export const CLIENT_VERSION_RELOAD_GUARD_MS = 10 * 60_000;
export const CLIENT_VERSION_RELOAD_GUARD_KEY = "media-tv-version-reload";

export function shouldReloadForServerVersion(
  clientVersion: string,
  serverVersion: unknown,
): boolean {
  if (!clientVersion.trim() || clientVersion === "dev") return false;
  if (typeof serverVersion !== "string" || !serverVersion.trim()) return false;
  return clientVersion.trim() !== serverVersion.trim();
}

export function versionReloadGuardAllows(
  rawGuard: string | null,
  serverVersion: string,
  now = Date.now(),
): boolean {
  if (!rawGuard) return true;
  const separator = rawGuard.lastIndexOf(":");
  if (separator <= 0) return true;
  const guardedVersion = rawGuard.slice(0, separator);
  const guardedAt = Number(rawGuard.slice(separator + 1));
  if (guardedVersion !== serverVersion || !Number.isFinite(guardedAt)) return true;
  return now - guardedAt >= CLIENT_VERSION_RELOAD_GUARD_MS;
}

export function versionReloadGuardValue(
  serverVersion: string,
  now = Date.now(),
): string {
  return `${serverVersion}:${now}`;
}
