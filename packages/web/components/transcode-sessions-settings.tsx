"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Cpu,
  Film,
  Loader2,
  MonitorPlay,
  Square,
  Zap,
} from "lucide-react";
import type {
  TranscodeSessionReport,
  TranscodeSessionSnapshot,
} from "@media-app/shared";
import { api } from "@/lib/api";
import { SettingsSection } from "@/components/settings-shell";
import { Button } from "@/components/ui/button";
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
import { cn } from "@/lib/utils";

function SessionStatusBadge({ session }: { session: TranscodeSessionSnapshot }) {
  const active = transcodeSessionIsActive(session);
  const failed = session.phase === "failed";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium",
        active && "bg-primary/15 text-primary",
        failed && "bg-red-500/15 text-red-300",
        !active && !failed && "bg-muted/60 text-muted-foreground",
      )}
    >
      {active ? (
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary" />
      ) : null}
      {transcodeSessionPhaseLabel(session)}
    </span>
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
      <div className="flex items-start gap-3">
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
            <p className="truncate text-sm font-medium">{transcodeSessionTitle(session)}</p>
            <SessionStatusBadge session={session} />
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
                <span>{Math.round(progress)}%</span>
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

export function TranscodeSessionsSettings() {
  const [report, setReport] = useState<TranscodeSessionReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stoppingId, setStoppingId] = useState<string | null>(null);
  const [stoppingAll, setStoppingAll] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [expanded, setExpanded] = useState(false);
  const hadActivity = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const next = await api.getTranscodeSessions();
      setReport(next);
      setError(null);
      setNowMs(Date.now());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't refresh playback sessions.");
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const poll = async () => {
      await refresh();
      if (!cancelled) timer = setTimeout(poll, 2000);
    };
    void poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [refresh]);

  const handleStop = async (id: string) => {
    setStoppingId(id);
    try {
      const result = await api.stopTranscodeSession(id);
      setReport(result.report);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't stop that session.");
    } finally {
      setStoppingId(null);
    }
  };

  const handleStopAll = async () => {
    setStoppingAll(true);
    try {
      const result = await api.stopAllTranscodeSessions();
      setReport(result.report);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't stop playback sessions.");
    } finally {
      setStoppingAll(false);
    }
  };

  const summary = useMemo(() => summarizeTranscodeSessions(report), [report]);
  const active = useMemo(
    () => (report?.sessions ?? []).filter(transcodeSessionIsActive),
    [report],
  );
  const needsAttention = active.length > 0 || Boolean(error);

  useEffect(() => {
    if (needsAttention && !hadActivity.current) setExpanded(true);
    hadActivity.current = needsAttention;
  }, [needsAttention]);

  const sessionStatus = error
    ? "Connection issue"
    : summary.activeCount > 0
      ? `${summary.activeCount} active`
      : "Idle";

  return (
    <SettingsSection
      collapsible
      open={expanded}
      onOpenChange={setExpanded}
      status={sessionStatus}
      statusTone={error ? "attention" : summary.activeCount > 0 ? "positive" : "neutral"}
      icon={Activity}
      title="Playback sessions"
      description="Live HLS transcoding and remuxing work. Direct-play streams do not need an encoder and are not listed."
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-muted/40 px-2.5 py-1 text-xs">
          <MonitorPlay className="h-3.5 w-3.5 text-primary" />
          {summary.activeCount} of {summary.limit} active
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-muted/40 px-2.5 py-1 text-xs">
          <Zap className="h-3.5 w-3.5 text-primary" />
          {summary.hardwareCount} accelerated
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-muted/40 px-2.5 py-1 text-xs">
          <Cpu className="h-3.5 w-3.5 text-muted-foreground" />
          {summary.cpuCount} CPU
        </span>
        {summary.remuxCount > 0 ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-muted/40 px-2.5 py-1 text-xs">
            <Film className="h-3.5 w-3.5 text-muted-foreground" />
            {summary.remuxCount} remux
          </span>
        ) : null}
        {summary.activeCount > 0 ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="ml-auto"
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

      <div className="mt-3 space-y-2">
        {active.length > 0 ? (
          active.map((session) => (
            <SessionRow
              key={session.id}
              session={session}
              nowMs={nowMs}
              stopping={stoppingId === session.id || stoppingAll}
              onStop={(id) => void handleStop(id)}
            />
          ))
        ) : (
          <div className="rounded-xl bg-muted/25 px-4 py-4 text-sm text-muted-foreground">
            No active transcodes. Start a movie or episode that needs conversion and it will appear here.
          </div>
        )}
      </div>

      {summary.recent.length > 0 ? (
        <details className="mt-3 rounded-xl bg-muted/20 px-3 py-2">
          <summary className="cursor-pointer text-sm font-medium">
            Recent sessions ({summary.recent.length})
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
    </SettingsSection>
  );
}
