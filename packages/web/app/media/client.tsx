"use client";

import { Suspense } from "react";
import { useMediaRouteId } from "@/lib/use-route-params";
import { useIsClient } from "@/lib/use-browser-pathname";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useTvMode } from "@/lib/tv-mode";
import { MediaDetailView, TvMediaView } from "@/components/tv/views/media-view";
import { MediaLoadingSkeleton } from "@/lib/route-loading";
import { asMediaDetail } from "./types";
import { useMediaPageData } from "@/lib/use-media-page-data";
import { routes } from "@/lib/routes";

export function MediaPageSkeleton() {
  return <MediaLoadingSkeleton />;
}

/** Legacy `/media?id=` route — dynamic client fetch with Suspense. */
export function MediaClient() {
  const isTvMode = useTvMode();
  return (
    <Suspense fallback={<MediaPageSkeleton />}>
      {isTvMode ? <LegacyTvMedia /> : <LegacyDesktopMedia />}
    </Suspense>
  );
}

function LegacyDesktopMedia() {
  const isClient = useIsClient();
  const mediaId = useMediaRouteId();

  if (!mediaId || Number.isNaN(mediaId)) {
    if (!isClient) return <MediaPageSkeleton />;
    return (
      <div className="py-20 text-center">
        <p>Invalid media</p>
        <Button asChild className="mt-4">
          <Link href={routes.home()}>Go Home</Link>
        </Button>
      </div>
    );
  }

  return <LegacyDesktopMediaResolved mediaId={mediaId} />;
}

function LegacyDesktopMediaResolved({ mediaId }: { mediaId: number }) {
  return <DesktopMediaDetail mediaId={mediaId} />;
}

export function MediaDetailClient({
  mediaId,
  initialMedia,
}: {
  mediaId: number;
  initialMedia?: Record<string, unknown> | null;
}) {
  const isTvMode = useTvMode();
  if (isTvMode) {
    return <TvMediaView mediaId={mediaId} initialMedia={initialMedia ?? undefined} />;
  }
  return <DesktopMediaDetail mediaId={mediaId} initialMedia={initialMedia} />;
}

function DesktopMediaDetail({
  mediaId,
  initialMedia,
}: {
  mediaId: number;
  initialMedia?: Record<string, unknown> | null;
}) {
  const { media: mediaRecord, related, missing } = useMediaPageData(
    mediaId,
    initialMedia,
  );
  if (missing) {
    return (
      <div className="py-20 text-center">
        <p>Title not found</p>
        <Button asChild className="mt-4">
          <Link href={routes.home()}>Go Home</Link>
        </Button>
      </div>
    );
  }
  if (!mediaRecord) return <MediaPageSkeleton />;

  const media = asMediaDetail(mediaRecord);
  return <MediaDetailView media={media} related={related} includeDocumentTitle includeTheme />;
}

function LegacyTvMedia() {
  return <TvMediaView />;
}
