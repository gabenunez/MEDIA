"use client";

import { findActiveCues, parseStyledWebVttCues, type WebVttCue } from "@media-app/shared";
import { subtitleLookupSeconds } from "@/lib/subtitle-sync";
import { subtitleCuePlacementStyle } from "@/lib/subtitle-overlay-layout";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useSubtitleStyles } from "@/components/subtitle-style-settings";
import { playbackSubtitleAppearance } from "@/lib/subtitle-styles";
import { shouldClearCaptionOverlayOnEmptied } from "@/lib/tv-watch-subtitles";
import { cn } from "@/lib/utils";

export function sameActiveCueSet(
  previous: readonly WebVttCue[],
  next: readonly WebVttCue[],
): boolean {
  return previous.length === next.length && previous.every((cue, index) => cue === next[index]);
}

export function WebSubtitleCueOverlay({
  videoRef,
  vtt,
  getPlaybackSeconds,
  syncDelaySeconds = 0,
  streamEpoch = 0,
  hidden = false,
  className,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  vtt: string | null;
  getPlaybackSeconds: () => number;
  /** Positive values show the active subtitle later, in seconds. */
  syncDelaySeconds?: number;
  /** Increment when the playback source restarts (seek/HLS generation). */
  streamEpoch?: number;
  /** Hide while watch menus or dialogs cover the lower chrome. */
  hidden?: boolean;
  className?: string;
}) {
  const { styles } = useSubtitleStyles();
  const [activeCues, setActiveCues] = useState<WebVttCue[]>([]);
  const [playbackReady, setPlaybackReady] = useState(false);
  const cues = useMemo(() => (vtt ? parseStyledWebVttCues(vtt) : []), [vtt]);
  const getPlaybackSecondsRef = useRef(getPlaybackSeconds);
  getPlaybackSecondsRef.current = getPlaybackSeconds;
  const syncDelayRef = useRef(syncDelaySeconds);
  syncDelayRef.current = syncDelaySeconds;

  useEffect(() => {
    setPlaybackReady(false);
  }, [streamEpoch]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const onPlaying = () => setPlaybackReady(true);
    const onEmptied = () => {
      if (shouldClearCaptionOverlayOnEmptied()) setPlaybackReady(false);
    };

    video.addEventListener("playing", onPlaying);
    video.addEventListener("emptied", onEmptied);

    if (!video.paused && !video.ended && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
      setPlaybackReady(true);
    }

    return () => {
      video.removeEventListener("playing", onPlaying);
      video.removeEventListener("emptied", onEmptied);
    };
  }, [videoRef, streamEpoch]);

  useEffect(() => {
    if (cues.length === 0) {
      setActiveCues([]);
      return;
    }

    const video = videoRef.current;
    let pollTimer: ReturnType<typeof setInterval> | null = null;

    const update = () => {
      const next = findActiveCues(
        cues,
        subtitleLookupSeconds(getPlaybackSecondsRef.current(), syncDelayRef.current),
      );
      setActiveCues((current) => sameActiveCueSet(current, next) ? current : next);
    };

    const stopPolling = () => {
      if (pollTimer != null) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    // timeupdate is sparse (~4Hz); poll while playing so short cues aren't missed.
    const startPolling = () => {
      if (pollTimer != null) return;
      pollTimer = setInterval(update, 100);
    };

    if (!video) {
      setPlaybackReady(true);
      update();
      startPolling();
      return () => stopPolling();
    }

    const onPlay = () => {
      update();
      startPolling();
    };
    const onPause = () => {
      stopPolling();
      update();
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        stopPolling();
        return;
      }
      update();
      if (!video.paused && !video.ended) startPolling();
    };

    video.addEventListener("timeupdate", update);
    video.addEventListener("seeking", update);
    video.addEventListener("seeked", update);
    video.addEventListener("loadedmetadata", update);
    video.addEventListener("play", onPlay);
    video.addEventListener("playing", onPlay);
    video.addEventListener("pause", onPause);
    video.addEventListener("ended", onPause);
    document.addEventListener("visibilitychange", onVisibility);
    update();
    if (document.visibilityState !== "hidden" && !video.paused && !video.ended) startPolling();

    return () => {
      stopPolling();
      video.removeEventListener("timeupdate", update);
      video.removeEventListener("seeking", update);
      video.removeEventListener("seeked", update);
      video.removeEventListener("loadedmetadata", update);
      video.removeEventListener("play", onPlay);
      video.removeEventListener("playing", onPlay);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("ended", onPause);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [videoRef, cues, playbackReady, getPlaybackSeconds, syncDelaySeconds]);

  if (hidden || !playbackReady || activeCues.length === 0) return null;

  const appearance = playbackSubtitleAppearance(styles);

  return (
    <div
      className={cn("pointer-events-none absolute inset-0 z-[15]", className)}
      role="region"
      aria-live="polite"
      aria-atomic="true"
      aria-label="Subtitles"
    >
      {activeCues.map((cue, cueIndex) => {
        const placement = subtitleCuePlacementStyle(cue);
        const segments = cue.segments?.length
          ? cue.segments
          : [{ text: cue.text }];
        return (
          <div
            key={`${cue.start}-${cue.end}-${cueIndex}`}
            className="absolute px-6 sm:px-10"
            style={placement}
          >
            <div
              className="mx-auto inline-block max-w-4xl whitespace-pre-wrap text-balance"
              style={{
                color: appearance.color,
                backgroundColor: appearance.backgroundColor,
                fontSize: appearance.fontSize,
                fontFamily: appearance.fontFamily,
                textShadow: appearance.textShadow,
                lineHeight: appearance.lineHeight,
                padding: appearance.padding,
                borderRadius: appearance.borderRadius,
              }}
            >
              {segments.map((segment, segmentIndex) => (
                <span
                  key={segmentIndex}
                  style={{
                    color: segment.color ?? appearance.color,
                    backgroundColor: segment.backgroundColor,
                    fontFamily: segment.fontFamily ?? appearance.fontFamily,
                    fontSize: segment.fontSize,
                    fontWeight: segment.fontWeight,
                    fontStyle: segment.fontStyle,
                    textDecoration: segment.textDecoration,
                  }}
                >
                  {segment.text}
                </span>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
