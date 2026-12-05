import {
  CATALOG_REVALIDATE_PATHS,
  DEFAULT_PORT,
  HOME_CATALOG_CACHE_TAG,
  MEDIA_ARTWORK_CACHE_TAG,
  MEDIA_INTERNAL_HEADER,
  WATCH_PROGRESS_CACHE_TAG,
  mediaInternalRevalidateUrl,
  mediaInternalToken,
  mediaPageCacheTag,
} from "@media-app/shared";

function webInternalBase(): string {
  if (process.env.MEDIA_WEB_INTERNAL_URL) {
    return process.env.MEDIA_WEB_INTERNAL_URL.replace(/\/$/, "");
  }
  const port = process.env.MEDIA_PORT ?? String(DEFAULT_PORT);
  return `http://127.0.0.1:${port}`;
}

export function resolveMediaRevalidateUrl(): string {
  return mediaInternalRevalidateUrl(
    webInternalBase(),
    process.env.MEDIA_PUBLIC_PREFIX ?? "",
  );
}

async function postRevalidate(
  body: Record<string, unknown>,
  label: string,
): Promise<void> {
  const token = mediaInternalToken();
  if (!token) {
    console.warn(`Failed to revalidate ${label}: internal token is not configured`);
    return;
  }

  try {
    const res = await fetch(resolveMediaRevalidateUrl(), {
      method: "POST",
      signal: AbortSignal.timeout(5000),
      headers: {
        "Content-Type": "application/json",
        [MEDIA_INTERNAL_HEADER]: token,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      console.warn(`Failed to revalidate ${label}: HTTP ${res.status}`);
    }
  } catch (err) {
    console.warn(`Failed to revalidate ${label}:`, err);
  }
}

export async function revalidateCatalog(options?: { refreshArtworkPages?: boolean }): Promise<void> {
  await postRevalidate(
    {
      tag: HOME_CATALOG_CACHE_TAG,
      paths: [...CATALOG_REVALIDATE_PATHS],
      ...(options?.refreshArtworkPages && { tags: [MEDIA_ARTWORK_CACHE_TAG] }),
    },
    HOME_CATALOG_CACHE_TAG,
  );
}

export async function revalidateWatchProgress(): Promise<void> {
  await postRevalidate({ tag: WATCH_PROGRESS_CACHE_TAG }, WATCH_PROGRESS_CACHE_TAG);
}

export async function revalidateMediaPage(
  mediaId: number,
  options?: { alsoHome?: boolean },
): Promise<void> {
  if (!Number.isFinite(mediaId) || mediaId <= 0) return;

  const tag = mediaPageCacheTag(mediaId);

  await postRevalidate(
    {
      tag,
      mediaId,
      ...(options?.alsoHome !== false && {
        tags: [HOME_CATALOG_CACHE_TAG],
        paths: [...CATALOG_REVALIDATE_PATHS],
      }),
    },
    tag,
  );
}
