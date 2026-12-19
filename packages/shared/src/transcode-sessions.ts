export type TranscodeSessionPhase =
  | "starting"
  | "active"
  | "completed"
  | "failed"
  | "stopped";

export type TranscodeSessionKind = "transcode" | "remux";

export interface TranscodeSessionSnapshot {
  id: string;
  phase: TranscodeSessionPhase;
  kind: TranscodeSessionKind;
  quality: string;
  encoder: string;
  hardwareAccelerated: boolean;
  hardwareBackend: string | null;
  fallbackReason: string | null;
  stopReason: string | null;
  mediaType: "movie" | "episode" | null;
  fileId: number | null;
  title: string;
  episodeLabel: string | null;
  audioTrackIndex: number | null;
  audioTrackLabel: string | null;
  burnedSubtitleId: number | null;
  burnedSubtitleLabel: string | null;
  startedAt: string;
  endedAt: string | null;
  lastAccessAt: string;
  startSeconds: number;
  sourceDurationSeconds: number | null;
  producedSeconds: number | null;
  progressPercent: number | null;
  segmentsProduced: number;
  lastServedSegmentIndex: number;
  processAlive: boolean;
}

export interface TranscodeSessionReport {
  sessions: TranscodeSessionSnapshot[];
  activeCount: number;
  hardwareActiveCount: number;
  limit: number;
}
