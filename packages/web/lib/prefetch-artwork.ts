import { api, type MediaItem } from "@/lib/api";
import {
  browserImageUrl,
  PLAYBACK_IMAGE_QUALITY,
  PLAYBACK_IMAGE_WIDTH,
} from "@/lib/next-image-url";
import { routes } from "@/lib/routes";
import {
  findNextEpisode,
  nextEpisodeArtworkPaths,
  type NextEpisodeInfo,
  type PlaybackMediaDetail,
} from "@/lib/playback-utils";
import { peekApiCache } from "@/lib/api-cache";
import { prefetchMediaPage } from "@/lib/use-media-page-data";
import { prefetchThemeMusic } from "@/components/theme-music-player";
import {
  shouldUseHighResolutionArtwork,
  shouldUseWebHdArtwork,
  TV_HERO_IMAGE_QUALITY,
  TV_LIST_IMAGE_QUALITY,
  tvImageUrl,
} from "@/lib/tv-image";
import { isTvClient } from "@/lib/tv-mode-detect";
import { preloadTitleLogo } from "@/lib/title-logo";
import { rememberMediaType } from "@/lib/media-type-hints";

const inflight = new Set<string>();
const warmed = new Set<string>();
/** Match TV poster CSS width (~7–10rem) to Next imageSizes. */
const TV_LIST_POSTER_WIDTH = 256;
const DESKTOP_LIST_POSTER_WIDTH = 384;
const FOCUS_NAV_DWELL_MS = 160;

let pendingHeavyPrefetchTimer: number | null = null;
const prefetchedRoutes = new Set<string>();

function hintDocumentImagePreload(href: string): void {
  if (typeof document === "undefined") return;
  const link = document.createElement("link");
  link.rel = "preload";
  link.as = "image";
  link.href = href;
  document.head.appendChild(link);
}

/** Warm the browser image cache for a poster/backdrop URL (deduped). */
export function preloadImageUrl(
  url: string | null | undefined,
  width = 384,
  quality = 75,
  options?: { documentHint?: boolean },
): void {
  if (!url) return;
  const warmedUrl = browserImageUrl(url, width, quality);
  if (warmed.has(warmedUrl) || inflight.has(warmedUrl)) return;
  inflight.add(warmedUrl);
  if (options?.documentHint) {
    hintDocumentImagePreload(warmedUrl);
  }
  const img = new Image();
  img.decoding = "async";
  img.onload = () => {
    inflight.delete(warmedUrl);
    warmed.add(warmedUrl);
  };
  img.onerror = () => inflight.delete(warmedUrl);
  img.src = warmedUrl;
}

type PosterLike = Pick<MediaItem, "id" | "posterPath" | "backdropPath"> & {
  type?: MediaItem["type"];
};

function listPosterWidth() {
  return isTvClient() ? TV_LIST_POSTER_WIDTH : DESKTOP_LIST_POSTER_WIDTH;
}

function warmListPoster(item: PosterLike) {
  const hd = shouldUseHighResolutionArtwork();
  preloadImageUrl(
    tvImageUrl(item.posterPath, { hd }) ?? api.imageUrl(item.posterPath),
    listPosterWidth(),
    TV_LIST_IMAGE_QUALITY,
  );
}

/** Heavy detail warm-up — media JSON, theme, hero backdrop. */
export function prefetchPosterNavigation(item: PosterLike): void {
  if (!Number.isFinite(item.id)) return;
  rememberMediaType(item.id, item.type);
  // List tiles don't carry theme availability. Wait for the detail response
  // we're already warming before requesting its optional audio.
  void prefetchMediaPage(item.id).then((media) => {
    if (media?.hasThemeMusic === true) prefetchThemeMusic(item.id);
  });
  warmListPoster(item);
  // Media heroes use `sizes="100vw"`, so a 384px warm-up does not match the
  // eventual image request. Warm the desktop/TV hero-sized variant instead.
  preloadImageUrl(
    tvImageUrl(item.backdropPath ?? item.posterPath, {
      hd: shouldUseWebHdArtwork() ? "original" : true,
    }),
    1920,
    TV_HERO_IMAGE_QUALITY,
  );
}

