import { createOgImage, OG_IMAGE_SIZE } from "@/lib/og-image";

export const alt = "MEDIA! changelog — every release, built in the open.";
export const size = OG_IMAGE_SIZE;
export const contentType = "image/png";

export default function ChangelogOpenGraphImage() {
  return createOgImage({
    eyebrow: "Changelog",
    titleLines: ["Always getting", "better."],
    accentLine: 1,
    description:
      "Every release is built in the open, published to GitHub, and available through in-app updates.",
    chips: ["Open source", "In-app updates", "Release notes"],
    visual: "changelog",
  });
}
