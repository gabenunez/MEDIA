import { ArrowUpRight, GitCommitHorizontal, History, Rocket, Sparkles } from "lucide-react";
import { ChangelogExplorer } from "@/components/changelog-explorer";
import { getChangelogReleases } from "@/lib/changelog";
import { GITHUB_RELEASES, GITHUB_REPO, getProductVersion } from "@/lib/content";

export const metadata = {
  title: "Changelog",
  description: "Every MEDIA! release, from the newest TV polish to the first public build.",
};

export default function ChangelogPage() {
  const releases = getChangelogReleases();
  const latest = releases[0];
  const majorSections = new Set(releases.flatMap((release) => release.sections.map((section) => section.title)));

  return (
    <>
      <section className="page-hero changelog-hero">
        <div className="page-hero-glow" aria-hidden="true" />
        <div className="container changelog-hero-inner">
          <div>
            <p className="eyebrow">Changelog</p>
            <h1>Built in public.<br /><span>Polished in every release.</span></h1>
            <p>Playback, remote navigation, library tools, and the interface around them all move together. Search every release or start with what shipped today.</p>
            <div className="hero-actions">
              <a className="button button-primary button-large" href={`${GITHUB_REPO}/releases`} target="_blank" rel="noreferrer">GitHub releases <ArrowUpRight aria-hidden="true" /></a>
              <a className="button button-secondary button-large" href={`${GITHUB_REPO}/blob/main/CHANGELOG.md`} target="_blank" rel="noreferrer">Raw markdown</a>
            </div>
          </div>
          <div className="changelog-stat-stack">
            <article className="stat-card highlight">
              <span className="stat-icon"><Rocket aria-hidden="true" /></span>
              <span>Current version</span>
              <strong>v{getProductVersion()}</strong>
              <p>{latest?.sections[0]?.items[0]}</p>
            </article>
            <div className="stat-card-row">
              <article className="stat-card"><History aria-hidden="true" /><strong>{releases.length}</strong><span>releases shipped</span></article>
              <article className="stat-card"><GitCommitHorizontal aria-hidden="true" /><strong>{majorSections.size}</strong><span>product areas</span></article>
            </div>
          </div>
        </div>
      </section>

      <section className="section changelog-section">
        <div className="container">
          <div className="changelog-intro-row">
            <div>
              <p className="eyebrow"><Sparkles aria-hidden="true" /> Release archive</p>
              <h2>Find any change.</h2>
            </div>
            <p>Search by version number or keyword. Newest releases appear first.</p>
          </div>
          <ChangelogExplorer releases={releases} />
          <div className="changelog-footer-note">
            <span>Looking for the full release feed?</span>
            <a href={GITHUB_RELEASES} target="_blank" rel="noreferrer">Open GitHub Releases <ArrowUpRight aria-hidden="true" /></a>
          </div>
        </div>
      </section>
    </>
  );
}
