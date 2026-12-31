import { execFile } from "node:child_process";
import fs from "node:fs";
import { promisify } from "node:util";
import {
  HARDWARE_ACCELERATION_BACKENDS,
  type HardwareAccelerationBackend,
  type ResolvedHardwareAccelerationBackend,
  type TranscodingConfig,
} from "@media-app/shared";

const CAPABILITY_CACHE_MS = 5 * 60 * 1000;
const COMMAND_TIMEOUT_MS = 12_000;
const COMMAND_MAX_BUFFER = 2 * 1024 * 1024;
const DEFAULT_VAAPI_DEVICE = "/dev/dri/renderD128";
const execFileAsync = promisify(execFile);

type HardwareBackend = Exclude<ResolvedHardwareAccelerationBackend, "none">;
export type VideoEncoderCodec = "h264" | "hevc";

export interface HardwareCommandResult {
  stdout: string;
  stderr: string;
}

export type HardwareCommandRunner = (
  command: string,
  args: string[],
  options?: { timeout?: number },
) => Promise<HardwareCommandResult>;

export interface HardwareAccelerationReport {
  requested: HardwareAccelerationBackend;
  active: ResolvedHardwareAccelerationBackend;
  encoder: string;
  hevcEncoder: string | null;
  /** True only when the active hardware encoder passed a real 4K encode probe. */
  supports4K: boolean;
  available: HardwareBackend[];
  device: string | null;
  reason: string | null;
}

export interface HardwareVideoEncoderPlan {
  backend: HardwareBackend;
  codec: VideoEncoderCodec;
  encoder: string;
  inputArgs: string[];
  filter: string;
  codecArgs: string[];
}

export interface HardwareEncodePlanOptions {
  backend: HardwareAccelerationBackend;
  codec: VideoEncoderCodec;
  baseFilter: string;
  targetBitrateKbps: number;
  maxBitrateKbps: number;
  bufferSizeKbps: number;
  segmentDuration?: number | null;
  device?: string | null;
  fast?: boolean;
  /** Require a hardware encoder that passed the 4K capability probe. */
  require4K?: boolean;
}

interface BackendSpec {
  h264: string;
  hevc: string;
  hwaccel: string;
  platforms: NodeJS.Platform[];
  requiresRenderDevice: boolean;
}

const BACKEND_SPECS: Record<HardwareBackend, BackendSpec> = {
  videotoolbox: {
    h264: "h264_videotoolbox",
    hevc: "hevc_videotoolbox",
    hwaccel: "videotoolbox",
    platforms: ["darwin"],
    requiresRenderDevice: false,
  },
  vaapi: {
    h264: "h264_vaapi",
    hevc: "hevc_vaapi",
    hwaccel: "vaapi",
    platforms: ["linux"],
    requiresRenderDevice: true,
  },
  qsv: {
    h264: "h264_qsv",
    hevc: "hevc_qsv",
    hwaccel: "qsv",
    platforms: ["linux", "win32"],
    requiresRenderDevice: true,
  },
  nvenc: {
    h264: "h264_nvenc",
    hevc: "hevc_nvenc",
    hwaccel: "cuda",
    platforms: ["linux", "win32"],
    requiresRenderDevice: false,
  },
  amf: {
    h264: "h264_amf",
    hevc: "hevc_amf",
    hwaccel: "d3d11va",
    platforms: ["win32"],
    requiresRenderDevice: false,
  },
};

const runtimeFailures = new Map<HardwareBackend, string>();
let capabilityCache: {
  key: string;
  checkedAt: number;
  report: HardwareAccelerationReport;
} | null = null;

function runDefaultCommand(
  command: string,
  args: string[],
  options?: { timeout?: number },
): Promise<HardwareCommandResult> {
  return execFileAsync(command, args, {
    timeout: options?.timeout ?? COMMAND_TIMEOUT_MS,
    maxBuffer: COMMAND_MAX_BUFFER,
  });
}

export function parseFfmpegHwaccels(output: string): Set<string> {
  const methods = new Set<string>();
  for (const line of output.split(/\r?\n/)) {
    const method = line.trim().toLowerCase();
    if (/^[a-z0-9_]+$/.test(method)) methods.add(method);
  }
  return methods;
}

export function parseFfmpegEncoders(output: string): Set<string> {
  const encoders = new Set<string>();
  for (const line of output.split(/\r?\n/)) {
    const match = line.match(/^\s*[VAS][A-Z.]{5}\s+([a-zA-Z0-9_]+)\s/);
    if (match) encoders.add(match[1]);
  }
  return encoders;
}