function warmHomeArtwork(data: {
  spotlightLogoPath?: string | null;
  spotlightLogoDataUrl?: string | null;
  nextEpisodeLogoPath?: string | null;
  nextEpisodeLogoDataUrl?: string | null;
  recentlyAdded: PosterLike[];
  favorites: PosterLike[];
  continueWatching: Array<{ mediaId: number; posterPath?: string | null }>;
}): void {
  const tv = isTvClient();
  const logoPath = data.spotlightLogoPath ?? data.nextEpisodeLogoPath;
  const logoDataUrl = data.spotlightLogoDataUrl ?? data.nextEpisodeLogoDataUrl;
  preloadTitleLogo(tv ? undefined : logoPath, logoDataUrl);
  if (!tv) {
    const featured = data.recentlyAdded[0];
    preloadImageUrl(
      api.imageUrl(featured?.backdropPath ?? featured?.posterPath, {
        hd: shouldUseWebHdArtwork() ? "original" : true,
      }),
      1920,
      80,
    );
  }
  preloadPosterList(data.recentlyAdded, 8);
  preloadPosterList(data.favorites, 6);
  preloadPosterList(
    data.continueWatching.map((item) => ({
      id: item.mediaId,
      posterPath: item.posterPath,
      backdropPath: item.posterPath,
    })),
    6,
  );
}

/** Warm the JSON a catalog route paints, so the click is not the first fetch. */
export function prefetchCatalogHref(href: string | undefined): void {
  if (!href) return;
  const path = href.split("?")[0] ?? href;
  try {
    let pending: Promise<unknown> | undefined;
    if (path === "/" || path === "") {
      pending = api.getHome().then((data) => {
        warmHomeArtwork(data);
        return data;
      });
    } else if (path.startsWith("/media/")) {
      const id = Number(path.split("/")[2]);
      if (Number.isFinite(id) && id > 0) pending = prefetchMediaPage(id);
    } else if (path.startsWith("/recent")) pending = api.getRecentlyAdded(1);
    else if (path.startsWith("/continue")) pending = api.getContinueWatching(1);
    else if (path.startsWith("/favorites")) {
      const type = path.includes("/movie/")
        ? "movie"
        : path.includes("/tv/")
          ? "tv"
          : undefined;
      pending = api.getFavorites(1, type);
    } else if (path.startsWith("/library/")) {
      const id = Number(path.split("/")[2]);
      if (Number.isFinite(id) && id > 0) pending = api.getLibraryItems(id, 1);
    } else if (path.startsWith("/deck/")) {
      const id = Number(path.split("/")[2]);
      if (Number.isFinite(id) && id > 0) {
        pending = Promise.all([api.getDeck(id), api.getDeckItems(id, 1)]);
      }
    }
    void pending?.catch(() => {});
  } catch {
    // Prefetch is best-effort.
  }
}

export function prefetchTvRoute(
  router: { prefetch: (href: string) => void } | undefined,
  href: string | undefined,
): void {
  if (!href) return;
  prefetchCatalogHref(href);
  if (!router || prefetchedRoutes.has(href)) return;
  prefetchedRoutes.add(href);
  router.prefetch(href);
}

/**
 * Focus/hover warm-up for TV: list poster + destination route immediately.
 * Defer media JSON / theme / hero until the focus dwells — and only for the
 * last focused tile so D-pad scrolling does not storm the network.
 */
