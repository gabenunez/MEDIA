import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, Github } from "lucide-react";
import { JsonLd } from "@/components/json-ld";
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
        <div className="container hero-inner">
          <div className="hero-copy">
            <p className="eyebrow">
              {IS_BETA ? "Open beta" : "Free and open source"} · No account required
            </p>
            <h1>Your movies <span>and TV.</span></h1>
            <p className="hero-lead">
              MEDIA! is a self-hosted media server with a couch-first Android TV experience and a polished web app. Completely free, with no subscription or paywall.
            </p>
            <div className="hero-actions">
              <Link className="button button-primary" href="/install/">
                Install MEDIA! <ArrowRight aria-hidden="true" />
              </Link>
              <Link className="button button-secondary" href="/why/">
                Why MEDIA!
              </Link>
            </div>
            {IS_BETA ? (
              <p className="beta-note">
                <strong>Open beta:</strong> expect frequent updates and rough edges while MEDIA! works toward its first stable release.
              </p>
            ) : null}
          </div>

          <figure className="hero-preview">
            <Image
              src="/screenshots/tv-home.png"
              alt="The MEDIA! Android TV home screen, with a featured show and a Continue Watching row"
              width={1920}
              height={1080}
              sizes="(max-width: 800px) 100vw, (max-width: 1264px) 58vw, 720px"
              preload
            />
            <figcaption>MEDIA! on Android TV</figcaption>
          </figure>
        </div>
      </section>

      <section className="container home-highlights" aria-label="What you can do with MEDIA!">
        <div>
          <h2>Use the files you have</h2>
          <p>Guided first-run setup adds one or more folders without moving them, lets you revisit steps without losing entries, offers optional tested API keys, shows shared Docker drives automatically, and finishes with a full-width ready celebration that fades into your library. Downloads from a configured folder appear immediately as status cards and enter the matching library automatically when complete. Poster artwork expands to fill borderless rounded frames on focus or hover while keeping the full image visible, Continue Watching stills fill their cards without letterboxing, missing posters and stills fall back to generated artwork so shelves stay finished, 4K displays pull larger artwork, every carousel pages in complete cards, overflowing web episode lists show a visible scrollbar with season arrows outside the selector strip and a clear gutter beside each episode, a cyan outline marks the current season while a lime checkmark is reserved for fully watched seasons, even when they are not selected, and season pills page in complete groups without partial controls. A quiet notification pill surfaces updates and setup tasks only when they need action, and Studio settings keep libraries, playback, connections, and system tools in focused tabs, with profiles one click away from Settings and the profile menu. Mobile header search keeps 16px text so tapping it never zooms the page.</p>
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
          <p>Owner, Adult, and Kids profiles with PINs, ratings, hidden titles, custom pictures, and a focused chooser on TV and web.</p>
          <Link className="text-link" href="/docs/#accounts">Profile controls <ArrowRight aria-hidden="true" /></Link>
        </div>
        <div>
          <h2>Every track, handled</h2>
          <p>Switch audio, keep styled subtitles, burn in bitmap captions, skip intros or credits using IntroDB timestamps first, and control web theme music under Playback settings. Online subtitle search puts releases that match your video first and warns when a subtitle's timing looks far off. On Android TV, original 4K resumes once there is enough video to play, and Android TV app 1.5.47 holds more original 4K video when the device has memory to spare.</p>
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
