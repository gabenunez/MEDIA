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

function readCachedMedia(
  mediaId: number | null,
  currentProfileId?: number | null,
) {
  if (mediaId == null) return null;
  return usableMediaSeed(
    peekApiCache<Record<string, unknown>>(`media:${mediaId}`, { allowStale: true }),
    currentProfileId,
  );
}

function mediaProfileId(media: Record<string, unknown> | null | undefined): number | null {
  return typeof media?.profileId === "number" ? media.profileId : null;
}

export function usableMediaSeed(
  media: Record<string, unknown> | null | undefined,
  currentProfileId?: number | null,
): Record<string, unknown> | null {
  if (!media) return null;
  if (currentProfileId == null) return media;
  return mediaProfileId(media) === currentProfileId ? media : null;
}

function readSeed(
  mediaId: number | null,
  initialMedia: Record<string, unknown> | null | undefined,
  currentProfileId?: number | null,
) {
  return usableMediaSeed(initialMedia, currentProfileId) ??
    readCachedMedia(mediaId, currentProfileId);
}

export function useMediaPageData(
  mediaId: number,
  initialMedia?: Record<string, unknown> | null,
  options?: { slim?: boolean },
) {
  const slim = options?.slim ?? false;
  const validId = Number.isFinite(mediaId) ? mediaId : null;
  const profileContext = useOptionalProfiles();
  const currentProfileId = profileContext?.currentProfile?.id;
  const seed = readSeed(validId, initialMedia, currentProfileId);

  const [snapshot, setSnapshot] = useState(() => ({
    mediaId: validId,
    media: seed,
    related: [] as MediaItem[],
    missing: false,
  }));

  useEffect(() => {
    if (validId == null) return;

    setSnapshot({
      mediaId: validId,
      media: readSeed(validId, initialMedia, currentProfileId),
      related: [],
      missing: false,
    });
  }, [currentProfileId, initialMedia, validId]);

  useEffect(() => {
    if (validId == null) return;

    // Seed the client cache from the SSR payload so the mount getMedia call is
    // a synchronous hit instead of a second /api/media round-trip.
    const seed = readSeed(validId, initialMedia, currentProfileId);
    if (seed) seedApiCache(`media:${validId}`, seed, 60_000);

    let cancelled = false;
    const hadSeed = Boolean(seed);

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
  }, [currentProfileId, initialMedia, slim, validId]);

  const media =
    snapshot.mediaId === validId
      ? snapshot.media ?? readCachedMedia(validId, currentProfileId)
      : readSeed(validId, initialMedia, currentProfileId);

  const related = snapshot.mediaId === validId ? snapshot.related : [];

  return {
    media,
    related,
    loading: validId != null && snapshot.mediaId === validId && snapshot.media == null && !snapshot.missing,
    missing: snapshot.mediaId === validId && snapshot.missing,
  };
}
