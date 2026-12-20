import { getChangelogReleases } from "./changelog";
import { GITHUB_RELEASES, isBetaVersion } from "./content";

const LATEST_RELEASE_API = "https://api.github.com/repos/gabenunez/MEDIA/releases?per_page=1";

export interface LatestRelease {
  tag: string;
  version: string;
  name: string;
  publishedAt: string | null;
  url: string;
  highlight: string | null;
  isPrerelease: boolean;
  source: "github" | "changelog";
}

function firstReleaseHighlight(body: string | null | undefined): string | null {
  if (!body) return null;
  const line = body.split(/\r?\n/).find((entry) => entry.trim().startsWith("- "));
  return line ? line.trim().slice(2).replaceAll("**", "").trim() : null;
}

function changelogFallback(): LatestRelease | null {
  const latest = getChangelogReleases()[0];
  if (!latest) return null;
  const firstSection = latest.sections[0];
  const highlight = firstSection?.items[0] ?? firstSection?.title ?? null;
  const tag = `v${latest.version}`;
  return {
    tag,
    version: latest.version,
    name: `MEDIA! ${tag}`,
    publishedAt: latest.date,
    url: `${GITHUB_RELEASES}/tag/${tag}`,
    highlight,
    isPrerelease: latest.isBeta ?? isBetaVersion(latest.version),
    source: "changelog",
  };
}

/**
 * Read the latest public release from GitHub, including pre-releases. If
 * GitHub is unavailable during a build, fall back to the checked-in changelog
 * so the page still ships.
 */
export async function getLatestRelease(): Promise<LatestRelease | null> {
  try {
    const response = await fetch(LATEST_RELEASE_API, {
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "projectmedia.app",
      },
      next: { revalidate: 3600 },
    });
    if (!response.ok) return changelogFallback();
    const releases = (await response.json()) as Array<{
      tag_name?: string;
      name?: string;
      published_at?: string | null;
      html_url?: string;
      body?: string | null;
      prerelease?: boolean;
      draft?: boolean;
    }>;
    const release = releases.find((entry) => !entry.draft && entry.tag_name && entry.html_url);
    if (!release?.tag_name || !release.html_url) return changelogFallback();
    return {
      tag: release.tag_name,
      version: release.tag_name.replace(/^v/, ""),
      name: release.name || `MEDIA! ${release.tag_name}`,
      publishedAt: release.published_at ?? null,
      url: release.html_url,
      highlight: firstReleaseHighlight(release.body),
      isPrerelease: release.prerelease === true,
      source: "github",
    };
  } catch {
    return changelogFallback();
  }
}

export function formatReleaseDate(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value.length === 10 ? `${value}T00:00:00Z` : value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}
