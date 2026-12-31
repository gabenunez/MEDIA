import { describe, expect, it, vi } from "vitest";
import {
  buildHardwareSmokeTestArgs,
  buildHardwareVideoEncoderPlan,
  detectHardwareAcceleration,
  getHardwareAcceleration,
  markHardwareBackendFailed,
  parseFfmpegEncoders,
  parseFfmpegHwaccels,
  resetHardwareAccelerationState,
  type HardwareCommandRunner,
} from "./hardware-acceleration.js";

function encoderList(names: string[]): string {
  return [
    "Encoders:",
    ...names.map((name) => ` V..... ${name.padEnd(28)} test encoder`),
  ].join("\n");
}

function fakeFfmpeg(options: {
  hwaccels: string[];
  encoders: string[];
  failSmoke?: string[];
  fail4K?: string[];
}): HardwareCommandRunner {
  return vi.fn(async (_command, args) => {
    if (args.includes("-hwaccels")) {
      return { stdout: ["Hardware acceleration methods:", ...options.hwaccels].join("\n"), stderr: "" };
    }
    if (args.includes("-encoders")) {
      return { stdout: encoderList(options.encoders), stderr: "" };
    }
    const encoderIndex = args.indexOf("-c:v");
    const encoder = encoderIndex >= 0 ? args[encoderIndex + 1] : "";
    const is4KProbe = args.some((arg: string) => arg.includes("3840x2160"));
    if (options.failSmoke?.includes(encoder) || (is4KProbe && options.fail4K?.includes(encoder))) {
      throw new Error([
        `Command failed: ffmpeg ${args.join(" ")}`,
        `[${encoder} @ 0x1234] Cannot load libnvidia-encode.so.1`,
        "Error opening output files: Operation not permitted",
      ].join("\n"));
    }
    return { stdout: "", stderr: "" };
  });
}

describe("FFmpeg hardware capability parsing", () => {
  it("reads hwaccel methods and encoder names from FFmpeg output", () => {
    expect([...parseFfmpegHwaccels([
      "Hardware acceleration methods:",
      "videotoolbox",
      "vaapi",
      "cuda",
      "",
    ].join("\n"))]).toEqual(["videotoolbox", "vaapi", "cuda"]);
    expect([...parseFfmpegEncoders(encoderList(["h264_nvenc", "hevc_nvenc"]))])
      .toEqual(["h264_nvenc", "hevc_nvenc"]);
  });

  it("builds smoke tests with real hardware-only options", () => {
    expect(buildHardwareSmokeTestArgs("videotoolbox")).toEqual(expect.arrayContaining([
      "-c:v",
      "h264_videotoolbox",
      "-allow_sw",
      "0",
    ]));
    expect(buildHardwareSmokeTestArgs("vaapi", "/dev/dri/renderD129")).toEqual(
      expect.arrayContaining([
        "-init_hw_device",
        "vaapi=va:/dev/dri/renderD129",
        "-vf",
        "format=nv12,hwupload",
      ]),
    );
    expect(buildHardwareSmokeTestArgs("nvenc")).toEqual(expect.arrayContaining([
      "-c:v",
      "h264_nvenc",
    ]));
    expect(buildHardwareSmokeTestArgs("nvenc", null, { width: 3840, height: 2160 }))
      .toContain("color=c=black:s=3840x2160:r=1:d=0.2");
  });
});

