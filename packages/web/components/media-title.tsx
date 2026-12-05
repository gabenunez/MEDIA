"use client";

import { useCallback, useEffect, useState } from "react";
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
  const logoSrc = api.imageUrl(logoPath);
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
  const [state, setState] = useState<"waiting" | "text" | "logo">("waiting");

  useEffect(() => {
    if (state !== "waiting") return;
    // Give fast or cached logos a moment to render without flashing the text.
    const timer = window.setTimeout(() => {
      setState((current) => current === "waiting" ? "text" : current);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [state]);

  const showDecodedLogo = useCallback((image: HTMLImageElement) => {
    if (!image.naturalWidth) {
      setState("text");
      return;
    }
    if (typeof image.decode !== "function") {
      setState("logo");
      return;
    }
    void image.decode().then(
      () => {
        if (image.isConnected && image.naturalWidth) setState("logo");
      },
      () => {
        if (image.isConnected) setState("text");
      },
    );
  }, []);

  const catchEarlyLoad = useCallback((image: HTMLImageElement | null) => {
    if (image?.complete) showDecodedLogo(image);
  }, [showDecodedLogo]);

  return (
    <span className={cn("media-title-artwork", className)} data-logo-state={state}>
      {children}
      {/* The source is already sized and served by our authenticated logo endpoint. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={catchEarlyLoad}
        src={src}
        alt=""
        aria-hidden="true"
        onLoad={(event) => showDecodedLogo(event.currentTarget)}
        onError={() => setState("text")}
      />
    </span>
  );
}
