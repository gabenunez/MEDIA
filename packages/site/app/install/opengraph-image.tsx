import { createOgImage, OG_IMAGE_SIZE } from "@/lib/og-image";

export const alt = "Install MEDIA! with Docker Compose, Linux, or from source.";
export const size = OG_IMAGE_SIZE;
export const contentType = "image/png";

export default function InstallOpenGraphImage() {
  return createOgImage({
    eyebrow: "Install MEDIA!",
    titleLines: ["Up and running", "in minutes."],
    accentLine: 1,
    description:
      "Start with Docker Compose on any home server. Or install on Linux, build from source, and pair your Android TV with a QR code.",
    chips: ["Docker Compose", "Linux", "From source", "QR pairing"],
    visual: "install",
  });
}
