import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { JsonLd } from "@/components/json-ld";
import { getLatestReleases } from "@/lib/github";
import { IS_BETA } from "@/lib/content";
import { softwareApplicationSchema } from "@/lib/structured-data";

export const revalidate = 300;

export const metadata = {
  alternates: { canonical: "/" },
};

export default async function HomePage() {
  const { stable, beta } = await getLatestReleases();

  return (
    <>
      <JsonLd data={softwareApplicationSchema(stable)} />
      <section className="hero">
        <div className="container hero-inner">
          <div className="hero-copy">
            <p className="eyebrow">{IS_BETA ? "Open beta" : "Free · Open source · Self-hosted"}</p>
            <h1>Your movies <span>and TV.</span></h1>
            <p className="hero-lead">Stream your own library on Android TV and the web.</p>
            <div className="hero-actions">
              <Link className="button button-primary" href="/install/">
                Install MEDIA! <ArrowRight aria-hidden="true" />
              </Link>
              <Link className="button button-secondary" href="/plex/">
                Switch from Plex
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
          <p>Add your library without moving a file.</p>
        </div>
        <div>
          <h2>Set up household profiles</h2>
          <p>Separate favorites and progress, with controls for kids.</p>
        </div>
        <div>
          <h2>Pick up where you left off</h2>
          <p>Bring your watch history and resume points from Plex.</p>
        </div>
      </section>

      <nav className="container home-releases" aria-label="Releases">
        {stable && <a href={stable.url}>Stable {stable.tag} <ArrowUpRight aria-hidden="true" /></a>}
        {beta && <a className="home-beta-release" href={beta.url}>Beta {beta.tag} <ArrowUpRight aria-hidden="true" /></a>}
        <Link href="/changelog/">Changelog <ArrowRight aria-hidden="true" /></Link>
      </nav>
    </>
  );
}
