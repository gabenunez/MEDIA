export const dynamic = "force-static";

import type { MetadataRoute } from "next";
import { IS_BETA } from "@/lib/content";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: IS_BETA ? "MEDIA! Beta" : "MEDIA!",
    short_name: IS_BETA ? "MEDIA! Beta" : "MEDIA!",
    description: IS_BETA
      ? "Self-hosted movies and TV, currently in open beta."
      : "Self-hosted movies and TV.",
    start_url: "/",
    display: "standalone",
    background_color: "#071011",
    theme_color: "#071011",
    icons: [
      { src: "/app-icon.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}
