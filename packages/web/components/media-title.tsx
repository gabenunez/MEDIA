"use client";

import { useState } from "react";
import { MediaImage } from "@/components/media-image";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

export function MediaTitle({
  id,
  title,
  logoPath,
  className,
  logoClassName,
}: {
  id?: string;
  title: string;
  logoPath?: string | null;
  className?: string;
  logoClassName?: string;
}) {
  const logoSrc = api.imageUrl(logoPath);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const showLogo = logoSrc != null && logoSrc === loadedSrc;

  return (
    <h1 id={id} className={className}>
      <span className={showLogo ? "sr-only" : undefined}>{title}</span>
      {logoSrc && (
        <MediaImage
          key={logoSrc}
          src={logoSrc}
          aria-hidden="true"
          width={800}
          height={310}
          loading="eager"
          quality={75}
          unoptimized
          className={cn(
            "block h-auto max-h-28 w-auto max-w-full object-contain object-left",
            logoClassName,
            !showLogo && "pointer-events-none invisible absolute",
          )}
          onLoad={(event) => {
            if (event.currentTarget.naturalWidth > 0) setLoadedSrc(logoSrc);
          }}
          onError={() => setLoadedSrc(null)}
        />
      )}
    </h1>
  );
}
