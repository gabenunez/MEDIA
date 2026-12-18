export const dynamic = "force-static";

import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "MEDIA!",
    short_name: "MEDIA!",
    description: "Self-hosted movies and TV, front and center.",
    start_url: "/",
    display: "standalone",
    background_color: "#071011",
    theme_color: "#071011",
    icons: [
      { src: "/app-icon.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}
