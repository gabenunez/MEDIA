import { withBasePath } from "./base-path";

const prepared = new Set<string>();
const preparing = new Map<string, Promise<void>>();

/** Resolve a stored profile picture URL to the address the browser will request. */
export function resolveProfileAvatarUrl(src?: string | null): string | null {
  if (!src) return null;
  return /^(?:blob:|data:|https?:)/.test(src) ? src : withBasePath(src);
}

/**
 * Decode a profile picture before it replaces the current avatar in the UI.
 * The timeout keeps a slow or failed image from blocking profile switching.
 */
export function preloadProfileAvatar(
  src?: string | null,
  timeoutMs = 1_500,
): Promise<void> {
  if (typeof window === "undefined" || typeof Image === "undefined") {
    return Promise.resolve();
  }
  const url = resolveProfileAvatarUrl(src);
  if (!url || prepared.has(url)) return Promise.resolve();

  const existing = preparing.get(url);
  if (existing) return existing;

  const pending = new Promise<void>((resolve) => {
    const image = new Image();
    let settled = false;
    const finish = (loaded: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      image.onload = null;
      image.onerror = null;
      if (loaded) prepared.add(url);
      resolve();
    };
    const timer = window.setTimeout(() => finish(false), timeoutMs);
    image.decoding = "sync";
    image.fetchPriority = "high";
    image.onload = () => finish(true);
    image.onerror = () => finish(false);
    image.src = url;
    if (image.complete) finish(image.naturalWidth > 0);
  }).finally(() => {
    preparing.delete(url);
  });

  preparing.set(url, pending);
  return pending;
}