export function prefetchPosterFocus(
  item: PosterLike,
  router?: { prefetch: (href: string) => void },
  href?: string,
): void {
  if (!Number.isFinite(item.id)) return;
  rememberMediaType(item.id, item.type);
  warmListPoster(item);
  prefetchTvRoute(router, href ?? routes.media(item.id));

  if (!isTvClient()) {
    prefetchPosterNavigation(item);
    return;
  }

  if (pendingHeavyPrefetchTimer != null) {
    window.clearTimeout(pendingHeavyPrefetchTimer);
  }

  pendingHeavyPrefetchTimer = window.setTimeout(() => {
    pendingHeavyPrefetchTimer = null;
    const idle =
      typeof window.requestIdleCallback === "function"
        ? window.requestIdleCallback
        : (cb: IdleRequestCallback) => window.setTimeout(() => cb({} as IdleDeadline), 1);
    idle(() => prefetchPosterNavigation(item));
  }, FOCUS_NAV_DWELL_MS);
}

/** Warm a 16:9 still / hero so the up-next overlay can paint immediately. */
export function preloadPlaybackStill(path?: string | null): void {
  preloadImageUrl(
    tvImageUrl(path, { hd: true }) ?? api.imageUrl(path),
    PLAYBACK_IMAGE_WIDTH,
    PLAYBACK_IMAGE_QUALITY,
    { documentHint: true },
  );
}

/** Warm every still/backdrop/poster the up-next overlay and next watch page use. */
export function preloadNextEpisodeArtwork(
  next: NextEpisodeInfo,
  media?: PlaybackMediaDetail | null,
): void {
  for (const path of nextEpisodeArtworkPaths(next, media)) {
    preloadPlaybackStill(path);
  }
}

/**
 * Start next-episode artwork as soon as media JSON arrives — before countdown
 * or the next watch page begins loading.
 */
export function warmNextEpisodeArtwork(
  type: "movie" | "episode",
  media: PlaybackMediaDetail | null | undefined,
  currentEpisodeId: number,
): void {
  if (type !== "episode" || !media) return;
  const next = findNextEpisode(media, currentEpisodeId);
  if (!next) return;
  preloadNextEpisodeArtwork(next, media);
}

export function preloadPosterList(
  items: ReadonlyArray<PosterLike>,
  limit = 8,
): void {
  for (const item of items.slice(0, limit)) {
    warmListPoster(item);
  }
}

/** Preload poster images for items visible in a horizontal carousel (+ nearby tiles). */
export function prefetchCarouselPosters(
  scroller: HTMLElement,
  items: ReadonlyArray<PosterLike>,
): void {
  const containerRect = scroller.getBoundingClientRect();
  const margin = 280;

  const tiles = Array.from(scroller.children).filter(
    (node): node is HTMLElement => node instanceof HTMLElement,
  );

  tiles.forEach((node, index) => {
    const item = items[index];
    if (!item) return;

    const rect = node.getBoundingClientRect();
    const inRange =
      rect.right >= containerRect.left - margin &&
      rect.left <= containerRect.right + margin;

    if (inRange) {
      warmListPoster(item);
    }
  });
}

/** Warm the post-watch route so Back is not a blank layout while RSC loads. */
export function prefetchWatchExitTarget(
  router: { prefetch: (href: string) => void },
  href: string,
  mediaId?: string | number | null,
): void {
  prefetchTvRoute(router, href);
  const id =
    typeof mediaId === "number"
      ? mediaId
      : mediaId
        ? parseInt(String(mediaId), 10)
        : NaN;
  if (Number.isNaN(id)) return;
  void prefetchMediaPage(id);
  const cached = peekCachedMediaArtwork(id);
  if (cached) {
    warmListPoster(cached);
    preloadImageUrl(
      tvImageUrl(cached.backdropPath ?? cached.posterPath, { hd: true }),
      1920,
      TV_HERO_IMAGE_QUALITY,
    );
  }
}

function peekCachedMediaArtwork(mediaId: number): PosterLike | null {
  const cached = peekApiCache<Record<string, unknown>>(`media:${mediaId}`, {
    allowStale: true,
  });
  if (!cached) return null;
  return {
    id: mediaId,
    posterPath: typeof cached.posterPath === "string" ? cached.posterPath : null,
    backdropPath: typeof cached.backdropPath === "string" ? cached.backdropPath : null,
  };
}