function hardwareCandidates(
  requested: HardwareAccelerationBackend,
  platform: NodeJS.Platform,
): HardwareBackend[] {
  if (requested !== "auto") {
    return requested === "none" ? [] : [requested];
  }
  if (platform === "darwin") return ["videotoolbox"];
  if (platform === "win32") return ["nvenc", "qsv", "amf"];
  return ["nvenc", "qsv", "vaapi"];
}

function deviceForBackend(
  backend: HardwareBackend,
  configuredDevice?: string | null,
): string | null {
  if (!BACKEND_SPECS[backend].requiresRenderDevice) return null;
  return configuredDevice?.trim() || DEFAULT_VAAPI_DEVICE;
}

function backendUnavailableReason(options: {
  backend: HardwareBackend;
  platform: NodeJS.Platform;
  hwaccels: Set<string>;
  encoders: Set<string>;
  device: string | null;
  deviceExists: (path: string) => boolean;
  failed?: string;
}): string | null {
  const spec = BACKEND_SPECS[options.backend];
  if (!spec.platforms.includes(options.platform)) {
    return `${options.backend} is not available on ${options.platform}`;
  }
  if (options.failed) return options.failed;
  if (!options.encoders.has(spec.h264)) {
    return `${spec.h264} is not included in this FFmpeg build`;
  }
  if (!options.hwaccels.has(spec.hwaccel)) {
    return `${spec.hwaccel} acceleration is not included in this FFmpeg build`;
  }
  if (
    options.device &&
    options.platform === "linux" &&
    !options.deviceExists(options.device)
  ) {
    return `render device ${options.device} was not found`;
  }
  return null;
}

export function buildHardwareSmokeTestArgs(
  backend: HardwareBackend,
  device?: string | null,
  size: { width: number; height: number } = { width: 64, height: 64 },
): string[] {
  const args = ["-hide_banner", "-loglevel", "error"];
  const resolvedDevice = deviceForBackend(backend, device);
  if (backend === "vaapi") {
    args.push(
      "-init_hw_device",
      `vaapi=va:${resolvedDevice ?? DEFAULT_VAAPI_DEVICE}`,
      "-filter_hw_device",
      "va",
    );
  }
  args.push(
    "-f",
    "lavfi",
    "-i",
    `color=c=black:s=${size.width}x${size.height}:r=1:d=0.2`,
  );
  const encoder = BACKEND_SPECS[backend].h264;
  if (backend === "vaapi") {
    args.push("-vf", "format=nv12,hwupload");
  } else if (backend === "qsv" || backend === "amf") {
    args.push("-pix_fmt", "nv12");
  } else if (backend === "videotoolbox") {
    args.push("-pix_fmt", "yuv420p", "-allow_sw", "0");
  } else {
    args.push("-pix_fmt", "yuv420p");
  }
  args.push("-c:v", encoder, "-f", "null", "-");
  return args;
}

function cleanFailureReason(error: unknown): string {
  const raw = error as { stderr?: unknown } | null;
  const stderr = typeof raw?.stderr === "string" ? raw.stderr : "";
  const message = stderr.trim() || (error instanceof Error ? error.message : String(error));
  const firstLine = message
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line && !line.startsWith("Command failed:")) ?? "hardware encoder test failed";
  return firstLine.slice(0, 240);
}

export interface DetectHardwareOptions {
  requested?: HardwareAccelerationBackend;
  device?: string | null;
  platform?: NodeJS.Platform;
  run?: HardwareCommandRunner;
  deviceExists?: (path: string) => boolean;
  failedBackends?: ReadonlyMap<HardwareBackend, string>;
}

