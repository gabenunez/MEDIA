import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { JsonLd } from "@/components/json-ld";
import { formatReleaseDate, getLatestReleases } from "@/lib/github";
import { GITHUB_RELEASES, IS_BETA } from "@/lib/content";
import { softwareApplicationSchema } from "@/lib/structured-data";

export const revalidate = 300;

export const metadata = {
  alternates: { canonical: "/" },
};

export default async function HomePage() {
  const { stable, beta } = await getLatestReleases();
  const releases = [stable, beta].filter((release) => release !== null);

  return (
    <>
      <JsonLd data={softwareApplicationSchema(stable)} />
      <section className="hero">
        <div className="container hero-inner">
          <div className="hero-copy">
            <p className="eyebrow">{IS_BETA ? "Open beta" : "Free · Open source · Self-hosted"}</p>
            <h1>Your movies <span>and TV.</span></h1>
            <p className="hero-lead">Stream your own library on Android TV and the web. No subscription or cloud account.</p>
            <div className="hero-actions">
              <Link className="button button-primary" href="/install/">
                Install MEDIA! <ArrowRight aria-hidden="true" />
              </Link>
              <Link className="button button-secondary" href="/why/">
                Why MEDIA!
              </Link>
            </div>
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
          <h2>Keep your folders</h2>
          <p>Add the files you already have without moving them.</p>
          <Link className="text-link" href="/install/">Setup guide <ArrowRight aria-hidden="true" /></Link>
        </div>
        <div>
          <h2>Keep your Plex progress</h2>
          <p>Bring your watch history and resume points.</p>
          <Link className="text-link" href="/plex/">Switch from Plex <ArrowRight aria-hidden="true" /></Link>
        </div>
        <div>
          <h2>Profiles for the household</h2>
          <p>Keep favorites and progress separate, with controls for kids.</p>
          <Link className="text-link" href="/docs/#accounts">Profile controls <ArrowRight aria-hidden="true" /></Link>
        </div>
        <div>
          <h2>Audio and subtitles</h2>
          <p>Switch audio tracks and keep styled subtitles.</p>
          <Link className="text-link" href="/docs/#tracks-subtitles">Playback details <ArrowRight aria-hidden="true" /></Link>
        </div>
        <div>
          <h2>Download anywhere</h2>
          <p>Save original movies and episodes to your phone or computer.</p>
        </div>
        <div>
          <h2>Watch together</h2>
          <p>Share an invite and watch in sync from separate browsers.</p>
          <a className="text-link" href={`${GITHUB_RELEASES}/tag/v1.1.3-beta.1`}>Try watch parties in beta <ArrowUpRight aria-hidden="true" /></a>
        </div>
      </section>

      <section className="container home-releases" aria-labelledby="home-releases-title">
        <h2 className="sr-only" id="home-releases-title">Releases</h2>
        <div className="home-release-grid">
          {releases.map((release) => {
            const date = formatReleaseDate(release.publishedAt);
            const channel = release.isPrerelease ? "beta" : "stable";
            return (
              <article className={`home-release-card home-release-card-${channel}`} key={channel}>
                <p className="eyebrow">Latest {channel}</p>
                <div className="home-release-heading">
                  <h3>{release.tag}</h3>
                  {date && <time dateTime={release.publishedAt ?? undefined}>{date}</time>}
                </div>
                <p>{release.isPrerelease ? "Try new features before they reach stable." : "Recommended for most installs."}</p>
                <a className="button button-secondary" href={release.url}>
                  View {channel} release <ArrowUpRight aria-hidden="true" />
                </a>
              </article>
            );
          })}
        </div>
        <Link className="text-link home-all-releases" href="/changelog/">
          All releases <ArrowRight aria-hidden="true" />
        </Link>
      </section>
    </>
  );
}
