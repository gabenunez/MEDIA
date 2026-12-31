"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  CircleDashed,
  CirclePause,
  Clapperboard,
  Clock3,
  Images,
  ListChecks,
  Loader2,
  RefreshCw,
  type LucideIcon,
} from "lucide-react";
import type {
  BackgroundJobActivity,
  BackgroundJobStatus,
  BackgroundJobsSnapshot,
  BackgroundJobWaitReason,
  PlaybackMarkerJobType,
  PlaybackMarkersBackgroundProgress,
  TimelinePreviewsBackgroundProgress,
} from "@media-app/shared";
import { api } from "@/lib/api";
import { SettingsSection } from "@/components/settings-shell";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { startVisibilityAwarePolling } from "@/lib/visibility-poll";

const ACTIVE_POLL_MS = 2_500;
const WAITING_POLL_MS = 5_000;
const IDLE_POLL_MS = 15_000;

const SECTION_STATUS_LABELS: Record<BackgroundJobStatus, string> = {
  running: "Running",
  waiting: "Waiting",
  paused: "Paused",
  complete: "Up to date",
  empty: "Idle",
};

const MARKER_JOB_LABELS: Record<PlaybackMarkerJobType, string> = {
  "movie-introdb": "IntroDB movie lookup",
  "episode-introdb": "IntroDB episode lookup",
  "movie-credits": "Movie credits",
  "episode-credits": "Episode credits",
  "season-intros": "Season intros",
};

function formatCount(value: number): string {
  return Math.max(0, Math.trunc(value)).toLocaleString();
}

function percentFor(completed: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((completed / total) * 100)));
}

function combineStatuses(statuses: BackgroundJobStatus[]): BackgroundJobStatus | null {
  if (statuses.length === 0) return null;
  if (statuses.includes("running")) return "running";
  if (statuses.includes("waiting")) return "waiting";
  if (statuses.includes("paused")) return "paused";
  if (statuses.includes("complete")) return "complete";
  return "empty";
}

export function backgroundJobsPollDelayMs(snapshot: BackgroundJobsSnapshot | null): number {
  if (!snapshot) return IDLE_POLL_MS;
  const status = combineStatuses([snapshot.playbackMarkers.status, snapshot.timelinePreviews.status]);
  if (status === "running") return ACTIVE_POLL_MS;
  if (status === "waiting") return WAITING_POLL_MS;
  return IDLE_POLL_MS;
}

function jobStatusLabel(status: BackgroundJobStatus, waitingFor?: BackgroundJobWaitReason | null): string {
  if (status === "waiting" && waitingFor === "playback") return "Paused for playback";
  if (status === "waiting" && waitingFor === "other-job") return "Waiting its turn";
  return SECTION_STATUS_LABELS[status];
}

function JobStatusBadge({
  status,
  waitingFor,
}: {
  status: BackgroundJobStatus;
  waitingFor?: BackgroundJobWaitReason | null;
}) {
  const running = status === "running";
  const complete = status === "complete";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium",
        running && "bg-primary/15 text-primary",
        complete && "bg-accent/15 text-accent",
        !running && !complete && "bg-muted/70 text-muted-foreground",
      )}
    >
      {running ? (
        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
      ) : complete ? (
        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
      ) : status === "waiting" ? (
        <Clock3 className="h-3 w-3" aria-hidden="true" />
      ) : status === "paused" ? (
        <CirclePause className="h-3 w-3" aria-hidden="true" />
      ) : (
        <CircleDashed className="h-3 w-3" aria-hidden="true" />
      )}
      {jobStatusLabel(status, waitingFor)}
    </span>
  );
}

function JobGroup({
  icon: Icon,
  title,
  description,
  status,
  waitingFor,
  children,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  status: BackgroundJobStatus;
  waitingFor?: BackgroundJobWaitReason | null;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl bg-muted/25 p-3.5">
      <div className="flex items-start gap-3">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-background/70 text-primary">
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold">{title}</h3>
            <JobStatusBadge status={status} waitingFor={waitingFor} />
          </div>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{description}</p>
        </div>
      </div>
      {children}
    </div>
  );
}

