"use client";

import type { PlaybackMarker } from "@media-app/shared";
import { SkipForward } from "lucide-react";
import { TvFocusButton } from "@/components/tv/tv-focus-link";
import { cn } from "@/lib/utils";

export function PlaybackSkipPrompt({
  marker,
  onSkip,
  tv = false,
}: {
  marker: PlaybackMarker | null;
  onSkip: (marker: PlaybackMarker) => void;
  tv?: boolean;
}) {
  if (!marker) return null;
  const label = marker.kind === "intro" ? "Skip intro" : "Skip credits";
  const className = cn(
    "pointer-events-auto inline-flex items-center gap-2 rounded-full border px-4 py-2.5 text-sm font-bold shadow-[0_12px_36px_rgba(0,0,0,0.48)] backdrop-blur-sm transition-colors",
    marker.kind === "intro"
      ? "border-accent/35 bg-black/80 text-accent hover:bg-accent hover:text-accent-foreground"
      : "border-primary/35 bg-black/80 text-primary hover:bg-primary hover:text-primary-foreground",
  );
  return (
    <div className="pointer-events-none absolute right-4 top-20 z-30 sm:right-6 sm:top-24">
      {tv ? (
        <TvFocusButton
          data-tv-skip-marker={marker.kind}
          autoFocus
          onClick={() => onSkip(marker)}
          className={className}
        >
          <SkipForward className="size-4" aria-hidden="true" />
          {label}
        </TvFocusButton>
      ) : (
        <button type="button" onClick={() => onSkip(marker)} className={className}>
          <SkipForward className="size-4" aria-hidden="true" />
          {label}
        </button>
      )}
    </div>
  );
}
