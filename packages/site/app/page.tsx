import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

export default function HomePage() {
  return (
    <>
      <section className="hero">
        <div className="container hero-inner">
          <div className="hero-copy">
            <p className="eyebrow">Free and open source</p>
            <h1>Your movies <span>and TV.</span></h1>
            <p className="hero-lead">
              MEDIA! is a media server you run yourself. Stream from your own folders on Android TV, your phone, or the web.
            </p>
            <Link className="button button-primary" href="/install/">
              Install MEDIA! <ArrowRight aria-hidden="true" />
            </Link>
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
          <h2>Watch offline</h2>
          <p>Download movies and episodes to your phone before you go.</p>
        </div>
        <div>
          <h2>Keep your Plex progress</h2>
          <p>Bring over watched titles and resume points.</p>
          <Link className="text-link" href="/plex/">Switch from Plex <ArrowRight aria-hidden="true" /></Link>
        </div>
      </section>
    </>
  );
}
