import { getLatestReleases, RELEASES_REVALIDATE_SECONDS, type LatestRelease } from "@/lib/github";

export const revalidate = 300;

function toFeedRelease(release: LatestRelease) {
  return {
    tag_name: release.tag,
    name: release.name,
    html_url: release.url,
    body: release.notes,
    published_at: release.publishedAt,
    draft: false,
    prerelease: release.isPrerelease,
  };
}

export async function GET() {
  const { stable, beta } = await getLatestReleases();
  const releases = [stable, beta]
    .filter((release): release is LatestRelease => release !== null)
    .map(toFeedRelease);

  return Response.json(
    { version: 1, releases },
    {
      headers: {
        "Cache-Control": `public, max-age=60, s-maxage=${RELEASES_REVALIDATE_SECONDS}, stale-while-revalidate=600`,
      },
    },
  );
}
