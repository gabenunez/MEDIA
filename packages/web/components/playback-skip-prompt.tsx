"use client";

import type { PlaybackMarker } from "@media-app/shared";
import { useEffect, useRef } from "react";
import { SkipForward } from "lucide-react";
import { TvFocusButton } from "@/components/tv/tv-focus-link";
import { cn } from "@/lib/utils";

export function PlaybackSkipPrompt({
  marker,
  onSkip,
  tv = false,
  raised = false,
  besideNextEpisode = false,
  faded = false,
}: {
  marker: PlaybackMarker | null;
  onSkip: (marker: PlaybackMarker) => void;
  tv?: boolean;
  /** Lift above the bottom player chrome while controls are visible. */
  raised?: boolean;
  /** Keep clear of the next-episode card when it occupies the bottom-right corner. */
  besideNextEpisode?: boolean;
  /** Fade a late intro prompt while keeping the DOM node for the exit transition. */
  faded?: boolean;
}) {
  const promptRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!faded) return;
    const active = document.activeElement;
    if (active instanceof HTMLElement && promptRef.current?.contains(active)) {
      active.blur();
    }
  }, [faded]);

  if (!marker) return null;
  const label = marker.kind === "intro" ? (tv ? "Skip theme" : "Skip intro") : "Skip credits";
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
      ref={promptRef}
      className={cn("watch-skip-prompt", tv && "watch-skip-prompt--tv")}
      data-tv-skip-prompt={tv ? "" : undefined}
      data-raised={raised ? "true" : undefined}
      data-beside-next-episode={besideNextEpisode ? "true" : undefined}
      data-faded={faded ? "true" : undefined}
      inert={faded ? true : undefined}
    >
      {tv ? (
        <TvFocusButton
          data-skip-marker={marker.kind}
          data-tv-skip-marker={marker.kind}
          data-kind={marker.kind}
          data-tv-item={faded ? undefined : ""}
          tabIndex={faded ? -1 : 0}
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
          tabIndex={faded ? -1 : undefined}
          onClick={() => onSkip(marker)}
          className="watch-skip-button"
        >
          {content}
        </button>
      )}
    </div>
  );
}
