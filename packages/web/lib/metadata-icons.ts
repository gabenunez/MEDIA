import { withBasePath } from "@/lib/base-path";

/** Static Apple touch icon that honors reverse-proxy public prefixes. */
export function appleTouchIconPath(): string {
  return withBasePath("/icons/icon-192.png");
}
