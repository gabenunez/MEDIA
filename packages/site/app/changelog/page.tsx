import { ArrowUpRight, Rss } from "lucide-react";
import { ChangelogExplorer } from "@/components/changelog-explorer";
import { PageIntro } from "@/components/page-intro";
import { getChangelogReleases } from "@/lib/changelog";
import { GITHUB_RELEASES, IS_BETA, isBetaVersion } from "@/lib/content";

export const metadata = {
  title: "Changelog",
  description: IS_BETA
    ? "Search the beta release notes for MEDIA!."
    : "Search the release notes for MEDIA!.",
  alternates: { canonical: "/changelog/" },
};

export default function ChangelogPage() {
  const releases = getChangelogReleases().map((release) => ({
    ...release,
    isBeta: release.isBeta ?? isBetaVersion(release.version),
  }));

  return (
    <div className="container guide guide-narrow">
      <PageIntro
        eyebrow="Release history"
        title="Changelog"
        description={IS_BETA
          ? "MEDIA! is in open beta. Search the changes in each prerelease."
          : "Find out what changed in each stable and beta release."}
      >
        <a className="text-link" href={GITHUB_RELEASES}>GitHub releases <ArrowUpRight aria-hidden="true" /></a>
        <a className="text-link" href="/changelog/feed.xml"><Rss aria-hidden="true" /> Atom feed</a>
      </PageIntro>
      <ChangelogExplorer releases={releases} />
    </div>
  );
}
