import { withBasePath } from "@/lib/base-path";

/** Static Apple touch icon that honors reverse-proxy public prefixes. */
export function appleTouchIconPath(): string {
  return withBasePath("/icons/icon-192.png");
}

/** Browser icons, including an explicit prefixed favicon instead of a root-only default. */
export function appIconPaths() {
  return [
    { url: withBasePath("/favicon.ico"), type: "image/x-icon" },
    { url: withBasePath("/icon.svg"), type: "image/svg+xml" },
    { url: withBasePath("/icons/icon-192.png"), type: "image/png", sizes: "192x192" },
  ];
}
