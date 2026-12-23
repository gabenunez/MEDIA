"use client";

import dynamic from "next/dynamic";

/**
 * Load the generated placeholder artwork on demand. Pages whose artwork loads
 * normally never pay for this chunk, while missing or failed images fetch it
 * only when the fallback actually renders.
 */
export const MediaArtPlaceholder = dynamic(
  () => import("@/components/media-art-placeholder").then((mod) => mod.MediaArtPlaceholder),
  {
    ssr: true,
    loading: () => null,
  },
);
