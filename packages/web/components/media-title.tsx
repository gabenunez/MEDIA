"use client";

import { useCallback, useState } from "react";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

export function MediaTitle({
  id,
  title,
  logoPath,
  className,
  logoSlotClassName,
  textClassName,
}: {
  id?: string;
  title: string;
  logoPath?: string | null;
  className?: string;
  logoSlotClassName?: string;
  textClassName?: string;
}) {
  // A live catalog refresh can finish a scan while this page is open. Keep the
  // heading chosen for this visit; the next visit uses the updated artwork.
  const [logoSrc] = useState(() => api.imageUrl(logoPath));
  const text = <span className={cn("media-title-text", textClassName)}>{title}</span>;

  return (
    <h1 id={id} className={className}>
      {logoSrc ? (
        <MediaTitleArtwork key={logoSrc} src={logoSrc} className={logoSlotClassName}>
          {text}
        </MediaTitleArtwork>
      ) : (
        text
      )}
    </h1>
  );
}

function MediaTitleArtwork({ src, className, children }: {
  src: string;
  className?: string;
  children: React.ReactNode;
}) {
  const [failed, setFailed] = useState(false);
  const catchEarlyError = useCallback((image: HTMLImageElement | null) => {
    if (image?.complete && image.currentSrc && !image.naturalWidth) setFailed(true);
  }, []);

  return (
    <span className={cn("media-title-artwork", className)} data-logo-state={failed ? "text" : "logo"}>
      {children}
      {/* The source is already sized and served by our authenticated logo endpoint. */}
      {!failed && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          ref={catchEarlyError}
          src={src}
          alt=""
          aria-hidden="true"
          fetchPriority="high"
          onError={() => setFailed(true)}
        />
      )}
    </span>
  );
}
