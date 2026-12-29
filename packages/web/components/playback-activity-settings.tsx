"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  Clock3,
  Cpu,
  Film,
  Loader2,
  MonitorPlay,
  Pause,
  Play,
  Square,
  Zap,
} from "lucide-react";
import type { TranscodeSessionReport, TranscodeSessionSnapshot } from "@media-app/shared";
import {
  api,
  type PlaybackActivitySnapshot,
  type WatchStatusItem,
} from "@/lib/api";
import { SettingsSection } from "@/components/settings-shell";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { MediaImage } from "@/components/media-image";
import { MediaArtPlaceholder } from "@/components/lazy-media-art-placeholder";
import { ProfileAvatar } from "@/components/profile-avatar";
import {
  formatTranscodeDuration,
  summarizeTranscodeSessions,
  transcodeEngineLabel,
  transcodeProgressPercent,
  transcodeSessionElapsed,
  transcodeSessionIsActive,
  transcodeSessionPhaseLabel,
  transcodeSessionTitle,
} from "@/lib/transcode-dashboard";
import { cn, formatWatchLength } from "@/lib/utils";

const POLL_MS = 3_000;
const IDLE_POLL_MS = 8_000;

export function playbackActivityPollDelayMs(
  snapshot: PlaybackActivitySnapshot | null,
): number {
  if (!snapshot) return IDLE_POLL_MS;
  const hasOpenDevice = snapshot.watchStatus.items.some((item) => item.playbackState != null);
  const hasActiveSession = snapshot.transcodeSessions.sessions.some(transcodeSessionIsActive);
  return hasOpenDevice || hasActiveSession ? POLL_MS : IDLE_POLL_MS;
}

export function playbackFileKey(
  mediaType: string | null | undefined,
  fileId: number | null | undefined,
): string | null {
  return mediaType && fileId != null ? `${mediaType}:${fileId}` : null;
}

export function activeEncodingSessionFor(
  item: Pick<WatchStatusItem, "itemType" | "itemId">,
  sessions: TranscodeSessionSnapshot[],
): TranscodeSessionSnapshot | null {
  const itemKey = playbackFileKey(item.itemType, item.itemId);
  if (!itemKey) return null;
  return sessions.find((session) =>
    transcodeSessionIsActive(session) &&
    playbackFileKey(session.mediaType, session.fileId) === itemKey
  ) ?? null;
}

export function encodingStatusLabel(session: TranscodeSessionSnapshot | null): string {
  if (!session) return "Not transcoding";
  if (session.kind === "remux") {
    return session.phase === "starting"
      ? "Starting remux · not transcoding"
      : "Remuxing · not transcoding";
  }
  return session.phase === "starting" ? "Starting transcode" : "Transcoding";
}

function recentEncodingStatusLabel(session: TranscodeSessionSnapshot): string {
  const phase = transcodeSessionPhaseLabel(session);
  return session.kind === "remux"
    ? `Remux · ${phase} · not transcoding`
    : `Transcode · ${phase}`;
}

export function formatLastActivity(iso: string | null, nowMs: number): string {
  if (!iso) return "No activity timestamp";
  const timestamp = Date.parse(iso);
  if (!Number.isFinite(timestamp)) return "No activity timestamp";
  const seconds = Math.max(0, Math.floor((nowMs - timestamp) / 1000));
  if (seconds < 10) return "just now";
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function PlaybackStateBadge({ state }: { state: WatchStatusItem["playbackState"] }) {
  if (!state) return null;
  const playing = state === "playing";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium",
        playing ? "bg-primary/15 text-primary" : "bg-muted/70 text-foreground/80",
      )}
    >
      {playing ? (
        <Play className="h-3 w-3 fill-current" aria-hidden="true" />
      ) : (
        <Pause className="h-3 w-3 fill-current" aria-hidden="true" />
      )}
      {playing ? "Playing" : "Paused"}
    </span>
  );
}

function EncodingBadge({
  session,
  recent = false,
}: {
  session: TranscodeSessionSnapshot | null;
  recent?: boolean;
}) {
  const active = Boolean(session && transcodeSessionIsActive(session));
  const label = recent && session
    ? recentEncodingStatusLabel(session)
    : encodingStatusLabel(session);
  const kind = session?.kind ?? null;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium",
        kind === "transcode" && "bg-primary/15 text-primary",
        kind === "remux" && "bg-accent/15 text-accent",
        !kind && "bg-muted/60 text-muted-foreground",
      )}
    >
      {kind === "transcode" && active ? (
        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
      ) : kind === "remux" ? (
        <Film className="h-3 w-3" aria-hidden="true" />
      ) : kind === "transcode" ? (
        <Zap className="h-3 w-3" aria-hidden="true" />
      ) : (
        <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/60" aria-hidden="true" />
      )}
      {label}
    </span>
  );
}

