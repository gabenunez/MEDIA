import type { PlaybackMarker } from "@media-app/shared";
import { cn } from "@/lib/utils";
import { playbackMarkerSpanPercent } from "@/lib/playback-markers";

export function PlaybackMarkerSpans({
  markers,
  durationMs,
}: {
  markers: readonly PlaybackMarker[];
  durationMs: number;
}) {
  if (!(durationMs > 0)) return null;
  return markers.map((marker) => {
    const span = playbackMarkerSpanPercent(marker, durationMs);
    if (!span) return null;
    return (
      <span
        key={marker.kind}
        aria-hidden="true"
        data-playback-marker-span={marker.kind}
        className={cn(
          "watch-skip-span",
          marker.kind === "intro" ? "watch-skip-span--intro" : "watch-skip-span--credits",
        )}
        style={{ left: `${span.left}%`, width: `${span.width}%` }}
      />
    );
  });
}
