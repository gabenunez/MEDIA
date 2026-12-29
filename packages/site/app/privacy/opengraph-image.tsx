import { createOgImage, OG_IMAGE_SIZE } from "@/lib/og-image";

export const alt = "MEDIA! privacy — your library stays on your server.";
export const size = OG_IMAGE_SIZE;
export const contentType = "image/png";

export default function PrivacyOpenGraphImage() {
  return createOgImage({
    eyebrow: "Privacy",
    titleLines: ["Your library.", "Your server."],
    accentLine: 1,
    description: "Your media stays in your folders. No cloud account, no central library.",
    visual: "privacy",
  });
}