/** Pure detection path with injectable commands so every backend can be tested without a GPU. */
export async function detectHardwareAcceleration(
  options: DetectHardwareOptions = {},
): Promise<HardwareAccelerationReport> {
  const requested = options.requested ?? "auto";
  if (requested === "none") {
    return {
      requested,
      active: "none",
      encoder: "libx264",
      hevcEncoder: null,
      supports4K: false,
      available: [],
      device: null,
      reason: "CPU encoding selected",
    };
  }

  const run = options.run ?? runDefaultCommand;
  const platform = options.platform ?? process.platform;
  const deviceExists = options.deviceExists ?? fs.existsSync;
  let hwaccels: Set<string>;
  let encoders: Set<string>;
  try {
    const [hwResult, encoderResult] = await Promise.all([
      run("ffmpeg", ["-hide_banner", "-hwaccels"]),
      run("ffmpeg", ["-hide_banner", "-encoders"]),
    ]);
    hwaccels = parseFfmpegHwaccels(hwResult.stdout);
    encoders = parseFfmpegEncoders(encoderResult.stdout);
  } catch (error) {
    return {
      requested,
      active: "none",
      encoder: "libx264",
      hevcEncoder: null,
      supports4K: false,
      available: [],
      device: null,
      reason: `FFmpeg hardware detection failed: ${cleanFailureReason(error)}`,
    };
  }

  const requestedOrder = hardwareCandidates(requested, platform);
  const available: HardwareBackend[] = [];
  const reasons: string[] = [];
  const tested = new Map<HardwareBackend, boolean>();

  for (const backend of requestedOrder) {
    const device = deviceForBackend(backend, options.device);
    const previousFailure = options.failedBackends?.get(backend) ?? runtimeFailures.get(backend);
    const unavailable = backendUnavailableReason({
      backend,
      platform,
      hwaccels,
      encoders,
      device,
      deviceExists,
      failed: previousFailure,
    });
    if (unavailable) {
      if (requested !== "auto" || previousFailure) reasons.push(unavailable);
      tested.set(backend, false);
      continue;
    }
    try {
      await run("ffmpeg", buildHardwareSmokeTestArgs(backend, device), {
        timeout: COMMAND_TIMEOUT_MS,
      });
      tested.set(backend, true);
      available.push(backend);
    } catch (error) {
      tested.set(backend, false);
      if (requested !== "auto") reasons.push(`${backend}: ${cleanFailureReason(error)}`);
    }
  }

  const orderedAvailable = hardwareCandidates("auto", platform).filter((backend) =>
    available.includes(backend),
  );
  const active = requestedOrder.find((backend) => tested.get(backend)) ?? "none";
  if (active !== "none") {
    const spec = BACKEND_SPECS[active];
    const activeDevice = deviceForBackend(active, options.device);
    let supports4K = false;
    try {
      await run(
        "ffmpeg",
        buildHardwareSmokeTestArgs(active, activeDevice, { width: 3840, height: 2160 }),
        { timeout: COMMAND_TIMEOUT_MS },
      );
      supports4K = true;
    } catch {
      supports4K = false;
    }
    return {
      requested,
      active,
      encoder: spec.h264,
      hevcEncoder: encoders.has(spec.hevc) ? spec.hevc : null,
      supports4K,
      available: orderedAvailable,
      device: activeDevice,
      reason: null,
    };
  }

  return {
    requested,
    active: "none",
    encoder: "libx264",
    hevcEncoder: null,
    supports4K: false,
    available: orderedAvailable,
    device: null,
    reason: reasons[0] ?? (requested === "auto"
      ? "No compatible hardware encoder detected; using CPU encoding"
      : "Hardware encoder startup test failed; using CPU encoding"),
  };
}

export async function getHardwareAcceleration(
  config: Pick<TranscodingConfig, "hardware_acceleration" | "hardware_device">,
  dependencies?: Omit<DetectHardwareOptions, "requested" | "device" | "failedBackends">,
): Promise<HardwareAccelerationReport> {
  const requested = config.hardware_acceleration ?? "auto";
  const device = config.hardware_device?.trim() || null;
  const key = `${requested}|${device ?? ""}`;
  const now = Date.now();
  if (
    capabilityCache &&
    capabilityCache.key === key &&
    now - capabilityCache.checkedAt < CAPABILITY_CACHE_MS
  ) {
    return capabilityCache.report;
  }
  const report = await detectHardwareAcceleration({
    ...dependencies,
    requested: HARDWARE_ACCELERATION_BACKENDS.includes(requested) ? requested : "auto",
    device,
    failedBackends: runtimeFailures,
  });
  capabilityCache = { key, checkedAt: now, report };
  return report;
}

export function markHardwareBackendFailed(backend: HardwareBackend, reason: string): void {
  runtimeFailures.set(backend, reason.slice(0, 240));
  capabilityCache = null;
}

export function resetHardwareAccelerationState(): void {
  runtimeFailures.clear();
  capabilityCache = null;
}

function bitrate(kbps: number): string {
  return `${Math.max(1, Math.round(kbps))}k`;
}

function keyframeArgs(segmentDuration?: number | null): string[] {
  if (!segmentDuration || segmentDuration <= 0) return [];
  return [
    "-force_key_frames",
    `expr:gte(t,n_forced*${segmentDuration})`,
  ];
}

