import { describe, expect, it } from "vitest";
import {
  CLIENT_VERSION_RELOAD_GUARD_MS,
  shouldReloadForServerVersion,
  versionReloadGuardAllows,
  versionReloadGuardValue,
} from "./client-version-refresh";

describe("TV client version refresh", () => {
  it("reloads only when a built client differs from the server release", () => {
    expect(shouldReloadForServerVersion("1.1.7-beta.11", "1.1.7-beta.12")).toBe(true);
    expect(shouldReloadForServerVersion("1.1.7-beta.11", "1.1.7-beta.11")).toBe(false);
    expect(shouldReloadForServerVersion("dev", "1.1.7-beta.12")).toBe(false);
    expect(shouldReloadForServerVersion("1.1.7-beta.11", null)).toBe(false);
  });

  it("does not loop when a stale server keeps returning the old document", () => {
    const now = 1_800_000;
    const guard = versionReloadGuardValue("1.1.7-beta.12", now);
    expect(versionReloadGuardAllows(guard, "1.1.7-beta.12", now + 1_000)).toBe(false);
    expect(
      versionReloadGuardAllows(guard, "1.1.7-beta.12", now + CLIENT_VERSION_RELOAD_GUARD_MS),
    ).toBe(true);
    expect(versionReloadGuardAllows(guard, "1.1.7-beta.13", now + 1_000)).toBe(true);
  });
});