describe("hardware backend selection", () => {
  it("selects VideoToolbox automatically on macOS", async () => {
    const report = await detectHardwareAcceleration({
      platform: "darwin",
      run: fakeFfmpeg({
        hwaccels: ["videotoolbox"],
        encoders: ["h264_videotoolbox", "hevc_videotoolbox"],
      }),
    });
    expect(report).toMatchObject({
      requested: "auto",
      active: "videotoolbox",
      encoder: "h264_videotoolbox",
      hevcEncoder: "hevc_videotoolbox",
      supports4K: true,
      reason: null,
    });
  });

  it("marks hardware as non-4K when only the 4K encode probe fails", async () => {
    const report = await detectHardwareAcceleration({
      platform: "linux",
      deviceExists: () => true,
      run: fakeFfmpeg({
        hwaccels: ["cuda"],
        encoders: ["h264_nvenc"],
        fail4K: ["h264_nvenc"],
      }),
    });
    expect(report).toMatchObject({
      active: "nvenc",
      encoder: "h264_nvenc",
      supports4K: false,
    });
  });

  it("prefers NVENC, then falls back through QSV and VAAPI when smoke tests fail", async () => {
    const report = await detectHardwareAcceleration({
      platform: "linux",
      deviceExists: () => true,
      run: fakeFfmpeg({
        hwaccels: ["cuda", "qsv", "vaapi"],
        encoders: ["h264_nvenc", "h264_qsv", "h264_vaapi"],
        failSmoke: ["h264_nvenc"],
      }),
    });
    expect(report.active).toBe("qsv");
    expect(report.encoder).toBe("h264_qsv");
    expect(report.available).toEqual(["qsv", "vaapi"]);
  });

  it("honors CPU-only mode without probing FFmpeg", async () => {
    const run = vi.fn<HardwareCommandRunner>();
    const report = await detectHardwareAcceleration({ requested: "none", run });
    expect(run).not.toHaveBeenCalled();
    expect(report).toMatchObject({
      requested: "none",
      active: "none",
      encoder: "libx264",
      reason: "CPU encoding selected",
    });
  });

  it("rejects VAAPI when the configured render device is missing", async () => {
    const report = await detectHardwareAcceleration({
      requested: "vaapi",
      platform: "linux",
      device: "/dev/dri/renderD129",
      deviceExists: () => false,
      run: fakeFfmpeg({ hwaccels: ["vaapi"], encoders: ["h264_vaapi"] }),
    });
    expect(report.active).toBe("none");
    expect(report.reason).toContain("renderD129");
  });

  it("returns CPU fallback when the explicit backend cannot initialize", async () => {
    const report = await detectHardwareAcceleration({
      requested: "nvenc",
      platform: "linux",
      run: fakeFfmpeg({
        hwaccels: ["cuda"],
        encoders: ["h264_nvenc"],
        failSmoke: ["h264_nvenc"],
      }),
    });
    expect(report.active).toBe("none");
    expect(report.reason).toBe("nvenc: [h264_nvenc @ 0x1234] Cannot load libnvidia-encode.so.1");
  });

  it("falls back to CPU without reporting encoder errors when automatic detection finds no compatible GPU", async () => {
    const run = fakeFfmpeg({
      hwaccels: ["cuda", "qsv", "vaapi"],
      encoders: ["h264_nvenc", "h264_qsv", "h264_vaapi"],
      failSmoke: ["h264_nvenc"],
    });
    const report = await detectHardwareAcceleration({
      platform: "linux",
      deviceExists: () => false,
      run,
    });
    expect(report).toMatchObject({
      requested: "auto",
      active: "none",
      encoder: "libx264",
      available: [],
      reason: "No compatible hardware encoder detected; using CPU encoding",
    });
    expect(vi.mocked(run).mock.calls.some(([, args]) => args.includes("h264_nvenc"))).toBe(true);
  });

  it("does not retry a backend that failed during an earlier transcode", async () => {
    const report = await detectHardwareAcceleration({
      platform: "linux",
      failedBackends: new Map([["nvenc", "NVENC session limit reached"]]),
      run: fakeFfmpeg({ hwaccels: ["cuda"], encoders: ["h264_nvenc"] }),
    });
    expect(report.active).toBe("none");
    expect(report.reason).toContain("NVENC session limit reached");
  });

  it("reports unavailable when FFmpeg hardware discovery fails", async () => {
    const run: HardwareCommandRunner = vi.fn(async () => {
      throw new Error("ffmpeg missing");
    });
    const report = await detectHardwareAcceleration({ platform: "linux", run });
    expect(report.active).toBe("none");
    expect(report.reason).toContain("ffmpeg missing");
  });

  it("caches detection and invalidates the cache when a backend fails at runtime", async () => {
    resetHardwareAccelerationState();
    const run = fakeFfmpeg({
      hwaccels: ["videotoolbox"],
      encoders: ["h264_videotoolbox"],
    });
    const config = { hardware_acceleration: "auto" as const };
    const first = await getHardwareAcceleration(config, { platform: "darwin", run });
    const callsAfterFirst = vi.mocked(run).mock.calls.length;
    const second = await getHardwareAcceleration(config, { platform: "darwin", run });
    expect(second).toEqual(first);
    expect(vi.mocked(run).mock.calls.length).toBe(callsAfterFirst);

    markHardwareBackendFailed("videotoolbox", "VideoToolbox session failed");
    const fallback = await getHardwareAcceleration(config, { platform: "darwin", run });
    expect(fallback.active).toBe("none");
    expect(fallback.reason).toContain("VideoToolbox session failed");
    resetHardwareAccelerationState();
  });
});

