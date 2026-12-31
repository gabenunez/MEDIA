import Link from "next/link";
import { ArrowRight, ArrowUpRight, Folder, Github, Play } from "lucide-react";
import { AgentInstallButton } from "@/components/agent-install-button";
import { JsonLd } from "@/components/json-ld";
import { AGENT_GUIDE_PATH, AGENT_INSTALL_PROMPT } from "@/lib/agent-guide";
import { getLatestReleases, formatReleaseDate } from "@/lib/github";
import { IS_BETA } from "@/lib/content";
import { softwareApplicationSchema } from "@/lib/structured-data";

export const revalidate = 300;

export const metadata = {
  alternates: { canonical: "/" },
};

export default async function HomePage() {
  const { stable, beta } = await getLatestReleases();
  const releases = [
    ...(stable ? [{ key: "stable", label: "Latest stable on GitHub", release: stable }] : []),
    ...(beta ? [{ key: "beta", label: "Latest beta on GitHub", release: beta }] : []),
  ];

  return (
    <>
      <JsonLd data={softwareApplicationSchema(stable)} />
      <section className="hero">
        <div className="container">
          <div className="hero-inner">
            <div>
              <p className="eyebrow">A free, self-hosted media server</p>
              <h1>Turn your folders <span>into movie night.</span></h1>
            </div>
            <div>
              <p className="hero-lead">
                Add the folders you already have. MEDIA! builds your library for Android TV and the web. No account required.
              </p>
              <div className="hero-actions">
                <Link className="button button-primary" href="/install/">
                  Install MEDIA! <ArrowRight aria-hidden="true" />
                </Link>
                <Link className="text-link" href="/docs/">See setup</Link>
              </div>
              <div className="hero-agent-install" aria-label="Agent-assisted install">
                <AgentInstallButton text={AGENT_INSTALL_PROMPT} label="Have my agent install for me" />
                <a href={AGENT_GUIDE_PATH}>agents.md</a>
              </div>
            </div>
          </div>

          <ol className="hero-steps" aria-label="How MEDIA! works" role="list">
            <li>
              <div className="hero-step-heading"><span aria-hidden="true">01</span><h2>Add your folders</h2></div>
              <div className="hero-step-art hero-folders" aria-hidden="true">
                <span><Folder /> Movies</span>
                <span><Folder /> TV Shows</span>
              </div>
            </li>
            <li>
              <div className="hero-step-heading"><span aria-hidden="true">02</span><h2>Get a library</h2></div>
              <div className="hero-step-art hero-posters" aria-hidden="true">
                <span className="hero-artwork hero-artwork-copper" />
                <span className="hero-artwork" />
                <span className="hero-artwork hero-artwork-forest" />
              </div>
            </li>
            <li>
              <div className="hero-step-heading"><span aria-hidden="true">03</span><h2>Press play</h2></div>
              <div className="hero-step-art hero-artwork hero-player" aria-hidden="true">
                <span className="hero-player-icon"><Play /></span>
                <span className="hero-player-track"><span /></span>
              </div>
            </li>
          </ol>
          {IS_BETA ? (
            <p className="beta-note">
              <strong>Open beta:</strong> expect frequent updates and rough edges while MEDIA! works toward its first stable release.
            </p>
          ) : null}
        </div>
      </section>

      <section className="container home-highlights" aria-label="What you can do with MEDIA!">
        <div>
          <h2>Use the files you have</h2>
          <p>Add the folders you already own without moving anything. MEDIA! handles setup, artwork, downloads, and library organization for you.</p>
        </div>
        <div>
          <h2>Download anywhere</h2>
          <p>Save original movies and episodes directly to your phone or computer.</p>
        </div>
        <div>
          <h2>Watch together in your browser</h2>
          <p>Share a link for a movie or episode. Friends with access to your server can join in their browsers and follow your play, pause, and seeks.</p>
          <Link className="text-link" href="/docs/#watch-parties">Watch party setup <ArrowRight aria-hidden="true" /></Link>
        </div>
        <div>
          <h2>Keep your Plex progress</h2>
          <p>Bring over watched titles and resume points.</p>
          <Link className="text-link" href="/plex/">Switch from Plex <ArrowRight aria-hidden="true" /></Link>
        </div>
        <div>
          <h2>Profiles for the household</h2>
          <p>Owner, Adult, and Kids profiles with PINs, default languages, ratings, hidden titles, custom pictures, and clean switches on TV and web.</p>
          <Link className="text-link" href="/docs/#accounts">Profile controls <ArrowRight aria-hidden="true" /></Link>
        </div>
        <div>
          <h2>Every track, handled</h2>
          <p>Switch audio, pick a subtitle language by name, style captions, skip intros and credits with a high-contrast TV prompt, and control theme music. MEDIA! keeps playback smooth across web and Android TV.</p>
          <Link className="text-link" href="/docs/#tracks-subtitles">Playback details <ArrowRight aria-hidden="true" /></Link>
        </div>
      </section>

      {releases.length > 0 ? (
        <section className="container release-showcase" aria-labelledby="latest-releases-title">
          <h2 id="latest-releases-title" className="sr-only">Latest stable and beta releases</h2>
          <div className="release-grid">
            {releases.map(({ key, label, release }) => {
              const releaseDate = formatReleaseDate(release.publishedAt);
              const isBeta = release.isPrerelease;
              return (
                <article className={`release-panel ${isBeta ? "release-panel-beta" : "release-panel-stable"}`} key={key}>
                  <div className="release-panel-copy">
                    <p className="eyebrow">
                      <Github aria-hidden="true" /> {label}
                    </p>
                    <div className="release-panel-heading">
                      <h3>{release.tag}</h3>
                      {isBeta ? <span className="beta-badge">Beta</span> : null}
                      {releaseDate ? <time dateTime={release.publishedAt ?? undefined}>{releaseDate}</time> : null}
                    </div>
                    <p>
                      {release.highlight
                        ?? (isBeta
                          ? "Optional early builds are published on GitHub with searchable notes in the changelog."
                          : "Every stable release is published on GitHub with searchable notes in the changelog.")}
                    </p>
                  </div>
                  <div className="release-panel-actions">
                    <a className="button button-secondary" href={release.url}>
                      {isBeta ? "View beta release" : "View stable release"} <ArrowUpRight aria-hidden="true" />
                    </a>
                  </div>
                </article>
              );
            })}
          </div>
          <div className="release-showcase-footer">
            <Link className="text-link" href="/changelog/">
              All releases <ArrowRight aria-hidden="true" />
            </Link>
          </div>
        </section>
      ) : null}
    </>
  );
}
