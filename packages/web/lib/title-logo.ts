import { api } from "@/lib/api";

const INLINE_LOGO_PREFIX = "data:image/webp;base64,";
const MAX_WARM_LOGOS = 6;
const warmed = new Map<string, HTMLImageElement>();

export function titleLogoSources(logoPath?: unknown, logoDataUrl?: unknown) {
  const endpoint = typeof logoPath === "string" ? api.imageUrl(logoPath) : null;
  const inline = typeof logoDataUrl === "string" && logoDataUrl.startsWith(INLINE_LOGO_PREFIX)
    ? logoDataUrl : null;
  return { src: inline ?? endpoint, fallback: inline ? endpoint : null };
}

/** Warm exactly the source the heading will use, without an image optimizer round-trip. */
export function preloadTitleLogo(logoPath?: unknown, logoDataUrl?: unknown) {
  if (typeof window === "undefined") return;
  const { src } = titleLogoSources(logoPath, logoDataUrl);
  if (!src || warmed.has(src)) return;
  const image = new Image();
  image.fetchPriority = "high";
  image.decoding = "async";
  image.onerror = () => {
    if (warmed.get(src) === image) warmed.delete(src);
  };
  warmed.set(src, image);
  if (warmed.size > MAX_WARM_LOGOS) {
    const oldest = warmed.keys().next().value;
    if (oldest !== undefined) warmed.delete(oldest);
  }
  image.src = src;
  void image.decode?.().catch(() => {});
}
