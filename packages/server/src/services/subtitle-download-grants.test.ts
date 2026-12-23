import { describe, expect, it } from "vitest";
import {
  SUBTITLE_DOWNLOAD_GRANT_TTL_MS,
  SubtitleDownloadGrantStore,
} from "./subtitle-download-grants.js";

describe("SubtitleDownloadGrantStore", () => {
  it("issues one-time credentials bound to profile, media, and provider", () => {
    const store = new SubtitleDownloadGrantStore(() => 1_000);
    const token = store.issue({
      profileId: 3,
      provider: "wyzie",
      targetFileId: 40,
      targetType: "movie",
      sourceUrl: "https://download.example/subtitle.srt",
      sourceId: "wyzie-1",
      language: "en",
      release: "Example",
    });

    expect(
      store.take(token, {
        profileId: 1,
        provider: "wyzie",
        targetFileId: 40,
        targetType: "movie",
      }),
    ).toBeNull();
    expect(
      store.take(token, {
        profileId: 3,
        provider: "wyzie",
        targetFileId: 41,
        targetType: "movie",
      }),
    ).toBeNull();

    expect(
      store.take(token, {
        profileId: 3,
        provider: "wyzie",
        targetFileId: 40,
        targetType: "movie",
      }),
    ).toMatchObject({
      provider: "wyzie",
      sourceUrl: "https://download.example/subtitle.srt",
      language: "en",
      release: "Example",
    });
    expect(
      store.take(token, {
        profileId: 3,
        provider: "wyzie",
        targetFileId: 40,
        targetType: "movie",
      }),
    ).toBeNull();
  });

  it("expires stale grants and rejects malformed tokens", () => {
    let now = 5_000;
    const store = new SubtitleDownloadGrantStore(() => now);
    const token = store.issue({
      profileId: 1,
      provider: "opensubtitles",
      targetFileId: 10,
      targetType: "movie",
      sourceFileId: 99,
      sourceId: "99",
      language: "en",
      release: "Example",
    });

    expect(store.take("not-a-token", {
      profileId: 1,
      targetFileId: 10,
      targetType: "movie",
    })).toBeNull();
    now += SUBTITLE_DOWNLOAD_GRANT_TTL_MS;
    expect(store.take(token, {
      profileId: 1,
      targetFileId: 10,
      targetType: "movie",
    })).toBeNull();
  });
});
