import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createCastLoadRequest,
  formatCastError,
  getCastButtonState,
  isCastBrowser,
  type CastMediaOptions,
} from "./cast";

class MockMediaInfo {
  contentId: string;
  contentType: string;
  streamType = "";
  duration?: number | null;
  hlsSegmentFormat?: string;
  hlsVideoSegmentFormat?: string;
  metadata: CastGenericMediaMetadata = {};
  tracks?: CastTrack[];
  activeTrackIds?: number[];
  constructor(contentId: string, contentType: string) {
    this.contentId = contentId;
    this.contentType = contentType;
  }
}

class MockLoadRequest {
  media: MockMediaInfo;
  autoplay?: boolean;
  currentTime?: number;
  activeTrackIds?: number[];
  constructor(media: MockMediaInfo) {
    this.media = media;
  }
}

class MockTrack {
  trackId: number;
  type: string;
  trackContentId = "";
  trackContentType = "";
  subtype = "";
  name = "";
  language = "";
  constructor(trackId: number, type: string) {
    this.trackId = trackId;
    this.type = type;
  }
}

beforeEach(() => {
  vi.stubGlobal("chrome", {
    cast: {
      media: {
        MediaInfo: MockMediaInfo,
        GenericMediaMetadata: class {},
        LoadRequest: MockLoadRequest,
        Track: MockTrack,
        StreamType: { BUFFERED: "BUFFERED", LIVE: "LIVE" },
        TrackType: { TEXT: "TEXT", AUDIO: "AUDIO", VIDEO: "VIDEO" },
        TextTrackType: {
          SUBTITLES: "SUBTITLES",
          CAPTIONS: "CAPTIONS",
          DESCRIPTIONS: "DESCRIPTIONS",
          CHAPTERS: "CHAPTERS",
          METADATA: "METADATA",
        },
        HlsSegmentFormat: { TS: "TS", FMP4: "FMP4" },
        HlsVideoSegmentFormat: { MPEG2_TS: "MPEG2_TS", FMP4: "FMP4" },
      },
    },
  } as unknown as typeof chrome);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const hlsOptions: CastMediaOptions = {
  contentUrl:
    "https://media.example.com/media-app/api/stream/12/hls/master.m3u8?type=episode&quality=720p&start=45&cast=1&castToken=abc",
  contentType: "application/vnd.apple.mpegurl",
  title: "Test Episode",
  durationSeconds: 1830.5,
  posterUrl: "https://media.example.com/media-app/api/images/poster.jpg",
  subtitleUrl: "https://media.example.com/media-app/api/subtitles/7?castToken=abc",
  subtitleLanguage: "en",
  startTime: 45,
};

describe("createCastLoadRequest", () => {
  it("loads the public HTTPS HLS URL directly with duration and segment hints", () => {
    const request = createCastLoadRequest(hlsOptions);
    expect(request.media.contentId).toBe(hlsOptions.contentUrl);
    expect(request.media.contentType).toBe("application/vnd.apple.mpegurl");
    expect(request.media.streamType).toBe("BUFFERED");
    expect(request.media.duration).toBe(1830.5);
    expect(request.media.hlsSegmentFormat).toBe("TS");
    expect(request.media.hlsVideoSegmentFormat).toBe("MPEG2_TS");
    expect(request.media.metadata.title).toBe("Test Episode");
    expect(request.media.metadata.images).toEqual([{ url: hlsOptions.posterUrl }]);
    expect(request.autoplay).toBe(true);
    // HLS cast sessions already encode the resume time in their playlist URL.
    expect(request.currentTime).toBeUndefined();
  });

  it("attaches the prepared WebVTT subtitle as an active Cast text track", () => {
    const request = createCastLoadRequest(hlsOptions);
    expect(request.media.tracks).toHaveLength(1);
    expect(request.media.tracks?.[0]).toMatchObject({
      trackId: 1,
      type: "TEXT",
      trackContentId: hlsOptions.subtitleUrl,
      trackContentType: "text/vtt",
      subtype: "SUBTITLES",
      name: "Subtitles (en)",
      language: "en",
    });
    expect(request.activeTrackIds).toEqual([1]);
  });

  it("uses the load request resume time for direct-play MP4 without HLS hints", () => {
    const request = createCastLoadRequest({
      contentUrl: "https://media.example.com/media-app/api/stream/4?type=movie&castToken=abc",
      contentType: "video/mp4",
      title: "Test Movie",
      durationSeconds: 5400,
      startTime: 123,
    });
    expect(request.currentTime).toBe(123);
    expect(request.media.duration).toBe(5400);
    expect(request.media.hlsSegmentFormat).toBeUndefined();
    expect(request.media.hlsVideoSegmentFormat).toBeUndefined();
    expect(request.media.tracks).toBeUndefined();
    expect(request.activeTrackIds).toBeUndefined();
  });

  it("omits an unknown duration and accepts missing optional metadata", () => {
    const request = createCastLoadRequest({
      contentUrl: "https://media.example.com/media-app/api/stream/4?castToken=abc",
      contentType: "video/mp4",
      title: "No Metadata",
      durationSeconds: null,
      posterUrl: null,
      subtitleUrl: null,
    });
    expect(request.media.duration).toBeUndefined();
    expect(request.media.metadata.images).toBeUndefined();
    expect(request.currentTime).toBeUndefined();
  });
});

describe("isCastBrowser", () => {
  it("supports Cast-capable Chrome on Android but not iOS Chrome", () => {
    vi.stubGlobal("navigator", {
      userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36",
    });
    expect(isCastBrowser()).toBe(true);

    vi.stubGlobal("navigator", {
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/158.0.0.0 Mobile/15E148 Safari/604.1",
    });
    expect(isCastBrowser()).toBe(false);
  });
});

describe("getCastButtonState", () => {
  it("is safe before the Cast SDK global exists", () => {
    expect(getCastButtonState(null)).toEqual({
      connected: false,
      connecting: false,
      noDevices: false,
      discovering: true,
    });
  });

  it("maps the SDK CastState values without throwing", () => {
    const original = window.cast;
    window.cast = {
      framework: {
        CastState: {
          NO_DEVICES_AVAILABLE: "NO_DEVICES_AVAILABLE",
          NOT_CONNECTED: "NOT_CONNECTED",
          CONNECTING: "CONNECTING",
          CONNECTED: "CONNECTED",
        },
      },
    } as unknown as Window["cast"];
    try {
      expect(getCastButtonState("NO_DEVICES_AVAILABLE")).toEqual({
        connected: false,
        connecting: false,
        noDevices: true,
        discovering: false,
      });
      expect(getCastButtonState("CONNECTING").connecting).toBe(true);
      expect(getCastButtonState("CONNECTED").connected).toBe(true);
      expect(getCastButtonState("NOT_CONNECTED")).toEqual({
        connected: false,
        connecting: false,
        noDevices: false,
        discovering: false,
      });
    } finally {
      window.cast = original;
    }
  });
});

describe("formatCastError", () => {
  it("distinguishes session failures from media load failures", () => {
    const session = formatCastError("session_error");
    expect(session.message).toMatch(/Couldn't connect to Chromecast/);
    expect(session.message).not.toMatch(/couldn't load the video/i);

    const load = formatCastError(
      { code: "load_media_failed", description: "receiver detail" },
      "https://media.example.com/media-app/api/stream/12/hls/master.m3u8?castToken=secret",
    );
    expect(load.message).toContain("Chromecast couldn't load the video.");
    expect(load.message).toContain(
      "Tried https://media.example.com/media-app/api/stream/12/hls/master.m3u8.",
    );
    expect(load.message).toContain("trusts its certificate");
    expect(load.message).not.toContain("secret");
  });

  it("reports cancel and timeout without blaming the media URL", () => {
    expect(formatCastError("cancel").message).toBe("Cast cancelled.");
    expect(formatCastError("timeout").message).toBe("Cast timed out. Try again.");
  });
});
