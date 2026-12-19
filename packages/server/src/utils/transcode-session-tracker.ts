import type {
  TranscodeSessionKind,
  TranscodeSessionPhase,
  TranscodeSessionSnapshot,
} from "@media-app/shared";

export interface TranscodeSessionMetadata {
  kind: TranscodeSessionKind;
  quality: string;
  encoder?: string | null;
  hardwareAccelerated?: boolean;
  hardwareBackend?: string | null;
  fallbackReason?: string | null;
  mediaType?: "movie" | "episode" | null;
  fileId?: number | null;
  title?: string | null;
  episodeLabel?: string | null;
  audioTrackIndex?: number | null;
  audioTrackLabel?: string | null;
  burnedSubtitleId?: number | null;
  burnedSubtitleLabel?: string | null;
  startSeconds?: number;
  sourceDurationSeconds?: number | null;
}

export interface TranscodeSessionMetrics {
  producedSeconds?: number | null;
  progressPercent?: number | null;
  segmentsProduced?: number;
  lastServedSegmentIndex?: number;
  processAlive?: boolean;
  lastAccessAtMs?: number;
}

interface TrackedSession extends Required<Omit<TranscodeSessionMetadata,
  "sourceDurationSeconds" | "fallbackReason" | "hardwareBackend" |
  "audioTrackIndex" | "burnedSubtitleId" | "episodeLabel" |
  "audioTrackLabel" | "burnedSubtitleLabel" | "title" | "fileId" | "mediaType"
>> {
  id: string;
  phase: TranscodeSessionPhase;
  startedAtMs: number;
  endedAtMs: number | null;
  lastAccessAtMs: number;
  encoder: string;
  fallbackReason: string | null;
  stopReason: string | null;
  hardwareBackend: string | null;
  mediaType: "movie" | "episode" | null;
  fileId: number | null;
  title: string;
  episodeLabel: string | null;
  audioTrackIndex: number | null;
  audioTrackLabel: string | null;
  burnedSubtitleId: number | null;
  burnedSubtitleLabel: string | null;
  sourceDurationSeconds: number | null;
}

export class TranscodeSessionTracker {
  private records = new Map<string, TrackedSession>();

  constructor(
    private readonly clock: () => number = Date.now,
    private readonly maxRecent = 20,
  ) {}

  start(id: string, metadata: TranscodeSessionMetadata): void {
    const now = this.clock();
    this.records.set(id, {
      id,
      kind: metadata.kind,
      phase: "starting",
      quality: metadata.quality,
      encoder: metadata.encoder ?? (metadata.kind === "remux" ? "copy" : "libx264"),
      hardwareAccelerated: Boolean(metadata.hardwareAccelerated),
      hardwareBackend: metadata.hardwareBackend ?? null,
      fallbackReason: metadata.fallbackReason ?? null,
      stopReason: null,
      mediaType: metadata.mediaType ?? null,
      fileId: metadata.fileId ?? null,
      title: metadata.title ?? "",
      episodeLabel: metadata.episodeLabel ?? null,
      audioTrackIndex: metadata.audioTrackIndex ?? null,
      audioTrackLabel: metadata.audioTrackLabel ?? null,
      burnedSubtitleId: metadata.burnedSubtitleId ?? null,
      burnedSubtitleLabel: metadata.burnedSubtitleLabel ?? null,
      startSeconds: metadata.startSeconds ?? 0,
      sourceDurationSeconds: metadata.sourceDurationSeconds ?? null,
      startedAtMs: now,
      endedAtMs: null,
      lastAccessAtMs: now,
    });
    this.trimHistory();
  }

  annotate(id: string, patch: Partial<TranscodeSessionMetadata>): void {
    const record = this.records.get(id);
    if (!record) return;
    if (patch.encoder !== undefined) record.encoder = patch.encoder ?? record.encoder;
    if (patch.hardwareAccelerated !== undefined) {
      record.hardwareAccelerated = Boolean(patch.hardwareAccelerated);
    }
    if (patch.hardwareBackend !== undefined) {
      record.hardwareBackend = patch.hardwareBackend ?? null;
    }
    if (patch.fallbackReason !== undefined) {
      record.fallbackReason = patch.fallbackReason ?? null;
    }
    if (patch.mediaType !== undefined) record.mediaType = patch.mediaType ?? null;
    if (patch.fileId !== undefined) record.fileId = patch.fileId ?? null;
    if (patch.title !== undefined) record.title = patch.title ?? "";
    if (patch.episodeLabel !== undefined) {
      record.episodeLabel = patch.episodeLabel ?? null;
    }
    if (patch.audioTrackIndex !== undefined) {
      record.audioTrackIndex = patch.audioTrackIndex ?? null;
    }
    if (patch.audioTrackLabel !== undefined) {
      record.audioTrackLabel = patch.audioTrackLabel ?? null;
    }
    if (patch.burnedSubtitleId !== undefined) {
      record.burnedSubtitleId = patch.burnedSubtitleId ?? null;
    }
    if (patch.burnedSubtitleLabel !== undefined) {
      record.burnedSubtitleLabel = patch.burnedSubtitleLabel ?? null;
    }
    if (patch.startSeconds !== undefined) record.startSeconds = patch.startSeconds;
    if (patch.sourceDurationSeconds !== undefined) {
      record.sourceDurationSeconds = patch.sourceDurationSeconds ?? null;
    }
  }

