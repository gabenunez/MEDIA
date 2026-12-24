import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, BookOpen, Captions, KeyRound, LifeBuoy, Server, ShieldCheck } from "lucide-react";
import { JsonLd } from "@/components/json-ld";
import { GITHUB_BLOB, GITHUB_ISSUES } from "@/lib/content";
import { FAQ_ITEMS } from "@/lib/docs";
import { faqPageSchema } from "@/lib/structured-data";

export const metadata = {
  title: "Documentation & FAQ",
  description:
    "Learn how MEDIA! handles playback, web watch parties, audio and subtitle tracks, remote access, HTTPS, transcoding, backups, updates, Plex migration, and privacy.",
  alternates: { canonical: "/docs/" },
};

const guides = [
  {
    href: "/install/",
    icon: Server,
    title: "Install",
    body: "Docker Compose, Linux VPS, source builds, and Android TV pairing.",
  },
  {
    href: `${GITHUB_BLOB}/docs/playback.md`,
    icon: Captions,
    title: "Playback",
    body: "Dynamic codec detection, audio tracks, styled and bitmap subtitles, and live session telemetry.",
  },
  {
    href: "/plex/",
    icon: BookOpen,
    title: "Switch from Plex",
    body: "Keep your folders and import watched status and resume points.",
  },
  {
    href: "/privacy/",
    icon: ShieldCheck,
    title: "Privacy",
    body: "What stays on your server and which optional services can receive data.",
  },
  {
    href: `${GITHUB_BLOB}/docs/reverse-proxy.md`,
    icon: KeyRound,
    title: "Reverse proxy",
    body: "Serve MEDIA! under HTTPS with Apache or nginx, including subpaths and Chromecast.",
  },
];

export default function DocsPage() {
  return (
    <div className="container guide guide-narrow">
      <JsonLd data={faqPageSchema(FAQ_ITEMS)} />
      <header className="page-heading">
        <p className="eyebrow">Documentation</p>
        <h1>Setup without the guesswork.</h1>
        <p>
          Straight answers about running MEDIA!, exposing it safely, playback, library organization, maintenance, and your data.
        </p>
      </header>

      <section aria-labelledby="guides-title">
        <div className="section-heading-row">
          <div>
            <h2 id="guides-title">Guides</h2>
          </div>
        </div>
        <div className="docs-guide-grid">
          {guides.map(({ href, icon: Icon, title, body }) => {
            const external = href.startsWith("http");
            const content = (
              <>
                <span className="principle-icon" aria-hidden="true"><Icon /></span>
                <span className="docs-guide-copy">
                  <strong>{title}</strong>
                  <span>{body}</span>
                </span>
                <ArrowUpRight aria-hidden="true" />
              </>
            );
            return external ? (
              <a className="docs-guide-card" href={href} key={title}>{content}</a>
            ) : (
              <Link className="docs-guide-card" href={href} key={title}>{content}</Link>
            );
          })}
        </div>
      </section>

      <section className="faq-section" aria-labelledby="faq-title">
        <div className="section-heading-row">
          <div>
            <p className="eyebrow">Common questions</p>
            <h2 id="faq-title">Documentation & FAQ</h2>
          </div>
        </div>
        <div className="faq-list">
          {FAQ_ITEMS.map((item) => (
            <details className="disclosure" key={item.id} id={item.id}>
              <summary>
                <span className="faq-question">
                  <span className="faq-category">{item.category}</span>
                  {item.question}
                </span>
              </summary>
              <div className="disclosure-body prose">
                <p>{item.answer}</p>
                {item.id === "watch-parties" && (
                  <Image
                    className="faq-screenshot"
                    src="/screenshots/web-watch-party.webp"
                    alt="The host sees two guests connected under the invite link, and a guest sees the Join party screen."
                    width={1600}
                    height={842}
                    sizes="(max-width: 800px) 92vw, 760px"
                  />
                )}
              </div>
            </details>
          ))}
        </div>
      </section>

      <section className="docs-help-note">
        <div className="principle-icon" aria-hidden="true"><LifeBuoy /></div>
        <div>
          <h2>Still need help?</h2>
          <p>
            Check the existing GitHub issues or open a focused bug report with your MEDIA! version, setup method, and reproduction steps. Remove API keys, passwords, and private paths before posting logs.
          </p>
          <div className="docs-help-links">
            <a className="text-link" href={GITHUB_ISSUES}>Open an issue <ArrowUpRight aria-hidden="true" /></a>
            <a className="text-link" href={`${GITHUB_BLOB}/docs/docker.md`}>Docker guide <ArrowUpRight aria-hidden="true" /></a>
            <a className="text-link" href="/changelog/feed.xml">Release feed</a>
          </div>
        </div>
      </section>
    </div>
  );
}