function ActivityPoster({ item }: { item: WatchStatusItem }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const posterUrl = api.imageUrl(item.posterPath);
  const showImage = Boolean(posterUrl && failedUrl !== posterUrl);

  return (
    <div className="relative h-[4.125rem] w-11 shrink-0 overflow-hidden rounded-lg bg-muted/70">
      {showImage ? (
        <MediaImage
          src={posterUrl}
          alt=""
          width={44}
          height={66}
          sizes="44px"
          quality={75}
          className="h-full w-full object-contain"
          onError={() => setFailedUrl(posterUrl)}
        />
      ) : (
        <MediaArtPlaceholder
          variant="poster"
          seed={item.mediaId}
          mediaType={item.itemType === "movie" ? "movie" : "tv"}
        />
      )}
    </div>
  );
}

function WatchActivityRow({
  item,
  session,
  profilesIncluded,
  nowMs,
  stopping,
  onStop,
}: {
  item: WatchStatusItem;
  session: TranscodeSessionSnapshot | null;
  profilesIncluded: boolean;
  nowMs: number;
  stopping: boolean;
  onStop?: (id: string) => void;
}) {
  const percent = Math.max(0, Math.min(100, item.percent));
  const remainingMs = Math.max(0, item.durationMs - item.positionMs);
  const watchStatus = item.positionMs > 0
    ? `${Math.round(percent)}% watched${remainingMs > 0 ? ` · ${formatWatchLength(remainingMs)} left` : ""}`
    : "Next episode ready";
  const encodingProgress = session ? transcodeProgressPercent(session) : null;
  const active = Boolean(session && transcodeSessionIsActive(session));

  return (
    <div className="rounded-xl bg-muted/25 p-3">
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
        <ActivityPoster item={item} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <p className="min-w-0 flex-1 truncate text-sm font-medium">{item.title}</p>
            {profilesIncluded ? (
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-background/60 px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                <ProfileAvatar
                  name={item.profile.name}
                  color={item.profile.avatarColor}
                  src={item.profile.avatarPath}
                  className="h-4 w-4 text-[8px]"
                />
                {item.profile.name}
              </span>
            ) : null}
            <PlaybackStateBadge state={item.playbackState} />
            <EncodingBadge session={session} />
          </div>
          {item.subtitle ? (
            <p className="mt-0.5 truncate text-xs text-muted-foreground">{item.subtitle}</p>
          ) : null}

          <div className="mt-2.5">
            <div
              role="progressbar"
              aria-label={`Watch progress for ${item.title}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(percent)}
              className="h-1.5 overflow-hidden rounded-full bg-background/80"
            >
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-500"
                style={{ width: `${percent}%` }}
              />
            </div>
            <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
              <span>{watchStatus}</span>
              <span>
                {item.presenceUpdatedAt ? "Seen" : "Updated"}{" "}
                {formatLastActivity(item.presenceUpdatedAt ?? item.updatedAt, nowMs)}
              </span>
            </div>
          </div>

          {session ? (
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              {session.kind === "remux"
                ? "Stream copy only · video is not re-encoded"
                : transcodeEngineLabel(session)}
              {session.quality ? ` · ${session.quality}` : ""}
              {encodingProgress != null ? ` · ${Math.round(encodingProgress)}% encoded` : ""}
            </p>
          ) : null}
        </div>
        {active && onStop ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="col-start-2 h-11 justify-self-start sm:col-start-3 sm:row-start-1 sm:h-9 sm:justify-self-end"
            disabled={stopping}
            onClick={() => onStop(session!.id)}
          >
            {stopping ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Square className="h-3.5 w-3.5" />
            )}
            Stop
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function SessionRow({
  session,
  nowMs,
  stopping,
  onStop,
}: {
  session: TranscodeSessionSnapshot;
  nowMs: number;
  stopping: boolean;
  onStop?: (id: string) => void;
}) {
  const active = transcodeSessionIsActive(session);
  const progress = transcodeProgressPercent(session);
  const detail = [
    session.quality,
    session.audioTrackLabel ? `Audio: ${session.audioTrackLabel}` : null,
    session.burnedSubtitleLabel ? `Burned subtitles: ${session.burnedSubtitleLabel}` : null,
  ].filter(Boolean);
  const statusDetail = session.fallbackReason ?? session.stopReason;

  return (
    <div className="rounded-xl bg-muted/25 p-3">
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
        <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-background/70 text-muted-foreground">
          {session.kind === "remux" ? (
            <Film className="h-4 w-4" />
          ) : session.hardwareAccelerated ? (
            <Zap className="h-4 w-4" />
          ) : (
            <Cpu className="h-4 w-4" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <p className="min-w-0 flex-1 truncate text-sm font-medium">
              {transcodeSessionTitle(session)}
            </p>
            <EncodingBadge session={session} recent={!active} />
          </div>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {transcodeEngineLabel(session)}
            {detail.length > 0 ? ` · ${detail.join(" · ")}` : ""}
          </p>
          {active && progress != null ? (
            <div className="mt-2.5">
              <div className="h-1.5 overflow-hidden rounded-full bg-background/80">
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-500"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span>
                  {formatTranscodeDuration((session.producedSeconds ?? 0) * 1000)}
                  {session.sourceDurationSeconds
                    ? ` / ${formatTranscodeDuration(session.sourceDurationSeconds * 1000)}`
                    : ""}
                </span>
                <span>{Math.round(progress)}% encoded</span>
              </div>
            </div>
          ) : null}
          <p className="mt-1.5 text-[11px] text-muted-foreground">
            {transcodeSessionElapsed(session, nowMs)} elapsed
            {active ? ` · ${session.segmentsProduced} segments ready` : ""}
          </p>
          {statusDetail ? (
            <p className="mt-1.5 break-words text-xs text-muted-foreground">{statusDetail}</p>
          ) : null}
        </div>
        {active && onStop ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="col-start-2 h-11 justify-self-start sm:col-start-3 sm:row-start-1 sm:h-9 sm:justify-self-end"
            disabled={stopping}
            onClick={() => onStop(session.id)}
          >
            {stopping ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Square className="h-3.5 w-3.5" />
            )}
            Stop
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export function PlaybackActivitySettings() {
  const [snapshot, setSnapshot] = useState<PlaybackActivitySnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stoppingId, setStoppingId] = useState<string | null>(null);
  const [stoppingAll, setStoppingAll] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const refresh = useCallback(async (): Promise<PlaybackActivitySnapshot | null> => {
    try {
      const next = await api.getPlaybackActivity();
      setSnapshot(next);
      setError(null);
      setNowMs(Date.now());
      return next;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't refresh playback activity.");
      return null;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const clearTimer = () => {
      if (timer) clearTimeout(timer);
      timer = null;
    };
    const schedule = (next: PlaybackActivitySnapshot | null) => {
      if (cancelled || document.visibilityState === "hidden") return;
      timer = setTimeout(poll, playbackActivityPollDelayMs(next));
    };
    const poll = async () => {
      timer = null;
      if (cancelled || document.visibilityState === "hidden") return;
      const next = await refresh();
      if (!cancelled) schedule(next);
    };
    const onVisibility = () => {
      clearTimer();
      if (document.visibilityState === "visible") void poll();
    };
    void poll();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      clearTimer();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refresh]);

  const handleStop = async (id: string) => {
    setStoppingId(id);
    try {
      await api.stopTranscodeSession(id);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't stop that playback session.");
    } finally {
      setStoppingId(null);
    }
  };

  const handleStopAll = async () => {
    setStoppingAll(true);
    try {
      await api.stopAllTranscodeSessions();
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't stop playback sessions.");
    } finally {
      setStoppingAll(false);
    }
  };

  const report: TranscodeSessionReport | null = snapshot?.transcodeSessions ?? null;
  const watchItems = snapshot?.watchStatus.items ?? [];
  const profilesIncluded = snapshot?.watchStatus.profilesIncluded ?? false;
  const summary = useMemo(() => summarizeTranscodeSessions(report), [report]);
  const activeSessions = useMemo(
    () => (report?.sessions ?? []).filter(transcodeSessionIsActive),
    [report],
  );
  const transcodeCount = activeSessions.filter((session) => session.kind === "transcode").length;
  const remuxCount = activeSessions.filter((session) => session.kind === "remux").length;
  const playingCount = watchItems.filter((item) => item.playbackState === "playing").length;
  const pausedCount = watchItems.filter((item) => item.playbackState === "paused").length;

  const { sessionByWatchItem, unmatchedActiveSessions } = useMemo(() => {
    const matched = new Map<string, TranscodeSessionSnapshot>();
    const matchedSessionIds = new Set<string>();
    for (const item of watchItems) {
      const session = activeEncodingSessionFor(item, activeSessions);
      if (!session) continue;
      matched.set(`${item.profile.id}:${item.itemType}:${item.itemId}`, session);
      matchedSessionIds.add(session.id);
    }
    return {
      sessionByWatchItem: matched,
      unmatchedActiveSessions: activeSessions.filter((session) => !matchedSessionIds.has(session.id)),
    };
  }, [activeSessions, watchItems]);

  const loading = !snapshot && !error;
  const sectionStatus = error
    ? "Connection issue"
    : loading
      ? "Loading"
      : activeSessions.length > 0
        ? `${activeSessions.length} active`
        : watchItems.length > 0
          ? `${watchItems.length} open`
          : "Idle";

  return (
    <SettingsSection
      status={sectionStatus}
      statusTone={error ? "attention" : activeSessions.length > 0 ? "positive" : "neutral"}
      icon={Activity}
      title="Playback sessions"
      description="Playback open across profiles, including paused devices, with live playing state and encoding status."
    >
      {loading ? (
        <div className="space-y-2" aria-label="Loading playback activity">
          <Skeleton className="h-7 w-full max-w-72 rounded-full" />
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
      ) : !snapshot ? (
        <p className="text-sm text-red-400">{error}</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-muted/40 px-2.5 py-1 text-xs">
              <MonitorPlay className="h-3.5 w-3.5 text-primary" />
              {activeSessions.length} of {summary.limit} active
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-muted/40 px-2.5 py-1 text-xs">
              <Zap className="h-3.5 w-3.5 text-primary" />
              {transcodeCount} transcoding
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-muted/40 px-2.5 py-1 text-xs">
              <Film className="h-3.5 w-3.5 text-accent" />
              {remuxCount} remuxing
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-muted/40 px-2.5 py-1 text-xs">
              <Clock3 className="h-3.5 w-3.5 text-muted-foreground" />
              {watchItems.length} open
            </span>
            {playingCount > 0 ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-muted/40 px-2.5 py-1 text-xs">
                <Play className="h-3 w-3 fill-current text-primary" />
                {playingCount} playing
              </span>
            ) : null}
            {pausedCount > 0 ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-muted/40 px-2.5 py-1 text-xs">
                <Pause className="h-3 w-3 fill-current text-muted-foreground" />
                {pausedCount} paused
              </span>
            ) : null}
            {summary.hardwareCount > 0 ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-muted/40 px-2.5 py-1 text-xs">
                <Zap className="h-3.5 w-3.5 text-primary" />
                {summary.hardwareCount} accelerated
              </span>
            ) : null}
            {summary.cpuCount > 0 ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-muted/40 px-2.5 py-1 text-xs">
                <Cpu className="h-3.5 w-3.5 text-muted-foreground" />
                {summary.cpuCount} CPU
              </span>
            ) : null}
            {activeSessions.length > 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-11 w-full sm:ml-auto sm:h-9 sm:w-auto"
                disabled={stoppingAll}
                onClick={() => void handleStopAll()}
              >
                {stoppingAll ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Square className="h-3.5 w-3.5" />
                )}
                Stop all
              </Button>
            ) : null}
          </div>

          {error ? <p className="mt-3 text-sm text-red-400">{error}</p> : null}

          <div className="mt-4 space-y-4">
            {watchItems.length > 0 ? (
              <div>
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-sm font-semibold">Open playback</h3>
                  <span className="text-[11px] text-muted-foreground">{watchItems.length} open</span>
                </div>
                <div className="mt-2 space-y-2">
                  {watchItems.map((item) => {
                    const key = `${item.profile.id}:${item.itemType}:${item.itemId}`;
                    const session = sessionByWatchItem.get(key) ?? null;
                    return (
                      <WatchActivityRow
                        key={key}
                        item={item}
                        session={session}
                        profilesIncluded={profilesIncluded}
                        nowMs={nowMs}
                        stopping={Boolean(session && stoppingId === session.id) || stoppingAll}
                        onStop={(id) => void handleStop(id)}
                      />
                    );
                  })}
                </div>
              </div>
            ) : null}

            {unmatchedActiveSessions.length > 0 ? (
              <div>
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-sm font-semibold">Encoding now</h3>
                  <span className="text-[11px] text-muted-foreground">
                    {unmatchedActiveSessions.length} active
                  </span>
                </div>
                <div className="mt-2 space-y-2">
                  {unmatchedActiveSessions.map((session) => (
                    <SessionRow
                      key={session.id}
                      session={session}
                      nowMs={nowMs}
                      stopping={stoppingId === session.id || stoppingAll}
                      onStop={(id) => void handleStop(id)}
                    />
                  ))}
                </div>
              </div>
            ) : null}

            {watchItems.length === 0 && unmatchedActiveSessions.length === 0 ? (
              <div className="flex items-start gap-2.5 rounded-xl bg-muted/25 px-4 py-4 text-sm text-muted-foreground">
                <Play className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                No open playback right now. A movie or episode stays here while its watch page is open, even when paused.
              </div>
            ) : null}

            {summary.recent.length > 0 ? (
              <details className="rounded-xl bg-muted/20 px-3 py-2">
                <summary className="cursor-pointer text-sm font-medium">
                  Recent encoder sessions ({summary.recent.length})
                </summary>
                <div className="mt-2 space-y-2">
                  {summary.recent.map((session) => (
                    <SessionRow
                      key={session.id}
                      session={session}
                      nowMs={nowMs}
                      stopping={false}
                    />
                  ))}
                </div>
              </details>
            ) : null}
          </div>
        </>
      )}
    </SettingsSection>
  );
}
