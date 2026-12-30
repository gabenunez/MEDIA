"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PlaybackMarker } from "@media-app/shared";
import { tvCreditsPromptAt } from "@/lib/playback-markers";
import { api } from "@/lib/api";
import { detectClientCapabilities } from "@/lib/client-capabilities";
import { routes } from "@/lib/routes";
import {
  buildPlaybackTitle,
  findEpisode,
  findNextEpisode,
  formatEpisodeLabel,
  nextEpisodePromptRemaining,
  resolvePlaybackStream,
  resolveWatchSessionQuality,
  rememberWatchPlaybackTitle,
  type NextEpisodeInfo,
  type PlaybackMediaDetail,
} from "@/lib/playback-utils";
import { preloadNextEpisodeArtwork } from "@/lib/prefetch-artwork";

export interface NextEpisodeCountdownState extends NextEpisodeInfo {
  /** Null for a manual Play now card that protects a later scene. */
  secondsLeft: number | null;
  /** Identity captured when the preview was built; prevents cross-episode reuse. */
  sourceEpisodeId: number;
  sourceMediaId: number | null;
}

function displaySecondsLeft(remaining: number): number {
  if (remaining <= 0) return 0;
  return Math.max(1, Math.ceil(remaining));
}

function sameCountdownPreview(
  current: NextEpisodeCountdownState,
  next: NextEpisodeInfo,
  secondsLeft: number | null,
  sourceEpisodeId: number,
  sourceMediaId: number | null,
): boolean {
  return current.episode.id === next.episode.id &&
    current.seasonNumber === next.seasonNumber &&
    current.episode.episodeNumber === next.episode.episodeNumber &&
    current.episode.title === next.episode.title &&
    current.episode.stillPath === next.episode.stillPath &&
    current.secondsLeft === secondsLeft &&
    current.sourceEpisodeId === sourceEpisodeId &&
    current.sourceMediaId === sourceMediaId;
}

