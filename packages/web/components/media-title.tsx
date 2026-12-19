"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { titleLogoSources } from "@/lib/title-logo";
import { cn } from "@/lib/utils";

function deviceFittedLogoWidth(source: { width: number; height: number }) {
  if (typeof window === "undefined") return null;
  const scale = window.devicePixelRatio || 1;
  const width = Math.floor(source.width / scale);
  const height = Math.floor(source.height / scale);
  // Tiny logos aren't readable at couch distance. The text stays sharp at any DPI.
  return width >= 144 && height >= 28 ? width : null;
}

export function MediaTitle({
  id,
  title,
  logoPath,
  logoDataUrl,
  logoSize,
  fitLogoToDevicePixels = false,
  className,
  logoSlotClassName,
  textClassName,
}: {
  id?: string;
  title: string;
  logoPath?: string | null;
  logoDataUrl?: string | null;
  logoSize?: { width: number; height: number } | null;
  fitLogoToDevicePixels?: boolean;
  className?: string;
  logoSlotClassName?: string;
  textClassName?: string;
}) {
  const artwork = titleLogoSources(logoPath, logoDataUrl);
  const text = <span className={cn("media-title-text", textClassName)}>{title}</span>;

  return (
    <h1 id={id} className={className}>
      {artwork.src ? (
        <MediaTitleArtwork
          key={`${artwork.src}|${artwork.fallback ?? ""}`}
          src={artwork.src}
          fallback={artwork.fallback}
          inlineSize={logoSize}
          fitToDevicePixels={fitLogoToDevicePixels}
          className={logoSlotClassName}
        >
          {text}
        </MediaTitleArtwork>
      ) : (
        text
      )}
    </h1>
  );
}

function MediaTitleArtwork({ src: firstSrc, fallback, inlineSize, fitToDevicePixels, className, children }: {
  src: string;
  fallback: string | null;
  inlineSize?: { width: number; height: number } | null;
  fitToDevicePixels: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const [src, setSrc] = useState<string | null>(firstSrc);
  const [maxLogoWidth, setMaxLogoWidth] = useState<number | null | undefined>(() => {
    if (!fitToDevicePixels || !inlineSize || !firstSrc.startsWith("data:")) return undefined;
    return deviceFittedLogoWidth(inlineSize);
  });
  const imageRef = useRef<HTMLImageElement | null>(null);
  const handleError = useCallback((failedSrc: string) => {
    setMaxLogoWidth(undefined);
    setSrc((current) => current !== failedSrc ? current : failedSrc === firstSrc ? fallback : null);
  }, [firstSrc, fallback]);
  const measureLogo = useCallback((image: HTMLImageElement) => {
    if (!fitToDevicePixels || !image.naturalWidth) return;
    setMaxLogoWidth(deviceFittedLogoWidth({ width: image.naturalWidth, height: image.naturalHeight }));
  }, [fitToDevicePixels]);

  const attachImage = useCallback((image: HTMLImageElement | null) => {
    imageRef.current = image;
    if (!image?.complete || !src) return;
    if (image.naturalWidth) measureLogo(image);
    else if (image.currentSrc) handleError(src);
  }, [handleError, measureLogo, src]);

  useEffect(() => {
    if (!fitToDevicePixels) return;
    const onResize = () => {
      if (imageRef.current) measureLogo(imageRef.current);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [fitToDevicePixels, measureLogo]);

  const logoState: "logo" | "loading" | "text" = !src
    ? "text"
    : !fitToDevicePixels
      ? "logo"
      : maxLogoWidth === undefined
        ? "loading"
        : maxLogoWidth === null
          ? "text"
          : "logo";

  return (
    <span className={cn("media-title-artwork", className)} data-logo-state={logoState}>
      {children}
      {/* The source is already sized and served by our authenticated logo endpoint. */}
      {src && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={src === firstSrc ? "primary" : "fallback"}
          ref={attachImage}
          src={src}
          style={maxLogoWidth === null ? undefined : { maxWidth: maxLogoWidth }}
          alt=""
          aria-hidden="true"
          fetchPriority="high"
          decoding={src.startsWith("data:") ? "sync" : "auto"}
          onLoad={fitToDevicePixels ? (event) => measureLogo(event.currentTarget) : undefined}
          onError={() => handleError(src)}
        />
      )}
    </span>
  );
}
