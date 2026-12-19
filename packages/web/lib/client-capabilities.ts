import {
  createClientCapabilities,
  type ClientCapabilities,
} from "@media-app/shared";

interface MediaDecodingInfo {
  supported?: boolean;
  smooth?: boolean;
}

interface CapabilityProbeEnvironment {
  canPlayType: (mime: string) => string;
  isTypeSupported?: (mime: string) => boolean;
  decodingInfo?: (configuration: Record<string, unknown>) => Promise<MediaDecodingInfo>;
}

type DetectionOptions = {
  platform?: "web" | "tv";
  environment?: CapabilityProbeEnvironment;
};

const VIDEO_PROBES: Array<{
  codec: string;
  mime: string;
  width: number;
  height: number;
  bitrate: number;
}> = [
  { codec: "h264", mime: 'video/mp4; codecs="avc1.640028"', width: 1920, height: 1080, bitrate: 8_000_000 },
  { codec: "hevc", mime: 'video/mp4; codecs="hvc1.1.6.L93.B0"', width: 1920, height: 1080, bitrate: 10_000_000 },
  { codec: "vp9", mime: 'video/webm; codecs="vp09.00.40.08"', width: 1920, height: 1080, bitrate: 8_000_000 },
  { codec: "av1", mime: 'video/mp4; codecs="av01.0.08M.08"', width: 1920, height: 1080, bitrate: 8_000_000 },
  { codec: "mpeg4", mime: 'video/mp4; codecs="mp4v.20.9"', width: 720, height: 480, bitrate: 2_000_000 },
];

const AUDIO_PROBES: Array<{
  codec: string;
  mime: string;
}> = [
  { codec: "aac", mime: 'audio/mp4; codecs="mp4a.40.2"' },
  { codec: "mp3", mime: "audio/mpeg" },
  { codec: "ac3", mime: 'audio/mp4; codecs="ac-3"' },
  { codec: "eac3", mime: 'audio/mp4; codecs="ec-3"' },
  { codec: "truehd", mime: 'audio/mp4; codecs="mlpa"' },
  { codec: "dts", mime: 'audio/mp4; codecs="dtsc"' },
  { codec: "flac", mime: 'audio/mp4; codecs="fLaC"' },
  { codec: "opus", mime: 'audio/webm; codecs="opus"' },
  { codec: "vorbis", mime: 'audio/webm; codecs="vorbis"' },
  { codec: "pcm", mime: 'audio/wav; codecs="1"' },
];

function browserProbeEnvironment(): CapabilityProbeEnvironment | null {
  if (typeof document === "undefined" || typeof navigator === "undefined") return null;
  const video = document.createElement("video");
  const mediaSourceCtor =
    (window as typeof window & { ManagedMediaSource?: typeof MediaSource }).MediaSource ??
    (window as typeof window & { ManagedMediaSource?: typeof MediaSource }).ManagedMediaSource;
  const decodingInfo = navigator.mediaCapabilities?.decodingInfo?.bind(
    navigator.mediaCapabilities,
  );
  return {
    canPlayType: (mime) => {
      try {
        return video.canPlayType(mime);
      } catch {
        return "";
      }
    },
    isTypeSupported: mediaSourceCtor
      ? (mime) => {
          try {
            return mediaSourceCtor.isTypeSupported(mime);
          } catch {
            return false;
          }
        }
      : undefined,
    decodingInfo: decodingInfo
      ? (configuration) => decodingInfo(configuration as unknown as MediaDecodingConfiguration)
      : undefined,
  };
}

async function probePlayback(
  environment: CapabilityProbeEnvironment,
  mime: string,
  kind: "video" | "audio",
): Promise<boolean> {
  const nativeSupport =
    environment.canPlayType(mime) !== "" ||
    Boolean(environment.isTypeSupported?.(mime));
  if (!nativeSupport) return false;

  if (!environment.decodingInfo) return true;
  try {
    const configuration = kind === "video"
      ? {
          type: "file",
          video: {
            contentType: mime,
            width: 1920,
            height: 1080,
            bitrate: 8_000_000,
            framerate: 30,
          },
        }
      : {
          type: "media",
          audio: {
            contentType: mime,
            channels: "2",
            bitrate: 384_000,
            samplerate: 48_000,
          },
        };
    const result = await environment.decodingInfo(configuration);
    return result.supported !== false;
  } catch {
    // Some browsers expose MediaCapabilities but reject individual MIME forms.
    return true;
  }
}

const detectionCache = new Map<string, Promise<ClientCapabilities>>();

export async function detectClientCapabilities(
  options: DetectionOptions = {},
): Promise<ClientCapabilities> {
  const platform = options.platform ?? "web";
  if (!options.environment) {
    const cached = detectionCache.get(platform);
    if (cached) return cached;
  }

  const detect = async (): Promise<ClientCapabilities> => {
    const environment = options.environment ?? browserProbeEnvironment();
    if (!environment) {
      return createClientCapabilities({
        videoCodecs: ["h264"],
        audioCodecs: ["aac", "mp3"],
        containers: ["mp4", "m4v"],
        hls: false,
        mediaSource: false,
        mediaCapabilities: false,
        platform,
      });
    }

    const [videoResults, audioResults] = await Promise.all([
      Promise.all(
        VIDEO_PROBES.map(async (probe) => ({
          codec: probe.codec,
          supported: await probePlayback(environment, probe.mime, "video"),
        })),
      ),
      Promise.all(
        AUDIO_PROBES.map(async (probe) => ({
          codec: probe.codec,
          supported: await probePlayback(environment, probe.mime, "audio"),
        })),
      ),
    ]);

    const videoCodecs = videoResults.filter((entry) => entry.supported).map((entry) => entry.codec);
    const audioCodecs = audioResults.filter((entry) => entry.supported).map((entry) => entry.codec);
    const containers: string[] = [];
    const hasMp4 = videoCodecs.includes("h264") && audioCodecs.some((codec) =>
      codec === "aac" || codec === "mp3",
    );
    if (hasMp4) {
      containers.push("mp4", "m4v");
      if (environment.canPlayType("video/quicktime") !== "") containers.push("mov");
    }
    if (
      environment.canPlayType('video/webm; codecs="vp9, opus"') !== "" ||
      environment.isTypeSupported?.('video/webm; codecs="vp9, opus"')
    ) {
      containers.push("webm");
    }
    if (environment.canPlayType("video/x-matroska") !== "") containers.push("mkv");

    return createClientCapabilities({
      videoCodecs,
      audioCodecs,
      containers,
      hls: environment.canPlayType("application/vnd.apple.mpegurl") !== "",
      mediaSource: Boolean(environment.isTypeSupported),
      mediaCapabilities: Boolean(environment.decodingInfo),
      platform,
    });
  };

  if (options.environment) return detect();
  const promise = detect();
  detectionCache.set(platform, promise);
  try {
    return await promise;
  } catch (err) {
    detectionCache.delete(platform);
    throw err;
  }
}

export function resetClientCapabilitiesCache(): void {
  detectionCache.clear();
}