describe("hardware encoder argument plans", () => {
  const base = {
    baseFilter: "scale=-2:720",
    targetBitrateKbps: 2500,
    maxBitrateKbps: 3500,
    bufferSizeKbps: 7000,
    segmentDuration: 6,
    device: "/dev/dri/renderD128",
  } as const;

  it("builds an Apple VideoToolbox plan with bounded bitrate and fixed segment keyframes", () => {
    const plan = buildHardwareVideoEncoderPlan({
      ...base,
      backend: "videotoolbox",
      codec: "h264",
      fast: true,
    });
    expect(plan).toMatchObject({
      backend: "videotoolbox",
      encoder: "h264_videotoolbox",
      filter: "scale=-2:720,format=nv12",
      inputArgs: [],
    });
    expect(plan?.codecArgs).toEqual(expect.arrayContaining([
      "-b:v", "2500k",
      "-maxrate", "3500k",
      "-bufsize", "7000k",
      "-allow_sw", "1",
      "-prio_speed", "1",
      "-force_key_frames", "expr:gte(t,n_forced*6)",
    ]));
  });

  it("builds NVENC plans with VBR rate control and fast presets", () => {
    const plan = buildHardwareVideoEncoderPlan({
      ...base,
      backend: "nvenc",
      codec: "hevc",
      fast: true,
    });
    expect(plan?.encoder).toBe("hevc_nvenc");
    expect(plan?.codecArgs).toEqual(expect.arrayContaining([
      "-preset", "p2",
      "-tune", "ll",
      "-rc", "vbr",
      "-b:v", "2500k",
    ]));
    expect(plan?.codecArgs).not.toContain("libx265");
  });

  it("builds QSV and AMF plans for both codecs", () => {
    const qsv = buildHardwareVideoEncoderPlan({
      ...base,
      backend: "qsv",
      codec: "h264",
    });
    expect(qsv?.encoder).toBe("h264_qsv");
    expect(qsv?.filter).toBe("scale=-2:720,format=nv12");
    expect(qsv?.codecArgs).toEqual(expect.arrayContaining([
      "-preset", "faster",
      "-look_ahead", "0",
      "-pix_fmt", "nv12",
    ]));

    const amf = buildHardwareVideoEncoderPlan({
      ...base,
      backend: "amf",
      codec: "hevc",
      fast: true,
    });
    expect(amf?.encoder).toBe("hevc_amf");
    expect(amf?.codecArgs).toEqual(expect.arrayContaining([
      "-usage", "transcoding",
      "-quality", "speed",
      "-rc", "vbr_peak",
    ]));
  });

  it("uploads software-filtered frames for VAAPI and uses the requested render device", () => {
    const plan = buildHardwareVideoEncoderPlan({
      ...base,
      backend: "vaapi",
      codec: "h264",
      device: "/dev/dri/renderD129",
    });
    expect(plan).toMatchObject({
      backend: "vaapi",
      encoder: "h264_vaapi",
      inputArgs: [
        "-init_hw_device",
        "vaapi=va:/dev/dri/renderD129",
        "-filter_hw_device",
        "va",
      ],
      filter: "scale=-2:720,format=nv12,hwupload",
    });
    expect(plan?.codecArgs).toEqual(expect.arrayContaining([
      "-c:v", "h264_vaapi",
      "-rc_mode", "VBR",
      "-force_key_frames", "expr:gte(t,n_forced*6)",
    ]));
    expect(plan?.codecArgs).not.toContain("-pix_fmt");
  });

  it("returns no hardware plan for auto or CPU-only settings", () => {
    expect(buildHardwareVideoEncoderPlan({ ...base, backend: "auto", codec: "h264" })).toBeNull();
    expect(buildHardwareVideoEncoderPlan({ ...base, backend: "none", codec: "h264" })).toBeNull();
  });
});
