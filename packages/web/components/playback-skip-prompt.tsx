"use client";

import type { PlaybackMarker } from "@media-app/shared";
import { SkipForward } from "lucide-react";
import { TvFocusButton } from "@/components/tv/tv-focus-link";
import { cn } from "@/lib/utils";

export function PlaybackSkipPrompt({
  marker,
  onSkip,
  tv = false,
  raised = false,
  besideNextEpisode = false,
}: {
  marker: PlaybackMarker | null;
  onSkip: (marker: PlaybackMarker) => void;
  tv?: boolean;
  /** Lift above the bottom player chrome while controls are visible. */
  raised?: boolean;
  /** Keep clear of the next-episode card when it occupies the bottom-right corner. */
  besideNextEpisode?: boolean;
}) {
  if (!marker) return null;
  const label = marker.kind === "intro" ? "Skip intro" : "Skip credits";
  const content = (
    <>
      <span className="watch-skip-icon" aria-hidden="true">
        <SkipForward className="h-4 w-4" />
      </span>
      <span>{label}</span>
    </>
  );
  return (
    <div
      className={cn("watch-skip-prompt", tv && "watch-skip-prompt--tv")}
      data-raised={raised ? "true" : undefined}
      data-beside-next-episode={besideNextEpisode ? "true" : undefined}
    >
      {tv ? (
        <TvFocusButton
          data-skip-marker={marker.kind}
          data-tv-skip-marker={marker.kind}
          data-kind={marker.kind}
          autoFocus
          onClick={() => onSkip(marker)}
          className="watch-skip-button"
        >
          {content}
        </TvFocusButton>
      ) : (
        <button
          type="button"
          data-skip-marker={marker.kind}
          data-kind={marker.kind}
          onClick={() => onSkip(marker)}
          className="watch-skip-button"
        >
          {content}
        </button>
      )}
    </div>
  );
}
