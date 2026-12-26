"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PlaybackMarker } from "@media-app/shared";
import { tvCreditsPromptAt } from "@/lib/playback-markers";
import { api } from "@/lib/api";
import { detectClientCapabilities } from "@/lib/client-capabilities";
import { routes } from "@/lib/routes";
import {
  buildPlaybackTitle,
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
}

function displaySecondsLeft(remaining: number): number {
  if (remaining <= 0) return 0;
  return Math.max(1, Math.ceil(remaining));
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
  const [countdown, setCountdown] = useState<NextEpisodeCountdownState | null>(null);
  const onFinishedRef = useRef(onFinished);
  const dismissedRef = useRef(false);
  const navigatingRef = useRef(false);
  const mediaRef = useRef(media);
  const countdownRef = useRef(countdown);
  const creditsStartRef = useRef(creditsStartSeconds);
  const tvCreditsRef = useRef(tvCreditsMarker);
  const tvCountdownStartRef = useRef<number | null>(null);
  onFinishedRef.current = onFinished;
  mediaRef.current = media;
  countdownRef.current = countdown;
  creditsStartRef.current = creditsStartSeconds;
  tvCreditsRef.current = tvCreditsMarker;

  const clearCountdown = useCallback(() => {
    setCountdown(null);
  }, []);

  const playNextEpisodeNow = useCallback(
    (next: NextEpisodeInfo) => {
      if (navigatingRef.current) return;
      if (!mediaId) {
        onFinishedRef.current?.();
        return;
      }

      navigatingRef.current = true;
      const detail = mediaRef.current;
      if (detail) {
        rememberWatchPlaybackTitle(
          "episode",
          next.episode.id,
          buildPlaybackTitle("episode", detail, next.episode.id),
        );
      }
      clearCountdown();
      onNavigate(routes.watch("episode", next.episode.id, parseInt(mediaId, 10), { startSeconds: 0 }));
    },
    [clearCountdown, mediaId, onNavigate],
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

  const resolveNext = useCallback((): NextEpisodeInfo | null => {
    if (type !== "episode" || !mediaId) return null;
    const detail = mediaRef.current;
    if (!detail) return null;
    return findNextEpisode(detail, fileId);
  }, [type, mediaId, fileId]);

  const showOrUpdateCountdown = useCallback(
    (next: NextEpisodeInfo, remaining: number | null) => {
      const secondsLeft = remaining === null ? null : displaySecondsLeft(remaining);
      const detail = mediaRef.current;
      setCountdown((current) => {
        if (
          current &&
          current.episode.id === next.episode.id &&
          current.secondsLeft === secondsLeft
        ) {
          return current;
        }
        if (!current || current.episode.id !== next.episode.id) {
          preloadNextEpisodeArtwork(next, detail);
          warmNextEpisodeStream(next);
        }
        return { ...next, secondsLeft };
      });
    },
    [warmNextEpisodeStream],
  );

  /** Drive the card from the playhead — appears in the last N seconds. */
  const syncPlaybackProgress = useCallback(
    (absoluteSeconds: number, durationSeconds: number) => {
      if (!enabled || navigatingRef.current || dismissedRef.current) return;
      if (type !== "episode" || !mediaId) return;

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
        return;
      }
      const prompt = nextEpisodePromptRemaining({
        absoluteSeconds,
        durationSeconds,
        creditsStartSeconds: tvCountdownStartRef.current ?? creditsStartRef.current,
      });
      if (prompt.autoAdvance) {
        const next = resolveNext();
        if (next) playNextEpisodeNow(next);
        return;
      }
      const { remaining } = prompt;

      if (remaining === null) {
        // Seeked back out of the window — hide, but allow it again later.
        if (countdownRef.current) clearCountdown();
        return;
      }

      const next = resolveNext();
      if (!next) return;

      // End of file is handled by notifyPlaybackEnded to avoid double navigate.
      if (remaining <= 0.05) return;

      showOrUpdateCountdown(next, remaining);
    },
    [
      enabled,
      type,
      mediaId,
      resolveNext,
      showOrUpdateCountdown,
      clearCountdown,
      playNextEpisodeNow,
    ],
  );

  /**
   * Episode ended. Play next unless the user cancelled the prompt, or leave
   * watch when there is no next episode.
   */
  const notifyPlaybackEnded = useCallback(() => {
    if (!enabled || navigatingRef.current) return;

    if (type !== "episode" || !mediaId) {
      onFinishedRef.current?.();
      return;
    }

    if (dismissedRef.current) {
      onFinishedRef.current?.();
      return;
    }

    const next = resolveNext() ?? countdownRef.current;
    if (!next) {
      onFinishedRef.current?.();
      return;
    }

    playNextEpisodeNow(next);
  }, [enabled, type, mediaId, resolveNext, playNextEpisodeNow]);

  const cancelCountdown = useCallback(() => {
    dismissedRef.current = true;
    clearCountdown();
  }, [clearCountdown]);

  useEffect(() => {
    dismissedRef.current = false;
    navigatingRef.current = false;
    tvCountdownStartRef.current = null;
    clearCountdown();
  }, [enabled, fileId, clearCountdown]);

  useEffect(() => {
    if (!enabled || type !== "episode" || !media) return;
    const next = findNextEpisode(media, fileId);
    if (!next) return;
    preloadNextEpisodeArtwork(next, media);
  }, [enabled, type, media, fileId]);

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
      const next = countdownRef.current ?? resolveNext();
      if (next) playNextEpisodeNow(next);
    },
  };
}
