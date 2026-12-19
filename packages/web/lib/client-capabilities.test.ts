import { describe, expect, it, vi } from "vitest";
import { detectClientCapabilities } from "./client-capabilities";

function probeEnvironment(supported: Set<string>, decodingAllows?: (mime: string) => boolean) {
  return {
    canPlayType: vi.fn((mime: string) => (supported.has(mime) ? "probably" : "")),
    isTypeSupported: vi.fn((mime: string) => supported.has(mime)),
    decodingInfo: vi.fn(async (config: Record<string, unknown>) => {
      const media = (config.video ?? config.audio) as { contentType?: string } | undefined;
      const mime = media?.contentType ?? "";
      return { supported: decodingAllows ? decodingAllows(mime) : true };
    }),
  };
}

describe("detectClientCapabilities", () => {
  it("reports the runtime probe's codecs, containers, and HLS support", async () => {
    const supported = new Set([
      'video/mp4; codecs="avc1.640028"',
      'video/mp4; codecs="hvc1.1.6.L93.B0"',
      'audio/mp4; codecs="mp4a.40.2"',
      'audio/mp4; codecs="ec-3"',
      'video/mp4; codecs="vp9, opus"',
      "video/quicktime",
      "application/vnd.apple.mpegurl",
    ]);
    const caps = await detectClientCapabilities({
      platform: "web",
      environment: probeEnvironment(supported),
    });

    expect(caps.videoCodecs).toEqual(["h264", "hevc"]);
    expect(caps.audioCodecs).toEqual(["aac", "eac3"]);
    expect(caps.containers).toEqual(["mp4", "m4v", "mov"]);
    expect(caps.hls).toBe(true);
    expect(caps.mediaSource).toBe(true);
    expect(caps.mediaCapabilities).toBe(true);
  });

  it("lets MediaCapabilities veto a codec that canPlayType merely accepts", async () => {
    const supported = new Set([
      'video/mp4; codecs="avc1.640028"',
      'video/mp4; codecs="hvc1.1.6.L93.B0"',
      'audio/mp4; codecs="mp4a.40.2"',
    ]);
    const caps = await detectClientCapabilities({
      environment: probeEnvironment(
        supported,
        (mime) => !mime.includes("hvc1"),
      ),
    });
    expect(caps.videoCodecs).toEqual(["h264"]);
    expect(caps.audioCodecs).toEqual(["aac"]);
    expect(caps.containers).toEqual(["mp4", "m4v"]);
  });

  it("falls back to native support if decodingInfo rejects an individual MIME", async () => {
    const supported = new Set([
      'video/mp4; codecs="avc1.640028"',
      'audio/mp4; codecs="mp4a.40.2"',
    ]);
    const env = probeEnvironment(supported);
    env.decodingInfo.mockRejectedValue(new Error("not supported"));
    const caps = await detectClientCapabilities({ environment: env });
    expect(caps.videoCodecs).toContain("h264");
    expect(caps.audioCodecs).toContain("aac");
  });

  it("marks a TV platform without reporting browser capabilities", async () => {
    const caps = await detectClientCapabilities({
      platform: "tv",
      environment: probeEnvironment(new Set()),
    });
    expect(caps.platform).toBe("tv");
    expect(caps.videoCodecs).toEqual([]);
    expect(caps.hls).toBe(false);
  });
});
