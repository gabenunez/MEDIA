import { createOgImage, OG_IMAGE_SIZE } from "@/lib/og-image";

export const alt = "MEDIA! documentation and FAQ — setup answers for your self-hosted server.";
export const size = OG_IMAGE_SIZE;
export const contentType = "image/png";

export default function DocsOpenGraphImage() {
  return createOgImage({
    eyebrow: "Docs & FAQ",
    titleLines: ["Setup without", "the guesswork."],
    accentLine: 1,
    description: "Straight answers for remote access, playback, backups, updates, and migration.",
    visual: "docs",
  });
}