  markActive(id: string): void {
    const record = this.records.get(id);
    if (!record || record.phase === "stopped") return;
    record.phase = "active";
    record.lastAccessAtMs = this.clock();
  }

  touch(id: string): void {
    const record = this.records.get(id);
    if (!record) return;
    record.lastAccessAtMs = this.clock();
  }

  finish(id: string, exitCode: number | null, detail?: string | null): void {
    const record = this.records.get(id);
    if (!record || record.phase === "stopped") return;
    if (record.phase === "completed" || record.phase === "failed") return;
    record.phase = exitCode === 0 ? "completed" : "failed";
    record.endedAtMs = this.clock();
    record.lastAccessAtMs = record.endedAtMs;
    if (exitCode !== 0 && detail) {
      record.stopReason = detail;
    }
  }

  stop(id: string, reason = "Stopped"): void {
    const record = this.records.get(id);
    if (!record) return;
    if (record.phase === "completed" || record.phase === "failed") return;
    record.phase = "stopped";
    record.stopReason = reason;
    record.endedAtMs = this.clock();
    record.lastAccessAtMs = record.endedAtMs;
  }

  snapshots(
    metricsFor?: (record: Readonly<TranscodeSessionSnapshot>) => TranscodeSessionMetrics,
  ): TranscodeSessionSnapshot[] {
    const phaseOrder: Record<TranscodeSessionPhase, number> = {
      active: 0,
      starting: 1,
      completed: 2,
      failed: 3,
      stopped: 4,
    };
    const records = [...this.records.values()]
      .sort((a, b) => {
        const phase = phaseOrder[a.phase] - phaseOrder[b.phase];
        return phase !== 0 ? phase : b.startedAtMs - a.startedAtMs;
      })
      .slice(0, this.maxRecent + 4);

    return records.map((record) => {
      const donor = this.snapshotRecord(record);
      const metrics = metricsFor?.(donor) ?? {};
      const sourceDuration = record.sourceDurationSeconds;
      const produced = metrics.producedSeconds ?? null;
      const progress = metrics.progressPercent ??
        (sourceDuration && sourceDuration > record.startSeconds && produced != null
          ? Math.max(
              0,
              Math.min(100, (produced / (sourceDuration - record.startSeconds)) * 100),
            )
          : null);
      return {
        ...donor,
        producedSeconds: produced,
        progressPercent: progress,
        segmentsProduced: metrics.segmentsProduced ?? 0,
        lastServedSegmentIndex:
          metrics.lastServedSegmentIndex ?? donor.lastServedSegmentIndex,
        processAlive: metrics.processAlive ??
          (record.phase === "active" || record.phase === "starting"),
        lastAccessAt: new Date(
          metrics.lastAccessAtMs ?? record.lastAccessAtMs,
        ).toISOString(),
      };
    });
  }

  get(id: string): TranscodeSessionSnapshot | null {
    const record = this.records.get(id);
    return record ? this.snapshotRecord(record) : null;
  }

  clear(): void {
    this.records.clear();
  }

  private snapshotRecord(record: TrackedSession): TranscodeSessionSnapshot {
    return {
      id: record.id,
      phase: record.phase,
      kind: record.kind,
      quality: record.quality,
      encoder: record.encoder,
      hardwareAccelerated: record.hardwareAccelerated,
      hardwareBackend: record.hardwareBackend,
      fallbackReason: record.fallbackReason,
      stopReason: record.stopReason,
      mediaType: record.mediaType,
      fileId: record.fileId,
      title: record.title,
      episodeLabel: record.episodeLabel,
      audioTrackIndex: record.audioTrackIndex,
      audioTrackLabel: record.audioTrackLabel,
      burnedSubtitleId: record.burnedSubtitleId,
      burnedSubtitleLabel: record.burnedSubtitleLabel,
      startedAt: new Date(record.startedAtMs).toISOString(),
      endedAt: record.endedAtMs == null ? null : new Date(record.endedAtMs).toISOString(),
      lastAccessAt: new Date(record.lastAccessAtMs).toISOString(),
      startSeconds: record.startSeconds,
      sourceDurationSeconds: record.sourceDurationSeconds,
      producedSeconds: null,
      progressPercent: null,
      segmentsProduced: 0,
      lastServedSegmentIndex: -1,
      processAlive: record.phase === "active" || record.phase === "starting",
    };
  }

  private trimHistory(): void {
    if (this.records.size <= this.maxRecent + 4) return;
    const finished = [...this.records.values()]
      .filter((record) => record.phase !== "active" && record.phase !== "starting")
      .sort((a, b) => (a.endedAtMs ?? a.startedAtMs) - (b.endedAtMs ?? b.startedAtMs));
    while (this.records.size > this.maxRecent + 4 && finished.length > 0) {
      const oldest = finished.shift()!;
      this.records.delete(oldest.id);
    }
  }
}

export const transcodeSessionTracker = new TranscodeSessionTracker();