export function buildHardwareVideoEncoderPlan(
  options: HardwareEncodePlanOptions,
): HardwareVideoEncoderPlan | null {
  if (options.backend === "auto" || options.backend === "none") return null;
  const backend = options.backend;
  const spec = BACKEND_SPECS[backend];
  const encoder = spec[options.codec];
  const target = bitrate(options.targetBitrateKbps);
  const maxrate = bitrate(Math.max(options.targetBitrateKbps, options.maxBitrateKbps));
  const bufsize = bitrate(Math.max(options.bufferSizeKbps, options.maxBitrateKbps));
  const keyframes = keyframeArgs(options.segmentDuration);
  const profile = ["-profile:v", "main"];

  if (backend === "videotoolbox") {
    return {
      backend,
      codec: options.codec,
      encoder,
      inputArgs: [],
      filter: `${options.baseFilter},format=nv12`,
      codecArgs: [
        "-c:v",
        encoder,
        ...profile,
        "-b:v",
        target,
        "-maxrate",
        maxrate,
        "-bufsize",
        bufsize,
        "-allow_sw",
        "1",
        "-prio_speed",
        options.fast ? "1" : "0",
        "-pix_fmt",
        "nv12",
        ...keyframes,
      ],
    };
  }

  if (backend === "nvenc") {
    return {
      backend,
      codec: options.codec,
      encoder,
      inputArgs: [],
      filter: `${options.baseFilter},format=yuv420p`,
      codecArgs: [
        "-c:v",
        encoder,
        "-preset",
        options.fast ? "p2" : "p4",
        "-tune",
        "ll",
        ...profile,
        "-rc",
        "vbr",
        "-b:v",
        target,
        "-maxrate",
        maxrate,
        "-bufsize",
        bufsize,
        "-pix_fmt",
        "yuv420p",
        ...keyframes,
      ],
    };
  }

  if (backend === "qsv") {
    return {
      backend,
      codec: options.codec,
      encoder,
      inputArgs: [],
      filter: `${options.baseFilter},format=nv12`,
      codecArgs: [
        "-c:v",
        encoder,
        "-preset",
        options.fast ? "veryfast" : "faster",
        ...profile,
        "-look_ahead",
        "0",
        "-b:v",
        target,
        "-maxrate",
        maxrate,
        "-bufsize",
        bufsize,
        "-pix_fmt",
        "nv12",
        ...keyframes,
      ],
    };
  }

  if (backend === "vaapi") {
    const device = deviceForBackend(backend, options.device) ?? DEFAULT_VAAPI_DEVICE;
    return {
      backend,
      codec: options.codec,
      encoder,
      inputArgs: [
        "-init_hw_device",
        `vaapi=va:${device}`,
        "-filter_hw_device",
        "va",
      ],
      filter: `${options.baseFilter},format=nv12,hwupload`,
      codecArgs: [
        "-c:v",
        encoder,
        ...profile,
        "-rc_mode",
        "VBR",
        "-b:v",
        target,
        "-maxrate",
        maxrate,
        "-bufsize",
        bufsize,
        ...keyframes,
      ],
    };
  }

  return {
    backend,
    codec: options.codec,
    encoder,
    inputArgs: [],
    filter: `${options.baseFilter},format=nv12`,
    codecArgs: [
      "-c:v",
      encoder,
      "-usage",
      "transcoding",
      "-quality",
      options.fast ? "speed" : "balanced",
      "-rc",
      "vbr_peak",
      ...profile,
      "-b:v",
      target,
      "-maxrate",
      maxrate,
      "-bufsize",
      bufsize,
      "-pix_fmt",
      "nv12",
      ...keyframes,
    ],
  };
}

export async function resolveHardwareVideoEncoderPlan(
  options: Omit<HardwareEncodePlanOptions, "backend" | "device"> & {
    transcoding: Pick<TranscodingConfig, "hardware_acceleration" | "hardware_device">;
  },
): Promise<HardwareVideoEncoderPlan | null> {
  const report = await getHardwareAcceleration(options.transcoding);
  if (report.active === "none") return null;
  if (options.require4K && !report.supports4K) return null;
  if (options.codec === "hevc" && !report.hevcEncoder) return null;
  return buildHardwareVideoEncoderPlan({
    ...options,
    backend: report.active,
    device: report.device ?? options.transcoding.hardware_device ?? null,
  });
}
