import { createOgImage, OG_IMAGE_SIZE } from "@/lib/og-image";

export const alt = "Why MEDIA! — completely free, open source movies and TV with a good UI.";
export const size = OG_IMAGE_SIZE;
export const contentType = "image/png";

export default function WhyOpenGraphImage() {
  return createOgImage({
    eyebrow: "Why MEDIA!",
    titleLines: ["Free to watch.", "Great to use."],
    accentLine: 1,
    description:
      "MEDIA! was created because Plex was becoming out of reach. It is a solid, completely free alternative with a UI built for movie night.",
    chips: ["No subscription", "No paywall", "MIT licensed", "Your files"],
    visual: "why",
  });
}
