"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { usePreloadedImage } from "@/lib/use-preloaded-image";
import { MediaImage } from "@/components/media-image";
import { PLAYBACK_IMAGE_QUALITY, PLAYBACK_IMAGE_WIDTH } from "@/lib/next-image-url";

interface PlaybackPosterBackdropProps {
  previewUrl: string | null;
  posterUrl: string | null;
  visible: boolean;
  /** Native ExoPlayer sits behind the WebView — avoid opaque letterbox fill. */
  transparentBackground?: boolean;
  className?: string;
}

export function PlaybackPosterBackdrop({
  previewUrl,
  posterUrl,
  visible,
  transparentBackground = false,
  className,
}: PlaybackPosterBackdropProps) {
  const [failedPreview, setFailedPreview] = useState<string | null>(null);
  const useLandscape = Boolean(previewUrl && previewUrl !== failedPreview);
  const src = useLandscape ? previewUrl : posterUrl;
  const ready = usePreloadedImage(
    visible ? src : null,
    PLAYBACK_IMAGE_WIDTH,
    PLAYBACK_IMAGE_QUALITY,
  );

  if (!visible || !src) return null;

  return (
    <MediaImage
      key={src}
      src={src}
      alt=""
      fill
      priority
      quality={PLAYBACK_IMAGE_QUALITY}
      sizes="100vw"
      className={cn(
        "pointer-events-none absolute inset-0 z-[1] transition-opacity duration-150",
        useLandscape ? "object-cover" : "object-contain",
        transparentBackground ? "bg-transparent" : "bg-black",
        ready ? "opacity-100" : "opacity-0",
        className,
      )}
      onError={useLandscape ? () => setFailedPreview(src) : undefined}
    />
  );
}
