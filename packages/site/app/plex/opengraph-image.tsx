import { createOgImage, OG_IMAGE_SIZE } from "@/lib/og-image";

export const alt = "Switch from Plex to MEDIA! and keep your files and watch progress.";
export const size = OG_IMAGE_SIZE;
export const contentType = "image/png";

export default function PlexOpenGraphImage() {
  return createOgImage({
    eyebrow: "Switch from Plex",
    titleLines: ["Keep your files.", "Keep your place."],
    accentLine: 1,
    description:
      "Point MEDIA! at the folders you already use and bring over watched status and resume points from your Plex library.",
    chips: ["Resume points", "Watched status", "No reorganizing"],
    visual: "plex",
  });
}
