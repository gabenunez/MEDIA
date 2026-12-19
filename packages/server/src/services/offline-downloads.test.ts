import { describe, expect, it } from "vitest";
import type { OfflineEncodePlan } from "@media-app/shared";
import { buildOfflineEncodeArgs } from "./offline-downloads.js";

const plan: OfflineEncodePlan = {
  height: 480,
  videoBitrate: 700_000,
  audioBitrate: 64_000,
  codec: "hevc",
  crf: 28,
  estimatedBytes: 200_000_000,
  maxBytes: 480 * 1024 * 1024,
};

describe("offline encode command arguments", () => {
  const base = {
    filePath: "/media/show.mkv",
    outputFile: "/tmp/output.mp4",
    plan,
  };

  it("keeps libx265 CPU encoding with the iPhone-compatible hvc1 tag", () => {
    const args = buildOfflineEncodeArgs(base);
    expect(args).toEqual(expect.arrayContaining([
      "-c:v", "libx265",
      "-tag:v", "hvc1",
      "-preset", "veryfast",
      "-pix_fmt", "yuv420p",
      "-crf", "28",
    ]));
  });

  it("uses a hardware HEVC encoder without CPU-only CRF flags", () => {
    const args = buildOfflineEncodeArgs({
      ...base,
      hardwarePlan: {
        backend: "nvenc",
        codec: "hevc",
        encoder: "hevc_nvenc",
        inputArgs: [],
        filter: "scale=-2:480,format=yuv420p",
        codecArgs: ["-c:v", "hevc_nvenc", "-b:v", "700k"],
      },
    });
    expect(args).toEqual(expect.arrayContaining([
      "-vf", "scale=-2:480,format=yuv420p",
      "-c:v", "hevc_nvenc",
      "-b:v", "700k",
      "-tag:v", "hvc1",
    ]));
    expect(args).not.toContain("libx265");
    expect(args).not.toContain("-crf");
  });

  it("places VAAPI device setup before the input for hardware frame upload", () => {
    const args = buildOfflineEncodeArgs({
      ...base,
      hardwarePlan: {
        backend: "vaapi",
        codec: "hevc",
        encoder: "hevc_vaapi",
        inputArgs: ["-init_hw_device", "vaapi=va:/dev/dri/renderD129", "-filter_hw_device", "va"],
        filter: "scale=-2:480,format=nv12,hwupload",
        codecArgs: ["-c:v", "hevc_vaapi", "-b:v", "700k"],
      },
    });
    expect(args.indexOf("-init_hw_device")).toBeLessThan(args.indexOf("-i"));
    expect(args).toEqual(expect.arrayContaining([
      "-vf", "scale=-2:480,format=nv12,hwupload",
      "-c:v", "hevc_vaapi",
    ]));
  });
});
