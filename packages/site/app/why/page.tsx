import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Code2, HeartHandshake, MonitorPlay, ShieldCheck, Sparkles, Wallet } from "lucide-react";
import { PageIntro } from "@/components/page-intro";
import { IS_BETA } from "@/lib/content";

export const metadata = {
  title: "Why MEDIA!",
  description:
    "MEDIA! was created because Plex was becoming out of reach. It is a solid, completely free, open-source media server with a UI built for the living room and the web.",
  alternates: { canonical: "/why/" },
};

const principles = [
  {
    icon: Wallet,
    title: "Completely free",
    body: "The software is MIT licensed with no paid tier, subscription, account requirement, or feature paywall. You provide the server and storage; MEDIA! provides the software.",
  },
  {
    icon: MonitorPlay,
    title: "Built for the couch and the browser",
    body: "Use a remote on Android TV or a browser on your phone or computer, with the same library and watch progress.",
  },
  {
    icon: ShieldCheck,
    title: "Your library stays yours",
    body: "Files remain in your own folders. Library state, watch history, and API keys live on your server, and there is no MEDIA! cloud account standing in the middle.",
  },
  {
    icon: Sparkles,
    title: "Focused on movie night",
    body: "MEDIA! concentrates on movies, TV shows, subtitles, playback, and the living-room experience instead of trying to be every kind of media tool.",
  },
  {
    icon: Code2,
    title: "Built in the open",
    body: "Source code, issues, release history, and changelog are public on GitHub. Releases publish regularly and can be reviewed before you install them.",
  },
  {
    icon: HeartHandshake,
    title: "Easy to try and easy to leave",
    body: "Start with one Docker Compose service or the Linux installer. Your files are never imported into a proprietary library format, so you stay in control.",
  },
];

export default function WhyPage() {
  return (
    <div className="container guide">
      <PageIntro
        eyebrow={IS_BETA ? "Open beta · Why MEDIA!" : "Why MEDIA!"}
        title={<>Movie night, <em className="title-accent">on your terms.</em></>}
        description="A free media server that feels at home on the biggest screen in the house. Your files, your folders, and no subscription."
        visual={<Image src="/home/cove.svg" alt="" width={480} height={270} />}
      >
        <Link className="button button-primary" href="/install/">Install MEDIA! <ArrowRight aria-hidden="true" /></Link>
        <Link className="text-link" href="/plex/">Switch from Plex</Link>
      </PageIntro>

      <section className="origin-story prose" aria-labelledby="origin-title">
        <h2 id="origin-title">Built for the library you already own</h2>
        <p>
          Streaming services keep changing their prices, accounts, and rules. A personal media server should feel like the one part of movie night that stays predictable: your files, your server, and an interface designed for watching rather than managing.
        </p>
        <p>
          We did not want to move thousands of files into another platform. MEDIA! scans the folders you already use, reads your metadata when you provide a TMDB key, and keeps the catalog on your own machine. If you are leaving Plex, it can bring over watched status and resume points so you do not lose your place.
        </p>
        <p>
          The result is intentionally focused. MEDIA! is a free alternative built around movies, TV, and a remote-first TV interface that also feels at home in a browser.
        </p>
      </section>

      <section className="principles-section" aria-labelledby="principles-title">
        <div className="section-heading-row"><h2 id="principles-title">What matters to us</h2></div>
        <div className="principles-grid">
          {principles.map(({ icon: Icon, title, body }) => (
            <article className="principle-card" key={title}>
              <span className="principle-icon" aria-hidden="true"><Icon /></span>
              <h3>{title}</h3>
              <p>{body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="why-cta" aria-label="Get started with MEDIA!">
        <div>
          <h2>Ready to make your library feel like home?</h2>
          <p>
            {IS_BETA
              ? "Try the beta with Docker Compose, bring your folders, and help shape the first stable release."
              : "Install with Docker Compose, bring your folders, and start watching."}
          </p>
        </div>
        <div className="why-cta-actions">
          <Link className="button button-primary" href="/install/">
            {IS_BETA ? "Install the beta" : "Install MEDIA!"} <ArrowRight aria-hidden="true" />
          </Link>
          <Link className="button button-secondary" href="/docs/">Read the docs</Link>
        </div>
      </section>
    </div>
  );
}
