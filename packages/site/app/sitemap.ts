import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/content";

export const dynamic = "force-static";

const routes: Array<{
  path: string;
  changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"];
  priority: number;
}> = [
  { path: "/", changeFrequency: "weekly", priority: 1 },
  { path: "/install/", changeFrequency: "monthly", priority: 0.9 },
  { path: "/why/", changeFrequency: "monthly", priority: 0.8 },
  { path: "/plex/", changeFrequency: "monthly", priority: 0.8 },
  { path: "/docs/", changeFrequency: "weekly", priority: 0.8 },
  { path: "/changelog/", changeFrequency: "weekly", priority: 0.7 },
  { path: "/privacy/", changeFrequency: "yearly", priority: 0.4 },
];

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date();
  return routes.map((route) => ({
    url: `${SITE_URL}${route.path}`,
    lastModified,
    changeFrequency: route.changeFrequency,
    priority: route.priority,
  }));
}
