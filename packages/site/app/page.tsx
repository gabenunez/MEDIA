import Image from "next/image";
import Link from "next/link";
import { ArrowLeftRight, ArrowRight, ArrowUpRight, Folder, Play, SlidersHorizontal, Users } from "lucide-react";
import { AgentInstallButton } from "@/components/agent-install-button";
import { JsonLd } from "@/components/json-ld";
import { AGENT_GUIDE_PATH, AGENT_INSTALL_PROMPT } from "@/lib/agent-guide";
import { GITHUB_RELEASES, IS_BETA } from "@/lib/content";
import { getLatestReleases } from "@/lib/github";
import { softwareApplicationSchema } from "@/lib/structured-data";
import styles from "./home.module.css";

export const revalidate = 300;

export const metadata = {
  alternates: { canonical: "/" },
};

const features = [
  {
    icon: Users,
    title: "Profiles for everyone",
    description: "Separate watch history, language preferences, and Kids profiles.",
    href: "/docs/#accounts",
  },
  {
    icon: SlidersHorizontal,
    title: "Playback your way",
    description: "Choose audio and subtitle tracks, style captions, and skip intros.",
    href: "/docs/#tracks-subtitles",
  },
  {
    icon: ArrowLeftRight,
    title: "Keep your Plex progress",
    description: "Bring your watched titles and resume points along.",
    href: "/plex/",
  },
];

const projectorMotes = [
  [6, 29], [10, 41], [14, 34], [17, 49], [21, 57],
  [80, 39], [84, 29], [87, 47], [91, 25], [95, 18],
] as const;

export default async function HomePage() {
  const { stable, beta } = await getLatestReleases();

  return (
    <div className={styles.home}>
      <JsonLd data={softwareApplicationSchema(stable)} />
      <section className={styles.hero} aria-labelledby="home-title">
        <div className={styles.projector} aria-hidden="true">
          {projectorMotes.map(([x, y]) => (
            <span key={x} className={styles.mote} style={{ left: `${x}%`, top: `${y}%` }} />
          ))}
        </div>
        <div className="container">
          <h1 id="home-title">From folders{" "}<br />to <em className="title-accent">movie night.</em></h1>
          <p className={styles.lead}>
            Point MEDIA! at your movies and shows. It organizes your library so you can watch on Android TV or in a browser.
          </p>
          <div className={styles.actions}>
            <Link className="button button-primary" href="/install/">
              Install MEDIA! <ArrowRight aria-hidden="true" />
            </Link>
            <Link className="text-link" href="/docs/">Read the setup guide <ArrowRight aria-hidden="true" /></Link>
          </div>
          <div className={styles.agentInstall} aria-label="Agent-assisted install">
            <AgentInstallButton text={AGENT_INSTALL_PROMPT} label="Have my agent install for me" />
            <a href={AGENT_GUIDE_PATH}>agents.md</a>
          </div>
          {IS_BETA ? <p className={styles.betaNote}>Open beta: expect frequent updates as MEDIA! works toward its first stable release.</p> : null}
        </div>
      </section>

      <div className="container">
        <ol className={styles.steps} aria-label="How MEDIA! works" role="list">
          <li className={styles.step}>
            <div className={`${styles.stepArt} ${styles.folders}`} aria-hidden="true">
              <span><Folder /> Movies</span>
              <span><Folder /> TV Shows</span>
            </div>
            <div className={styles.stepCaption}>
              <span aria-hidden="true">01</span>
              <div><h2>Add folders</h2><p>Keep the files where they are.</p></div>
            </div>
          </li>
          <li className={styles.step}>
            <div className={`${styles.stepArt} ${styles.posters}`} aria-hidden="true">
              <Image src="/home/dunes.svg" alt="" width={480} height={270} />
              <Image src="/home/drift.svg" alt="" width={960} height={440} />
              <Image src="/home/cove.svg" alt="" width={480} height={270} />
            </div>
            <div className={styles.stepCaption}>
              <span aria-hidden="true">02</span>
              <div><h2>Get a library</h2><p>Artwork and details fill in.</p></div>
            </div>
          </li>
          <li className={styles.step}>
            <div className={`${styles.stepArt} ${styles.screen}`} aria-hidden="true">
              <div className={styles.player}>
                <Image src="/home/cove.svg" alt="" width={480} height={270} />
                <span className={styles.play}><Play /></span>
                <span className={styles.progress} />
              </div>
            </div>
            <div className={styles.stepCaption}>
              <span aria-hidden="true">03</span>
              <div><h2>Press play</h2><p>On Android TV or the web.</p></div>
            </div>
          </li>
        </ol>

        <section className={styles.features} aria-labelledby="home-features-title">
          <h2 id="home-features-title">Set it up once.{" "}<br />Make it yours.</h2>
          <div>
            <ul role="list">
              {features.map(({ icon: Icon, title, description, href }) => (
                <li key={title}>
                  <Icon className={styles.featureIcon} aria-hidden="true" />
                  <div>
                    <h3><Link href={href}>{title}</Link></h3>
                    <p>{description}</p>
                  </div>
                </li>
              ))}
            </ul>
            <Link className={`text-link ${styles.moreFeatures}`} href="/docs/">
              and lots more... <ArrowRight aria-hidden="true" />
            </Link>
          </div>
        </section>
      </div>

      <section className={styles.releases} aria-labelledby="home-releases-title">
        <div className={`container ${styles.releaseInner}`}>
          <div>
            <p className="eyebrow">On GitHub</p>
            <h2 id="home-releases-title">Keep MEDIA! up to date.</h2>
          </div>
          <div className={styles.releaseLinks}>
            <a href={stable?.url ?? `${GITHUB_RELEASES}/latest`}>
              Stable release <ArrowUpRight aria-hidden="true" />
            </a>
            {beta ? <a href={beta.url}>Beta release <ArrowUpRight aria-hidden="true" /></a> : null}
            <Link href="/changelog/">All releases <ArrowRight aria-hidden="true" /></Link>
          </div>
        </div>
      </section>
    </div>
  );
}
