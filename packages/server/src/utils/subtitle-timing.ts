export type SubtitleTimingVerdict = "unknown" | "within-range" | "ends-early" | "ends-late";

export interface SubtitleTimingAssessment {
  verdict: SubtitleTimingVerdict;
  /** End time of the last timed cue in the subtitle. */
  subtitleEndMs: number | null;
  videoDurationMs: number | null;
  /** Subtitle end minus video duration: negative ends early, positive runs late. */
  differenceMs: number | null;
}

const TIMESTAMP_PATTERN = /(?:(\d{1,3}):)?(\d{2}):(\d{2})[.,](\d{3})/g;
const MIN_EARLY_TOLERANCE_MS = 3 * 60_000;
const MAX_EARLY_TOLERANCE_MS = 10 * 60_000;
// Dialogue often stops at the start of end credits. Allow a credit-sized gap:
// 9% of runtime, bounded between 3 and 10 minutes (10 minutes on a 2-hour film).
const EARLY_TOLERANCE_RATIO = 0.09;
const MIN_LATE_TOLERANCE_MS = 60_000;
const LATE_TOLERANCE_RATIO = 0.03;

function timestampMs(match: RegExpMatchArray): number {
  const hours = match[1] ? Number(match[1]) : 0;
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const milliseconds = Number(match[4]);
  return ((hours * 60 + minutes) * 60 + seconds) * 1000 + milliseconds;
}

/**
 * Find the latest cue end in SRT or WebVTT text. Subtitles commonly stop when
 * dialogue stops, before end credits, so this measures how far the subtitle's
 * timing extends rather than how much dialogue it contains.
 */
export function parseSubtitleEndMs(raw: string): number | null {
  let latestEnd: number | null = null;

  for (const line of raw.replace(/\r\n?/g, "\n").split("\n")) {
    if (!line.includes("-->")) continue;
    const timestamps = [...line.matchAll(TIMESTAMP_PATTERN)].slice(0, 2);
    if (timestamps.length < 2) continue;

    const start = timestampMs(timestamps[0]!);
    const end = timestampMs(timestamps[1]!);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) continue;
    latestEnd = latestEnd === null ? end : Math.max(latestEnd, end);
  }

  return latestEnd;
}

/**
 * Compare how far a subtitle's timing extends with the video runtime. This is
 * a deliberately conservative post-download check for gross mismatches (the
 * wrong episode or cut). It cannot detect a small constant offset, and ending
 * before end credits is normal, so credits-length differences stay in range.
 */
export function assessSubtitleTiming(
  raw: string,
  videoDurationMs: number | null | undefined,
): SubtitleTimingAssessment {
  const subtitleEndMs = parseSubtitleEndMs(raw);
  const durationMs =
    typeof videoDurationMs === "number" && Number.isFinite(videoDurationMs) && videoDurationMs > 0
      ? Math.round(videoDurationMs)
      : null;

  if (subtitleEndMs === null || durationMs === null) {
    return {
      verdict: "unknown",
      subtitleEndMs,
      videoDurationMs: durationMs,
      differenceMs: subtitleEndMs !== null && durationMs !== null ? subtitleEndMs - durationMs : null,
    };
  }

  const differenceMs = Math.round(subtitleEndMs - durationMs);
  const earlyToleranceMs = Math.min(
    MAX_EARLY_TOLERANCE_MS,
    Math.max(MIN_EARLY_TOLERANCE_MS, durationMs * EARLY_TOLERANCE_RATIO),
  );
  const lateToleranceMs = Math.max(MIN_LATE_TOLERANCE_MS, durationMs * LATE_TOLERANCE_RATIO);

  const verdict: SubtitleTimingVerdict =
    differenceMs < -earlyToleranceMs
      ? "ends-early"
      : differenceMs > lateToleranceMs
        ? "ends-late"
        : "within-range";

  return { verdict, subtitleEndMs, videoDurationMs: durationMs, differenceMs };
}
