import { IS_BETA } from "@/lib/content";
import { createOgImage, OG_IMAGE_SIZE } from "@/lib/og-image";

export const alt = `MEDIA!${IS_BETA ? " Beta" : ""}: From folders to movie night.`;
export const size = OG_IMAGE_SIZE;
export const contentType = "image/png";

export default function OpenGraphImage() {
  return createOgImage({
    eyebrow: "Self-hosted movies & TV",
    titleLines: ["From folders", "to movie night."],
    accentLine: 1,
    description: "Stream your own library on Android TV, the web, and your phone.",
    visual: "home",
  });
}
