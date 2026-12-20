import { GITHUB_RELEASES, IS_BETA, SITE_URL, isBetaVersion } from "@/lib/content";
import { getChangelogReleases } from "@/lib/changelog";

export const dynamic = "force-static";

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function isoDate(value: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00Z` : value;
}

export function GET() {
  const releases = getChangelogReleases();
  const updated = isoDate(releases[0]?.date ?? "2026-01-01");
  const entries = releases.slice(0, 20).map((release) => {
    const url = `${GITHUB_RELEASES}/tag/v${release.version}`;
    const beta = release.isBeta ?? isBetaVersion(release.version);
    const summary = release.sections
      .flatMap((section) => section.items.map((item) => `${section.title}: ${item}`))
      .join(" ");
    return `  <entry>
    <title>MEDIA! v${escapeXml(release.version)}${beta ? " (Beta)" : ""}</title>
    <id>${escapeXml(url)}</id>
    <link href="${escapeXml(url)}" />
    <updated>${escapeXml(isoDate(release.date))}</updated>
    <summary>${escapeXml(summary)}</summary>
  </entry>`;
  }).join("\n");

  const body = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>MEDIA! ${IS_BETA ? "beta " : ""}releases</title>
  <subtitle>${IS_BETA ? "Beta release notes and product updates from MEDIA!" : "Release notes and product updates from MEDIA!"}</subtitle>
  <id>${escapeXml(`${SITE_URL}/changelog/feed.xml`)}</id>
  <link href="${escapeXml(`${SITE_URL}/changelog/feed.xml`)}" rel="self" />
  <link href="${escapeXml(`${SITE_URL}/changelog/`)}" rel="alternate" />
  <updated>${escapeXml(updated)}</updated>
  <author><name>MEDIA!</name></author>
${entries}
</feed>
`;

  return new Response(body, {
    headers: {
      "Content-Type": "application/atom+xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=3600",
    },
  });
}
