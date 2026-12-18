"use client";

import { useTvMode } from "@/lib/tv-mode";
import { MediaDetailView, TvMediaView } from "@/components/tv/views/media-view";
import type { MediaDetail } from "./types";

export function MediaPageBody({ media }: { media: MediaDetail }) {
  const isTvMode = useTvMode();

  if (isTvMode) {
    return (
      <div data-tv-only>
        <TvMediaView media={media} />
      </div>
    );
  }

  return (
    <div data-web-only>
      <MediaDetailView media={media} includeDocumentTitle includeTheme />
    </div>
  );
}
