import { describe, expect, it } from "vitest";
import { isChildBlockedApiPath } from "./api-authorization.js";

describe("child API authorization", () => {
  it("blocks server-wide settings, metadata, update, and library mutations", () => {
    expect(isChildBlockedApiPath("/api/settings", "GET")).toBe(true);
    expect(isChildBlockedApiPath("/api/settings/transcode-sessions/stop-all", "POST")).toBe(true);
    expect(isChildBlockedApiPath("/api/updates/apply", "POST")).toBe(true);
    expect(isChildBlockedApiPath("/api/background-jobs", "GET")).toBe(true);
    expect(isChildBlockedApiPath("/api/metadata/search", "GET")).toBe(true);
    expect(isChildBlockedApiPath("/api/libraries", "POST")).toBe(true);
    expect(isChildBlockedApiPath("/api/decks/4", "PATCH")).toBe(true);
  });

  it("blocks library-wide subtitle substitutions and deletion", () => {
    expect(isChildBlockedApiPath("/api/subtitles/download", "POST")).toBe(true);
    expect(isChildBlockedApiPath("/api/subtitles/42", "DELETE")).toBe(true);
    expect(isChildBlockedApiPath("/api/subtitles/list", "GET")).toBe(false);
    expect(isChildBlockedApiPath("/api/subtitles/search", "GET")).toBe(false);
    expect(isChildBlockedApiPath("/api/subtitles/42", "GET")).toBe(false);
  });

  it("keeps per-profile actions and switching available to kids profiles", () => {
    expect(isChildBlockedApiPath("/api/profiles", "GET")).toBe(false);
    expect(isChildBlockedApiPath("/api/profiles/3/switch", "POST")).toBe(false);
    expect(isChildBlockedApiPath("/api/profiles/3/exclusions", "PUT")).toBe(true);
    expect(isChildBlockedApiPath("/api/favorites", "POST")).toBe(false);
    expect(isChildBlockedApiPath("/api/watch-progress", "POST")).toBe(false);
  });
});
