import { describe, expect, it } from "vitest";
import {
  CLIENT_CAPABILITIES_VERSION,
  createClientCapabilities,
  parseClientCapabilities,
  serializeClientCapabilities,
} from "./client-capabilities.js";
import {
  clientSupportsAudioCodec,
  clientSupportsContainer,
  clientSupportsVideoCodec,
  resolveClientPlaybackMode,
} from "./direct-play.js";

const SAFARI_LIKE = createClientCapabilities({
  videoCodecs: ["h264", "hevc"],
  audioCodecs: ["aac", "ac3", "eac3"],
  containers: ["mp4", "mov", "m4v"],
  hls: true,
  mediaSource: true,
  mediaCapabilities: true,
  maxVideoHeight: 2160,
  platform: "web",
});

describe("client capability serialization", () => {
  it("round-trips versioned capabilities and normalizes entries", () => {
    const parsed = parseClientCapabilities(serializeClientCapabilities(SAFARI_LIKE));
    expect(parsed).not.toBeNull();
    expect(parsed?.version).toBe(CLIENT_CAPABILITIES_VERSION);
    expect(parsed?.videoCodecs).toEqual(["h264", "hevc"]);
    expect(parsed?.containers).toEqual(["mp4", "mov", "m4v"]);
  });

  it("drops malformed and wrong-version payloads", () => {
    expect(parseClientCapabilities("not json")).toBeNull();
    expect(parseClientCapabilities(JSON.stringify({ version: 99 }))).toBeNull();
    expect(parseClientCapabilities({ version: 1, videoCodecs: "h264" })).toEqual(
      createClientCapabilities({}),
    );
  });

  it("deduplicates and drops unsafe capability tokens", () => {
    const caps = createClientCapabilities({
      videoCodecs: ["H264", "h264", "../bad", "hevc", ""],
      audioCodecs: ["AAC", "aac", "<script>"],
    });
    expect(caps.videoCodecs).toEqual(["h264", "hevc"]);
    expect(caps.audioCodecs).toEqual(["aac"]);
  });
});

describe("dynamic client playback resolution", () => {
  it("uses reported codec and container support instead of the static browser list", () => {
    expect(
      resolveClientPlaybackMode({
        capabilities: SAFARI_LIKE,
        videoCodec: "hevc",
        audioCodec: "eac3",
        fileName: "movie.mp4",
        sourceHeight: 2160,
        transcodingEnabled: true,
      }),
    ).toBe("direct");
  });

  it("remuxes a copyable video when only audio is unsupported", () => {
    const chrome = createClientCapabilities({
      videoCodecs: ["h264", "vp9", "av1"],
      audioCodecs: ["aac", "mp3", "opus", "vorbis"],
      containers: ["mp4", "webm"],
    });
    expect(
      resolveClientPlaybackMode({
        capabilities: chrome,
        videoCodec: "h264",
        audioCodec: "ac3",
        fileName: "movie.mp4",
        transcodingEnabled: true,
      }),
    ).toBe("remux");
    expect(
      resolveClientPlaybackMode({
        capabilities: chrome,
        videoCodec: "hevc",
        audioCodec: "aac",
        fileName: "movie.mp4",
        transcodingEnabled: true,
      }),
    ).toBe("transcode");
  });

  it("transcodes when the video codec cannot be copied into HLS", () => {
    const chrome = createClientCapabilities({
      videoCodecs: ["h264"],
      audioCodecs: ["aac"],
      containers: ["mp4"],
    });
    expect(
      resolveClientPlaybackMode({
        capabilities: chrome,
        videoCodec: "mpeg4",
        audioCodec: "aac",
        fileName: "movie.avi",
        transcodingEnabled: true,
      }),
    ).toBe("transcode");
  });

  it("honors reported container and resolution limits", () => {
    expect(clientSupportsContainer(SAFARI_LIKE, "movie.mkv")).toBe(false);
    expect(clientSupportsContainer(SAFARI_LIKE, "movie.mp4")).toBe(true);
    expect(clientSupportsVideoCodec(SAFARI_LIKE, "hevc", 4320)).toBe(false);
    expect(clientSupportsAudioCodec(SAFARI_LIKE, "mp4a.40.2")).toBe(true);
  });

  it("falls back to the static allowlist when no probe was sent", () => {
    expect(
      resolveClientPlaybackMode({
        videoCodec: "h264",
        audioCodec: "aac",
        transcodingEnabled: true,
        fileName: "movie.mp4",
      }),
    ).toBe("direct");
  });
});
