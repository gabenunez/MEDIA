import { createOgImage, OG_IMAGE_SIZE } from "@/lib/og-image";

export const alt = "Why MEDIA! — completely free, open source movies and TV with a good UI.";
export const size = OG_IMAGE_SIZE;
export const contentType = "image/png";

export default function WhyOpenGraphImage() {
  return createOgImage({
    eyebrow: "Why MEDIA!",
    titleLines: ["Free to watch.", "Great to use."],
    accentLine: 1,
    description: "A complete, open-source media server built for movie night. No paywall.",
    visual: "why",
  });
}
