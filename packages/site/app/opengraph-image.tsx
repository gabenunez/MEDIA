import { createOgImage, OG_IMAGE_SIZE } from "@/lib/og-image";

export const alt = "MEDIA! — Your movies and TV. Your server. Your rules.";
export const size = OG_IMAGE_SIZE;
export const contentType = "image/png";

export default function OpenGraphImage() {
  return createOgImage({
    eyebrow: "Self-hosted movies & TV",
    titleLines: ["Your movies", "and TV."],
    accentLine: 1,
    description:
      "Stream from your own folders on Android TV, the web, or your phone — with your server, your rules.",
    chips: ["Android TV", "Web app", "Offline", "Private"],
    visual: "home",
  });
}