export function useNextEpisodeCountdown(options: {
  type: "movie" | "episode";
  fileId: number;
  mediaId: string | null;
  media: PlaybackMediaDetail | null;
  enabled?: boolean;
  /** Start the 15-second next-episode timer when high-confidence credits begin. */
  creditsStartSeconds?: number | null;
  tvCreditsMarker?: PlaybackMarker | null;
  onNavigate: (href: string) => void;
  onFinished?: () => void;
}) {
  const { type, fileId, mediaId, media, enabled = true, creditsStartSeconds = null, tvCreditsMarker = null, onNavigate, onFinished } = options;
  const parsedMediaId = mediaId && Number.isFinite(parseInt(mediaId, 10))
    ? parseInt(mediaId, 10)
    : null;
  const mediaBelongsToCurrentItem = useCallback((detail: PlaybackMediaDetail | null): detail is PlaybackMediaDetail => {
    if (!detail || type !== "episode" || parsedMediaId == null || !Number.isFinite(fileId) || fileId <= 0) {
      return false;
    }
    if (detail.id != null && detail.id !== parsedMediaId) return false;
    return findEpisode(detail, fileId) !== null;
  }, [fileId, parsedMediaId, type]);

  const [rawCountdown, setCountdown] = useState<NextEpisodeCountdownState | null>(null);
  const onFinishedRef = useRef(onFinished);
  const dismissedRef = useRef(false);
  const navigatingRef = useRef(false);
  const mediaRef = useRef(media);
  const creditsStartRef = useRef(creditsStartSeconds);
  const tvCreditsRef = useRef(tvCreditsMarker);
  const tvCountdownStartRef = useRef<number | null>(null);
  onFinishedRef.current = onFinished;
  mediaRef.current = media;
  creditsStartRef.current = creditsStartSeconds;
  tvCreditsRef.current = tvCreditsMarker;

  const countdown = rawCountdown &&
    rawCountdown.sourceEpisodeId === fileId &&
    rawCountdown.sourceMediaId === parsedMediaId &&
    mediaBelongsToCurrentItem(media)
    ? rawCountdown
    : null;
  const countdownRef = useRef(countdown);
  countdownRef.current = countdown;

  const clearCountdown = useCallback(() => {
    setCountdown(null);
  }, []);

  const resolveNext = useCallback((): NextEpisodeInfo | null => {
    if (type !== "episode" || parsedMediaId == null) return null;
    const detail = mediaRef.current;
    if (!mediaBelongsToCurrentItem(detail)) return null;
    return findNextEpisode(detail, fileId);
  }, [fileId, mediaBelongsToCurrentItem, parsedMediaId, type]);

  const advanceToNextEpisode = useCallback(
    (next: NextEpisodeInfo) => {
      if (navigatingRef.current) return;
      if (parsedMediaId == null) {
        onFinishedRef.current?.();
        return;
      }

      // Never navigate to a snapshot that no longer matches the current
      // episode's canonical successor. This prevents stale timers or playback
      // events from skipping an episode.
      const canonical = resolveNext();
      if (
        !canonical ||
        canonical.episode.id !== next.episode.id ||
        canonical.seasonNumber !== next.seasonNumber
      ) {
        return;
      }

      navigatingRef.current = true;
      const detail = mediaRef.current;
      if (detail) {
        rememberWatchPlaybackTitle(
          "episode",
          canonical.episode.id,
          buildPlaybackTitle("episode", detail, canonical.episode.id),
        );
      }
      clearCountdown();
      onNavigate(routes.watch(
        "episode",
        canonical.episode.id,
        parsedMediaId,
        { startSeconds: 0 },
      ));
    },
    [clearCountdown, onNavigate, parsedMediaId, resolveNext],
  );

  const warmNextEpisodeStream = useCallback((next: NextEpisodeInfo) => {
    void detectClientCapabilities()
      .then((capabilities) =>
        api.getStreamInfo(next.episode.id, "episode", capabilities),
      )
      .then((info) => {
        const initial = resolveWatchSessionQuality(info, {
          itemType: "episode",
          itemId: next.episode.id,
        });
        const playback = resolvePlaybackStream(initial.quality, info);
        const relativeUrl = api.streamUrl(
          next.episode.id,
          "episode",
          initial.quality,
          playback.usingHls ? 0 : undefined,
          0,
          playback.hlsQuality,
        );

        if (playback.usingHls || !playback.audioCompatNotice) {
          void fetch(relativeUrl, { credentials: "include" }).catch(() => {});
        }
      })
      .catch(() => {});
  }, []);

  const showOrUpdateCountdown = useCallback(
    (next: NextEpisodeInfo, remaining: number | null) => {
      const canonical = resolveNext();
      if (
        !canonical ||
        canonical.episode.id !== next.episode.id ||
        canonical.seasonNumber !== next.seasonNumber
      ) {
        setCountdown(null);
        return;
      }

      const secondsLeft = remaining === null ? null : displaySecondsLeft(remaining);
      const detail = mediaRef.current;
      setCountdown((current) => {
        if (
          current &&
          sameCountdownPreview(
            current,
            canonical,
            secondsLeft,
            fileId,
            parsedMediaId,
          )
        ) {
          return current;
        }
        if (
          !current ||
          current.sourceEpisodeId !== fileId ||
          current.sourceMediaId !== parsedMediaId ||
          current.episode.id !== canonical.episode.id ||
          current.seasonNumber !== canonical.seasonNumber ||
          current.episode.stillPath !== canonical.episode.stillPath
        ) {
          if (!current || current.episode.id !== canonical.episode.id) {
            warmNextEpisodeStream(canonical);
          }
          preloadNextEpisodeArtwork(canonical, detail);
        }
        return {
          ...canonical,
          secondsLeft,
          sourceEpisodeId: fileId,
          sourceMediaId: parsedMediaId,
        };
      });
    },
    [fileId, parsedMediaId, resolveNext, warmNextEpisodeStream],
  );

  /** Drive the card from the playhead — appears in the last N seconds. */
  const syncPlaybackProgress = useCallback(
    (absoluteSeconds: number, durationSeconds: number) => {
      if (!enabled || navigatingRef.current || dismissedRef.current) return;
      if (type !== "episode" || parsedMediaId == null) return;

      const tvCredits = tvCreditsPromptAt(tvCreditsRef.current, absoluteSeconds, durationSeconds);
      if (tvCredits === "countdown") {
        // Give the card its normal countdown even when a resume or seek first
        // lands deep in the credits. Keep using the media clock so pause works.
        tvCountdownStartRef.current ??= absoluteSeconds;
      } else {
        tvCountdownStartRef.current = null;
      }
      if (tvCredits === "preview") {
        const next = resolveNext();
        if (next) showOrUpdateCountdown(next, null);
        else if (countdownRef.current) clearCountdown();
        return;
      }
      const prompt = nextEpisodePromptRemaining({
        absoluteSeconds,
        durationSeconds,
        creditsStartSeconds: tvCountdownStartRef.current ?? creditsStartRef.current,
      });
      if (prompt.autoAdvance) {
        const next = resolveNext();
        if (next) advanceToNextEpisode(next);
        return;
      }
      const { remaining } = prompt;

      if (remaining === null) {
        // Seeked back out of the window — hide, but allow it again later.
        if (countdownRef.current) clearCountdown();
        return;
      }

      const next = resolveNext();
      if (!next) {
        if (countdownRef.current) clearCountdown();
        return;
      }

      // End of file is handled by notifyPlaybackEnded to avoid double navigate.
      if (remaining <= 0.05) return;

      showOrUpdateCountdown(next, remaining);
    },
    [
      enabled,
      type,
      parsedMediaId,
      resolveNext,
      showOrUpdateCountdown,
      clearCountdown,
      advanceToNextEpisode,
    ],
  );

  /**
   * Episode ended. Play the current episode's canonical successor unless the
   * user cancelled the prompt, or leave watch when there is no next episode.
   */
  const notifyPlaybackEnded = useCallback(() => {
    if (!enabled || navigatingRef.current) return;

    if (type !== "episode" || parsedMediaId == null) {
      onFinishedRef.current?.();
      return;
    }

    if (dismissedRef.current) {
      onFinishedRef.current?.();
      return;
    }

    const next = resolveNext();
    if (!next) {
      onFinishedRef.current?.();
      return;
    }

    advanceToNextEpisode(next);
  }, [advanceToNextEpisode, enabled, parsedMediaId, resolveNext, type]);

  const cancelCountdown = useCallback(() => {
    dismissedRef.current = true;
    clearCountdown();
  }, [clearCountdown]);

  useEffect(() => {
    dismissedRef.current = false;
    navigatingRef.current = false;
    tvCountdownStartRef.current = null;
    clearCountdown();
  }, [enabled, type, fileId, mediaId, clearCountdown]);

  useEffect(() => {
    if (!enabled || type !== "episode" || !mediaBelongsToCurrentItem(media)) return;
    const next = findNextEpisode(media, fileId);
    if (!next) return;
    preloadNextEpisodeArtwork(next, media);
  }, [enabled, type, media, fileId, mediaBelongsToCurrentItem]);

  return {
    countdown,
    countdownLabel: countdown
      ? formatEpisodeLabel(countdown.episode, countdown.seasonNumber)
      : null,
    syncPlaybackProgress,
    notifyPlaybackEnded,
    /** @deprecated Prefer syncPlaybackProgress + notifyPlaybackEnded */
    startNextEpisodeCountdown: notifyPlaybackEnded,
    cancelCountdown,
    playNextEpisodeNow: () => {
      const next = resolveNext();
      if (next) advanceToNextEpisode(next);
    },
  };
}