function ProgressRow({
  label,
  completed,
  total,
}: {
  label: string;
  completed: number;
  total: number;
}) {
  const safeTotal = Math.max(0, total);
  const safeCompleted = Math.min(safeTotal, Math.max(0, completed));
  const percent = percentFor(safeCompleted, safeTotal);
  const done = safeTotal > 0 && safeCompleted >= safeTotal;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="flex items-center gap-1.5 font-medium">
          {label}
          {done ? <CheckCircle2 className="h-3.5 w-3.5 text-accent" aria-hidden="true" /> : null}
        </span>
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
          {formatCount(safeCompleted)} of {formatCount(safeTotal)}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-background/80"
      >
        <div
          className={cn(
            "h-full rounded-full transition-[width] duration-500",
            done ? "bg-accent" : "bg-primary",
          )}
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

function CurrentActivity({
  jobLabel,
  activity,
}: {
  jobLabel: string;
  activity: BackgroundJobActivity & { framesCompleted?: number; framesTotal?: number };
}) {
  const hasFrames = Boolean(activity.framesTotal && activity.framesTotal > 0);
  const framePercent = hasFrames
    ? percentFor(activity.framesCompleted ?? 0, activity.framesTotal ?? 0)
    : null;
  return (
    <div className="mt-3 flex items-start gap-2.5 rounded-xl bg-background/55 px-3 py-2.5">
      <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-primary" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium text-primary">{jobLabel}</p>
        <p className="mt-0.5 truncate text-sm font-medium">{activity.label}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {activity.stage ?? "Working"}
          {hasFrames
            ? ` · ${formatCount(activity.framesCompleted ?? 0)} of ${formatCount(activity.framesTotal ?? 0)} frames`
            : ""}
        </p>
        {framePercent != null ? (
          <div
            role="progressbar"
            aria-label="Current preview progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={framePercent}
            className="mt-2 h-1 overflow-hidden rounded-full bg-background/80"
          >
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-500"
              style={{ width: `${framePercent}%` }}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}

function WaitingNotice({
  status,
  waitingFor,
}: {
  status: BackgroundJobStatus;
  waitingFor?: BackgroundJobWaitReason | null;
}) {
  let message: string | null = null;
  if (status === "waiting") {
    message = waitingFor === "playback"
      ? "Playback is active, so this resumes once streaming finishes."
      : waitingFor === "other-job"
        ? "Waiting for the other background job to finish its turn."
        : "Waiting to start.";
  } else if (status === "paused") {
    message = "Background work is paused on this server.";
  }
  if (!message) return null;
  return <p className="mt-3 text-xs text-muted-foreground">{message}</p>;
}

function PlaybackMarkerProgress({
  markers,
}: {
  markers: PlaybackMarkersBackgroundProgress;
}) {
  const hasIntroDb = markers.introDbLookups.total > 0;
  const hasMovies = markers.movieCredits.total > 0;
  const hasEpisodes = markers.episodeCredits.total > 0;
  return (
    <JobGroup
      icon={Clapperboard}
      title="Credits and intros"
      description="Checks IntroDB first, then finishes unresolved movie credits, episode credits, and per-season intros locally."
      status={markers.status}
      waitingFor={markers.waitingFor}
    >
      {markers.current ? (
        <CurrentActivity
          jobLabel={MARKER_JOB_LABELS[markers.current.job]}
          activity={markers.current}
        />
      ) : (
        <WaitingNotice status={markers.status} waitingFor={markers.waitingFor} />
      )}
      {hasIntroDb || hasMovies || hasEpisodes ? (
        <div className="mt-3 space-y-3">
          {hasIntroDb ? (
            <ProgressRow
              label="IntroDB lookups"
              completed={markers.introDbLookups.completed}
              total={markers.introDbLookups.total}
            />
          ) : null}
          {hasMovies ? (
            <ProgressRow
              label="Movie credits"
              completed={markers.movieCredits.completed}
              total={markers.movieCredits.total}
            />
          ) : null}
          {hasEpisodes ? (
            <>
              <ProgressRow
                label="Episode credits"
                completed={markers.episodeCredits.completed}
                total={markers.episodeCredits.total}
              />
              <ProgressRow
                label="Season intros"
                completed={markers.seasonIntros.completed}
                total={markers.seasonIntros.total}
              />
            </>
          ) : null}
        </div>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">
          New movies and episodes are analyzed automatically after scanning.
        </p>
      )}
    </JobGroup>
  );
}

function TimelinePreviewProgress({
  previews,
}: {
  previews: TimelinePreviewsBackgroundProgress;
}) {
  return (
    <JobGroup
      icon={Images}
      title="Timeline previews"
      description="Builds the thumbnail sprite shown when scrubbing the seek bar."
      status={previews.status}
      waitingFor={previews.waitingFor}
    >
      {previews.current ? (
        <CurrentActivity jobLabel="Timeline previews" activity={previews.current} />
      ) : (
        <WaitingNotice status={previews.status} waitingFor={previews.waitingFor} />
      )}
      {previews.total > 0 ? (
        <div className="mt-3">
          <ProgressRow
            label="Preview sprites"
            completed={previews.completed}
            total={previews.total}
          />
        </div>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">
          Previews are generated automatically after media is scanned.
        </p>
      )}
    </JobGroup>
  );
}

export function BackgroundJobsSettings({ active = true }: { active?: boolean }) {
  const [snapshot, setSnapshot] = useState<BackgroundJobsSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const latestRequest = useRef(0);

  const refresh = useCallback(async (): Promise<BackgroundJobsSnapshot | null> => {
    const request = ++latestRequest.current;
    try {
      const next = await api.getBackgroundJobs();
      if (request !== latestRequest.current) return null;
      setSnapshot(next);
      setError(null);
      return next;
    } catch (err) {
      if (request !== latestRequest.current) return null;
      setError(err instanceof Error ? err.message : "Couldn't refresh background jobs.");
      return null;
    } finally {
      if (request === latestRequest.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    return startVisibilityAwarePolling({
      poll: refresh,
      nextDelayMs: (next) => backgroundJobsPollDelayMs(next),
    });
  }, [active, refresh]);

  const overallStatus = combineStatuses([
    ...(snapshot ? [snapshot.playbackMarkers.status] : []),
    ...(snapshot ? [snapshot.timelinePreviews.status] : []),
  ]);
  const statusLabel = error && !snapshot
    ? "Unavailable"
    : overallStatus
      ? SECTION_STATUS_LABELS[overallStatus]
      : loading
        ? "Checking…"
        : "Unknown";
  const statusTone = error && !snapshot
    ? "attention"
    : overallStatus === "running" || overallStatus === "complete"
      ? "positive"
      : "neutral";

  return (
    <SettingsSection
      icon={ListChecks}
      title="Background jobs"
      status={statusLabel}
      statusTone={statusTone}
      description="IntroDB lookups, credits, intros, and timeline previews are prepared in the background while playback is idle."
    >
      {loading && !snapshot ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Checking background jobs…
        </div>
      ) : error && !snapshot ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted/25 px-4 py-3 text-sm">
          <span className="text-muted-foreground">{error}</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-11 sm:h-9"
            onClick={() => void refresh()}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Try again
          </Button>
        </div>
      ) : snapshot ? (
        <div className="space-y-3">
          <PlaybackMarkerProgress markers={snapshot.playbackMarkers} />
          <TimelinePreviewProgress previews={snapshot.timelinePreviews} />
          {error ? (
            <p className="text-xs text-red-400" role="status">
              Couldn&apos;t refresh right now. Showing the latest progress.
            </p>
          ) : null}
        </div>
      ) : null}
    </SettingsSection>
  );
}
