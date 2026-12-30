"use client";

import { useEffect, useState } from "react";
import type { PlaybackMarker } from "@media-app/shared";
import { api, type StreamInfo } from "@/lib/api";
import { startVisibilityAwarePolling } from "@/lib/visibility-poll";

const MARKER_POLL_MS = 4_000;

interface MarkerState {
  fileId: number | null;
  markers: PlaybackMarker[];
  analyzed: boolean;
}

/**
 * Playback stream info embeds already-known markers. If idle analysis is
 * still running, poll the lightweight marker endpoint until it finishes.
 */
export function usePlaybackMarkers(
  type: "movie" | "episode",
  fileId: number,
  streamInfo: StreamInfo | null,
): { markers: PlaybackMarker[]; analyzed: boolean } {
  const [state, setState] = useState<MarkerState>({
    fileId: null,
    markers: [],
    analyzed: false,
  });

  useEffect(() => {
    if (!streamInfo || streamInfo.id !== fileId) return;
    setState({
      fileId,
      markers: streamInfo.markers ?? [],
      analyzed: streamInfo.markersAnalyzed === true,
    });
  }, [fileId, streamInfo]);

  useEffect(() => {
    if (!streamInfo || streamInfo.id !== fileId || state.analyzed) return;
    let cancelled = false;
    const stop = startVisibilityAwarePolling({
      poll: async () => {
        const next = await api.getPlaybackMarkers(fileId, type);
        if (!cancelled) {
          setState((current) => ({
            fileId,
            // Stream metadata can expose embedded chapter markers before the
            // background worker has persisted them. Keep those visible while
            // polling instead of briefly blanking the skip regions.
            markers: next.analyzed || next.markers.length > 0 || current.fileId !== fileId
              ? next.markers
              : current.markers,
            analyzed: next.analyzed,
          }));
        }
        return next.analyzed;
      },
      nextDelayMs: (analyzed, failed) => !failed && analyzed ? null : MARKER_POLL_MS,
    });
    return () => {
      cancelled = true;
      stop();
    };
  }, [fileId, state.analyzed, streamInfo, type]);

  if (state.fileId !== fileId) return { markers: [], analyzed: false };
  return { markers: state.markers, analyzed: state.analyzed };
}
