import { ArrowUpRight } from "lucide-react";
import { ChangelogExplorer } from "@/components/changelog-explorer";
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
      <header className="page-heading">
        <h1>Changelog</h1>
        {IS_BETA ? (
          <p>
            MEDIA! is in open beta. Every release published so far is a beta build; the first stable release has not shipped yet.
          </p>
        ) : null}
        <div className="heading-links">
          <a className="text-link" href={GITHUB_RELEASES}>GitHub releases <ArrowUpRight aria-hidden="true" /></a>
          <a className="text-link" href="/changelog/feed.xml">Atom feed <ArrowUpRight aria-hidden="true" /></a>
        </div>
      </header>
      <ChangelogExplorer releases={releases} />
    </div>
  );
}
