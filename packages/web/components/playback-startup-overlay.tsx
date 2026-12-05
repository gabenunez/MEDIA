import { Play } from "lucide-react";
import type { PlaybackHlsQuality } from "@/lib/playback-utils";

interface PlaybackStartupOverlayProps {
  preparing: boolean;
  buffering: boolean;
  hlsQuality?: PlaybackHlsQuality;
  transparentBackground?: boolean;
}

export function PlaybackStartupOverlay({
  preparing,
  buffering,
  hlsQuality,
  transparentBackground = false,
}: PlaybackStartupOverlayProps) {
  const isOriginal = hlsQuality === "original" || hlsQuality === "remux";
  const resolution = preparing || buffering || isOriginal ? undefined : hlsQuality;
  const message = preparing
    ? "Preparing playback"
    : buffering
      ? "Buffering"
      : isOriginal
        ? "Preparing original stream"
        : resolution
          ? "Starting stream"
          : "Loading video";

  return (
    <div
      className="watch-startup-overlay pointer-events-none absolute inset-0 z-10 grid place-items-center px-4"
      data-dimmed={!transparentBackground}
    >
      <div className="watch-startup-status" role="status">
        <span className="watch-startup-frame" aria-hidden="true">
          <Play className="watch-startup-icon" />
        </span>
        <span>{message}</span>
        {resolution ? <span className="watch-startup-resolution">{resolution}</span> : null}
      </div>
    </div>
  );
}
