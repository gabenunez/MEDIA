import { ArrowUpRight } from "lucide-react";
import { ChangelogExplorer } from "@/components/changelog-explorer";
import { getChangelogReleases } from "@/lib/changelog";
import { GITHUB_RELEASES } from "@/lib/content";

export const metadata = {
  title: "Changelog",
  description: "Search the release notes for MEDIA!.",
};

export default function ChangelogPage() {
  return (
    <div className="container guide guide-narrow">
      <header className="page-heading">
        <h1>Changelog</h1>
        <a className="text-link" href={GITHUB_RELEASES}>GitHub releases <ArrowUpRight aria-hidden="true" /></a>
      </header>
      <ChangelogExplorer releases={getChangelogReleases()} />
    </div>
  );
}
