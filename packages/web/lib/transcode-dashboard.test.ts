import { describe, expect, it } from "vitest";
import {
  formatTranscodeDuration,
  summarizeTranscodeSessions,
  transcodeEngineLabel,
  transcodeProgressPercent,
  transcodeSessionElapsed,
  transcodeSessionTitle,
} from "./transcode-dashboard";
import type { TranscodeSessionReport, TranscodeSessionSnapshot } from "@media-app/shared";

function session(
  overrides: Partial<TranscodeSessionSnapshot>,
): TranscodeSessionSnapshot {
  return {
    id: "movie-1-1080p-0",
    phase: "active",
    kind: "transcode",
    quality: "1080p",
    encoder: "h264_nvenc",
    hardwareAccelerated: true,
    hardwareBackend: "nvenc",
    fallbackReason: null,
    stopReason: null,
    mediaType: "movie",
    fileId: 1,
    title: "Dune",
    episodeLabel: null,
    audioTrackIndex: 0,
    audioTrackLabel: "eng",
    burnedSubtitleId: null,
    burnedSubtitleLabel: null,
    startedAt: "2026-12-19T20:00:00.000Z",
    endedAt: null,
    lastAccessAt: "2026-12-19T20:01:00.000Z",
    startSeconds: 0,
    sourceDurationSeconds: 600,
    producedSeconds: 120,
    progressPercent: 20,
    segmentsProduced: 20,
    lastServedSegmentIndex: 18,
    processAlive: true,
    ...overrides,
  };
}

describe("transcode dashboard helpers", () => {
  it("labels hardware, CPU, and remux sessions", () => {
    expect(transcodeEngineLabel(session({}))).toBe("NVENC · h264_nvenc");
    expect(transcodeEngineLabel(session({
      hardwareAccelerated: false,
      hardwareBackend: null,
      encoder: "libx264",
    }))).toBe("CPU · libx264");
    expect(transcodeEngineLabel(session({
      kind: "remux",
      hardwareAccelerated: false,
      encoder: "copy",
    }))).toBe("Stream copy + AAC");
  });

  it("combines show and episode labels", () => {
    expect(transcodeSessionTitle(session({
      title: "Severance",
      episodeLabel: "S01E02 · Half Loop",
    }))).toBe("Severance · S01E02 · Half Loop");
    expect(transcodeSessionTitle(session({ title: "", episodeLabel: null }))).toBe(
      "Playback session",
    );
  });

  it("formats elapsed time and clamps progress", () => {
    expect(formatTranscodeDuration(45_000)).toBe("45s");
    expect(formatTranscodeDuration(125_000)).toBe("2m 05s");
    expect(formatTranscodeDuration(7_260_000)).toBe("2h 01m");
    expect(transcodeSessionElapsed(session({}), Date.parse("2026-12-19T20:02:05.000Z"))).toBe(
      "2m 05s",
    );
    expect(transcodeProgressPercent(session({ progressPercent: 130 }))).toBe(100);
    expect(transcodeProgressPercent(session({ progressPercent: null }))).toBeNull();
  });

  it("summarizes active work and limits recent history", () => {
    const report: TranscodeSessionReport = {
      limit: 4,
      activeCount: 3,
      hardwareActiveCount: 1,
      sessions: [
        session({ id: "hw" }),
        session({ id: "cpu", hardwareAccelerated: false, encoder: "libx264" }),
        session({ id: "remux", kind: "remux", hardwareAccelerated: false, encoder: "copy" }),
        ...Array.from({ length: 7 }, (_, index) => session({
          id: `done-${index}`,
          phase: "completed",
          endedAt: "2026-12-19T20:10:00.000Z",
        })),
      ],
    };
    expect(summarizeTranscodeSessions(report)).toMatchObject({
      activeCount: 3,
      hardwareCount: 1,
      cpuCount: 1,
      remuxCount: 1,
      limit: 4,
    });
    expect(summarizeTranscodeSessions(report).recent).toHaveLength(5);
  });
});
