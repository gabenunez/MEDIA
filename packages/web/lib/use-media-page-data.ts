"use client";

import { useEffect, useState } from "react";
import { api, type MediaItem } from "@/lib/api";
import { peekApiCache, seedApiCache } from "@/lib/api-cache";
import { preloadTitleLogo } from "@/lib/title-logo";
import { rememberMediaType } from "@/lib/media-type-hints";
import { useOptionalProfiles } from "@/components/profile-provider";

export async function prefetchMediaPage(mediaId: number): Promise<Record<string, unknown> | undefined> {
  if (!Number.isFinite(mediaId)) return undefined;
  const media = await api.getMedia(mediaId).catch(() => undefined);
  if (media) {
    rememberMediaType(mediaId, media.type);
    preloadTitleLogo(media.logoPath, media.logoDataUrl);
  }
  return media;
}

function readCachedMedia(mediaId: number | null) {
  if (mediaId == null) return null;
  return (
    peekApiCache<Record<string, unknown>>(`media:${mediaId}`, { allowStale: true }) ??
    null
  );
}

function readSeed(
  mediaId: number | null,
  initialMedia?: Record<string, unknown> | null,
) {
  return initialMedia ?? readCachedMedia(mediaId);
}

export function useMediaPageData(
  mediaId: number,
  initialMedia?: Record<string, unknown> | null,
  options?: { slim?: boolean },
) {
  const slim = options?.slim ?? false;
  const validId = Number.isFinite(mediaId) ? mediaId : null;
  const profileContext = useOptionalProfiles();
  const usableInitialMedia =
    !profileContext || !profileContext.currentProfile || profileContext.currentProfile.id === 1
      ? initialMedia
      : null;
  const seed = readSeed(validId, usableInitialMedia);

  const [snapshot, setSnapshot] = useState(() => ({
    mediaId: validId,
    media: seed,
    related: [] as MediaItem[],
    missing: false,
  }));

  useEffect(() => {
    if (validId == null) return;

    setSnapshot((prev) => {
      if (prev.mediaId === validId) return prev;
      const nextSeed = readSeed(validId, usableInitialMedia);
      return {
        mediaId: validId,
        media: nextSeed,
        related: [],
        missing: false,
      };
    });
  }, [validId, usableInitialMedia]);

  useEffect(() => {
    if (validId == null) return;

    // Seed the client cache from the SSR payload so the mount getMedia call is
    // a synchronous hit instead of a second /api/media round-trip.
    const seed = readSeed(validId, usableInitialMedia);
    if (seed) seedApiCache(`media:${validId}`, seed, 60_000);

    let cancelled = false;
    const hadSeed = Boolean(readSeed(validId, usableInitialMedia));

    void api
      .getMedia(validId, { slim })
      .then((data) => {
        if (cancelled) return;
        rememberMediaType(validId, data.type);
        setSnapshot((prev) =>
          prev.mediaId === validId ? { ...prev, media: data, missing: false } : prev,
        );
      })
      .catch((err) => {
        console.error(err);
        if (!cancelled && !hadSeed) {
          const missing = err instanceof Error && (err.message === "Not found" || /\b404\b/.test(err.message));
          setSnapshot((prev) =>
            prev.mediaId === validId ? { ...prev, media: null, missing } : prev,
          );
        }
      });

    void api
      .getRelatedMedia(validId)
      .then((data) => {
        if (!cancelled) {
          setSnapshot((prev) =>
            prev.mediaId === validId
              ? { ...prev, related: data.items }
              : prev,
          );
        }
      })
      .catch(console.error);

    return () => {
      cancelled = true;
    };
  }, [validId, usableInitialMedia, slim]);

  const media =
    snapshot.mediaId === validId
      ? snapshot.media ?? usableInitialMedia ?? readCachedMedia(validId)
      : readSeed(validId, usableInitialMedia);

  const related = snapshot.mediaId === validId ? snapshot.related : [];

  return {
    media,
    related,
    loading: validId != null && snapshot.mediaId === validId && snapshot.media == null && !snapshot.missing,
    missing: snapshot.mediaId === validId && snapshot.missing,
  };
}
