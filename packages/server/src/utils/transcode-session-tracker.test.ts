import { describe, expect, it } from "vitest";
import { TranscodeSessionTracker } from "./transcode-session-tracker.js";

describe("TranscodeSessionTracker", () => {
  it("tracks starting, active, completion, and live metrics", () => {
    let now = 1_000;
    const tracker = new TranscodeSessionTracker(() => now);
    tracker.start("movie-1-1080p-90", {
      kind: "transcode",
      quality: "1080p",
      encoder: "h264_nvenc",
      hardwareAccelerated: true,
      hardwareBackend: "nvenc",
      mediaType: "movie",
      fileId: 1,
      title: "Dune",
      audioTrackIndex: 1,
      audioTrackLabel: "French · Dolby Digital",
      startSeconds: 90,
      sourceDurationSeconds: 690,
    });
    expect(tracker.get("movie-1-1080p-90")).toMatchObject({
      phase: "starting",
      title: "Dune",
      hardwareAccelerated: true,
      encoder: "h264_nvenc",
      processAlive: true,
    });

    now = 2_000;
    tracker.markActive("movie-1-1080p-90");
    expect(tracker.snapshots(() => ({
      producedSeconds: 300,
      segmentsProduced: 50,
      lastServedSegmentIndex: 46,
    }))[0]).toMatchObject({
      phase: "active",
      progressPercent: 50,
      producedSeconds: 300,
      segmentsProduced: 50,
      lastServedSegmentIndex: 46,
    });

    now = 3_000;
    tracker.finish("movie-1-1080p-90", 0);
    expect(tracker.get("movie-1-1080p-90")).toMatchObject({
      phase: "completed",
      endedAt: new Date(3_000).toISOString(),
      processAlive: false,
      stopReason: null,
    });
  });

  it("records hardware fallback details without losing the metadata", () => {
    const tracker = new TranscodeSessionTracker(() => 10);
    tracker.start("session", {
      kind: "transcode",
      quality: "720p",
      encoder: "h264_nvenc",
      hardwareAccelerated: true,
      hardwareBackend: "nvenc",
    });
    tracker.annotate("session", {
      encoder: "libx264",
      hardwareAccelerated: false,
      hardwareBackend: null,
      fallbackReason: "No NVENC capable devices found",
    });
    expect(tracker.get("session")).toMatchObject({
      encoder: "libx264",
      hardwareAccelerated: false,
      hardwareBackend: null,
      fallbackReason: "No NVENC capable devices found",
    });
  });

  it("keeps a user stop authoritative when ffmpeg exits afterward", () => {
    let now = 10;
    const tracker = new TranscodeSessionTracker(() => now);
    tracker.start("session", { kind: "remux", quality: "remux" });
    now = 20;
    tracker.stop("session", "Stopped from settings");
    now = 30;
    tracker.finish("session", 255, "killed");
    expect(tracker.get("session")).toMatchObject({
      phase: "stopped",
      stopReason: "Stopped from settings",
      endedAt: new Date(20).toISOString(),
    });
  });

  it("marks non-zero exits failed and preserves the detail", () => {
    const tracker = new TranscodeSessionTracker(() => 30);
    tracker.start("session", { kind: "transcode", quality: "480p" });
    tracker.markActive("session");
    tracker.finish("session", 1, "Invalid data found");
    expect(tracker.get("session")).toMatchObject({
      phase: "failed",
      stopReason: "Invalid data found",
    });
  });

  it("sorts active sessions first and trims old history", () => {
    let now = 0;
    const tracker = new TranscodeSessionTracker(() => now, 2);
    for (let index = 0; index < 8; index++) {
      now = index + 1;
      tracker.start(`done-${index}`, { kind: "remux", quality: "remux" });
      tracker.finish(`done-${index}`, 0);
    }
    now = 20;
    tracker.start("live", { kind: "transcode", quality: "720p" });
    tracker.markActive("live");
    const sessions = tracker.snapshots();
    expect(sessions[0]?.id).toBe("live");
    expect(sessions.length).toBeLessThanOrEqual(6);
    expect(sessions.some((session) => session.id === "done-0")).toBe(false);
  });
});
