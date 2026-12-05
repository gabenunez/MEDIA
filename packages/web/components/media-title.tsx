"use client";

import { useCallback, useState } from "react";
import { titleLogoSources } from "@/lib/title-logo";
import { cn } from "@/lib/utils";

export function MediaTitle({
  id,
  title,
  logoPath,
  logoDataUrl,
  className,
  logoSlotClassName,
  textClassName,
}: {
  id?: string;
  title: string;
  logoPath?: string | null;
  logoDataUrl?: string | null;
  className?: string;
  logoSlotClassName?: string;
  textClassName?: string;
}) {
  // A live catalog refresh can finish a scan while this page is open. Keep the
  // heading chosen for this visit; the next visit uses the updated artwork.
  const [artwork] = useState(() => titleLogoSources(logoPath, logoDataUrl));
  const text = <span className={cn("media-title-text", textClassName)}>{title}</span>;

  return (
    <h1 id={id} className={className}>
      {artwork.src ? (
        <MediaTitleArtwork src={artwork.src} fallback={artwork.fallback} className={logoSlotClassName}>
          {text}
        </MediaTitleArtwork>
      ) : (
        text
      )}
    </h1>
  );
}

function MediaTitleArtwork({ src: firstSrc, fallback, className, children }: {
  src: string;
  fallback: string | null;
  className?: string;
  children: React.ReactNode;
}) {
  const [src, setSrc] = useState<string | null>(firstSrc);
  const handleError = useCallback((failedSrc: string) => {
    setSrc((current) => current !== failedSrc ? current : failedSrc === firstSrc ? fallback : null);
  }, [firstSrc, fallback]);
  const catchEarlyError = useCallback((image: HTMLImageElement | null) => {
    if (src && image?.complete && image.currentSrc && !image.naturalWidth) handleError(src);
  }, [handleError, src]);

  return (
    <span className={cn("media-title-artwork", className)} data-logo-state={src ? "logo" : "text"}>
      {children}
      {/* The source is already sized and served by our authenticated logo endpoint. */}
      {src && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={src === firstSrc ? "primary" : "fallback"}
          ref={catchEarlyError}
          src={src}
          alt=""
          aria-hidden="true"
          fetchPriority="high"
          decoding={src.startsWith("data:") ? "sync" : "auto"}
          onError={() => handleError(src)}
        />
      )}
    </span>
  );
}
