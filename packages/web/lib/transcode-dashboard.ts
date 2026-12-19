import type {
  TranscodeSessionReport,
  TranscodeSessionSnapshot,
} from "@media-app/shared";

export function transcodeSessionIsActive(session: TranscodeSessionSnapshot): boolean {
  return session.phase === "active" || session.phase === "starting";
}

export function transcodeEngineLabel(session: TranscodeSessionSnapshot): string {
  if (session.kind === "remux") return "Stream copy + AAC";
  if (session.hardwareAccelerated) {
    return `${session.hardwareBackend?.toUpperCase() ?? "Hardware"} · ${session.encoder}`;
  }
  return `CPU · ${session.encoder}`;
}

export function transcodeSessionTitle(session: TranscodeSessionSnapshot): string {
  if (session.title && session.episodeLabel) {
    return `${session.title} · ${session.episodeLabel}`;
  }
  return session.title || session.episodeLabel || "Playback session";
}

export function formatTranscodeDuration(milliseconds: number): string {
  const safe = Math.max(0, Math.round(milliseconds / 1000));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, "0")}m`;
  }
  if (minutes > 0) {
    return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
  }
  return `${seconds}s`;
}

export function transcodeSessionElapsed(
  session: TranscodeSessionSnapshot,
  nowMs = Date.now(),
): string {
  const started = Date.parse(session.startedAt);
  const ended = session.endedAt ? Date.parse(session.endedAt) : nowMs;
  if (!Number.isFinite(started) || !Number.isFinite(ended)) return "0s";
  return formatTranscodeDuration(Math.max(0, ended - started));
}

export function transcodeProgressPercent(session: TranscodeSessionSnapshot): number | null {
  if (session.progressPercent == null || !Number.isFinite(session.progressPercent)) {
    return null;
  }
  return Math.max(0, Math.min(100, session.progressPercent));
}

export function summarizeTranscodeSessions(report: TranscodeSessionReport | null) {
  const sessions = report?.sessions ?? [];
  const active = sessions.filter(transcodeSessionIsActive);
  return {
    activeCount: report?.activeCount ?? active.length,
    hardwareCount: report?.hardwareActiveCount ??
      active.filter((session) => session.hardwareAccelerated).length,
    cpuCount: active.filter(
      (session) => !session.hardwareAccelerated && session.kind === "transcode",
    ).length,
    remuxCount: active.filter((session) => session.kind === "remux").length,
    recent: sessions.filter((session) => !transcodeSessionIsActive(session)).slice(0, 5),
    limit: report?.limit ?? 4,
  };
}

export function transcodeSessionPhaseLabel(session: TranscodeSessionSnapshot): string {
  switch (session.phase) {
    case "starting":
      return "Starting";
    case "active":
      return "Encoding";
    case "completed":
      return "Completed";
    case "failed":
      return "Failed";
    case "stopped":
      return "Stopped";
  }
}
