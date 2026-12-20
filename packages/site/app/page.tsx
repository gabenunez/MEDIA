import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, Github } from "lucide-react";
import { JsonLd } from "@/components/json-ld";
import { getLatestRelease, formatReleaseDate } from "@/lib/github";
import { IS_BETA } from "@/lib/content";
import { softwareApplicationSchema } from "@/lib/structured-data";

export const revalidate = 3600;

export const metadata = {
  alternates: { canonical: "/" },
};

export default async function HomePage() {
  const latestRelease = await getLatestRelease();
  const releaseDate = formatReleaseDate(latestRelease?.publishedAt ?? null);

  return (
    <>
      <JsonLd data={softwareApplicationSchema(latestRelease)} />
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
          <p>Add your movie and TV folders. Your files stay where they are.</p>
        </div>
        <div>
          <h2>Download anywhere</h2>
          <p>Save original movies and episodes directly to your phone or computer.</p>
        </div>
        <div>
          <h2>Keep your Plex progress</h2>
          <p>Bring over watched titles and resume points.</p>
          <Link className="text-link" href="/plex/">Switch from Plex <ArrowRight aria-hidden="true" /></Link>
        </div>
        <div>
          <h2>Every track, handled</h2>
          <p>Switch audio, keep styled subtitles, and burn in bitmap captions when a device needs them.</p>
          <Link className="text-link" href="/docs/#tracks-subtitles">Playback details <ArrowRight aria-hidden="true" /></Link>
        </div>
      </section>

      {latestRelease ? (
        <section className="container release-panel" aria-labelledby="latest-release-title">
          <div className="release-panel-copy">
            <p className="eyebrow">
              <Github aria-hidden="true" /> {latestRelease.isPrerelease ? "Latest beta on GitHub" : "Latest on GitHub"}
            </p>
            <div className="release-panel-heading">
              <h2 id="latest-release-title">{latestRelease.tag}</h2>
              {latestRelease.isPrerelease ? <span className="beta-badge">Beta</span> : null}
              {releaseDate ? <time dateTime={latestRelease.publishedAt ?? undefined}>{releaseDate}</time> : null}
            </div>
            <p>
              {latestRelease.highlight
                ?? (latestRelease.isPrerelease
                  ? "Every beta build is published on GitHub with searchable notes in the changelog."
                  : "Every release is published on GitHub with searchable notes in the changelog.")}
            </p>
          </div>
          <div className="release-panel-actions">
            <a className="button button-secondary" href={latestRelease.url}>
              {latestRelease.isPrerelease ? "View beta release" : "View release"} <ArrowUpRight aria-hidden="true" />
            </a>
            <Link className="text-link" href="/changelog/">
              All releases <ArrowRight aria-hidden="true" />
            </Link>
          </div>
        </section>
      ) : null}
    </>
  );
}
