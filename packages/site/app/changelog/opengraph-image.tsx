import { IS_BETA } from "@/lib/content";
import { createOgImage, OG_IMAGE_SIZE } from "@/lib/og-image";

export const alt = `MEDIA!${IS_BETA ? " beta" : ""} changelog — every release, built in the open.`;
export const size = OG_IMAGE_SIZE;
export const contentType = "image/png";

export default function ChangelogOpenGraphImage() {
  return createOgImage({
    eyebrow: IS_BETA ? "Beta changelog" : "Changelog",
    titleLines: ["Always getting", "better."],
    accentLine: 1,
    description:
      IS_BETA
        ? "Beta builds are built in the open, published to GitHub, and available through in-app updates."
        : "Every release is built in the open, published to GitHub, and available through in-app updates.",
    chips: [...(IS_BETA ? ["Open beta"] : []), "Open source", "Release notes"],
    visual: "changelog",
  });
}
