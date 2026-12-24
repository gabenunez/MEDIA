import { getChangelogReleases, type ChangelogRelease } from "./changelog";
import { GITHUB_RELEASES, isBetaVersion } from "./content";

const RELEASES_API = "https://api.github.com/repos/gabenunez/MEDIA/releases?per_page=100";
export const RELEASES_REVALIDATE_SECONDS = 5 * 60;

export interface LatestRelease {
  tag: string;
  version: string;
  name: string;
  publishedAt: string | null;
  url: string;
  highlight: string | null;
  notes: string | null;
  isPrerelease: boolean;
  source: "github" | "changelog";
}

export interface LatestReleases {
  stable: LatestRelease | null;
  beta: LatestRelease | null;
}

interface GitHubRelease {
  tag_name?: string;
  name?: string;
  published_at?: string | null;
  html_url?: string;
  body?: string | null;
  prerelease?: boolean;
  draft?: boolean;
}

function firstReleaseHighlight(body: string | null | undefined): string | null {
  if (!body) return null;
  const line = body.split(/\r?\n/).find((entry) => entry.trim().startsWith("- "));
  return line ? line.trim().slice(2).replaceAll("**", "").trim() : null;
}

function fromGitHubRelease(release: GitHubRelease): LatestRelease | null {
  if (release.draft || !release.tag_name || !release.html_url) return null;
  return {
    tag: release.tag_name,
    version: release.tag_name.replace(/^v/, ""),
    name: release.name || `MEDIA! ${release.tag_name}`,
    publishedAt: release.published_at ?? null,
    url: release.html_url,
    highlight: firstReleaseHighlight(release.body),
    notes: release.body?.trim() || null,
    isPrerelease: release.prerelease === true,
    source: "github",
  };
}

function releaseTimestamp(release: LatestRelease): number {
  const timestamp = Date.parse(release.publishedAt ?? "");
  return Number.isNaN(timestamp) ? 0 : timestamp;
}

function fromChangelogRelease(release: ChangelogRelease, isPrerelease: boolean): LatestRelease {
  const firstSection = release.sections[0];
  const highlight = firstSection?.items[0] ?? firstSection?.title ?? null;
  const notes = release.sections
    .map((section) => [`### ${section.title}`, ...section.items.map((item) => `- ${item}`)].join("\n"))
    .join("\n\n")
    .trim();
  const tag = `v${release.version}`;
  return {
    tag,
    version: release.version,
    name: `MEDIA! ${tag}`,
    publishedAt: release.date,
    url: `${GITHUB_RELEASES}/tag/${tag}`,
    highlight,
    notes: notes || null,
    isPrerelease,
    source: "changelog",
  };
}

function changelogFallback(): LatestReleases {
  try {
    const releases = getChangelogReleases().map((release) => ({
      release,
      isPrerelease: release.isBeta ?? isBetaVersion(release.version),
    }));
    const stable = releases.find((entry) => !entry.isPrerelease);
    const beta = releases.find((entry) => entry.isPrerelease);
    return {
      stable: stable ? fromChangelogRelease(stable.release, false) : null,
      beta: beta ? fromChangelogRelease(beta.release, true) : null,
    };
  } catch {
    return { stable: null, beta: null };
  }
}

/**
 * Read the latest stable and latest beta releases from GitHub. If GitHub is
 * unavailable during a build, use the checked-in changelog for both channels.
 */
export async function getLatestReleases(): Promise<LatestReleases> {
  try {
    const token = process.env.GITHUB_TOKEN?.trim();
    const response = await fetch(RELEASES_API, {
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "projectmedia.app",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      next: { revalidate: RELEASES_REVALIDATE_SECONDS },
    });
    if (!response.ok) return changelogFallback();
    const payload = (await response.json()) as GitHubRelease[];
    if (!Array.isArray(payload)) return changelogFallback();
    const releases = payload
      .map(fromGitHubRelease)
      .filter((release): release is LatestRelease => release !== null)
      .sort((left, right) => releaseTimestamp(right) - releaseTimestamp(left));
    const stable = releases.find((release) => !release.isPrerelease) ?? null;
    const beta = releases.find((release) => release.isPrerelease) ?? null;
    if (!stable && !beta) return changelogFallback();
    return { stable, beta };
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
