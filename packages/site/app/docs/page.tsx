import Image from "next/image";
import Link from "next/link";
import { ArrowDown, ArrowRight, ArrowUpRight, BookOpen, Captions, KeyRound, LifeBuoy, Server, ShieldCheck, Tv } from "lucide-react";
import { JsonLd } from "@/components/json-ld";
import { OnThisPage } from "@/components/on-this-page";
import { OpenLinkedDetails } from "@/components/open-linked-details";
import { PageIntro } from "@/components/page-intro";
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
    body: "Audio tracks, subtitles, and how MEDIA! plays your files.",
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
  {
    href: "/link/",
    icon: Tv,
    title: "Connect an Android TV",
    body: "Enter the pairing code shown on your TV.",
  },
];

const faqSections = [
  { id: "faq-access", label: "Access" },
  { id: "faq-playback", label: "Playback" },
  { id: "faq-libraries", label: "Libraries" },
  { id: "faq-maintenance", label: "Maintenance" },
  { id: "faq-privacy", label: "Privacy" },
] as const;

export default function DocsPage() {
  return (
    <div className="container guide">
      <JsonLd data={faqPageSchema(FAQ_ITEMS)} />
      <OpenLinkedDetails />
      <PageIntro
        eyebrow="Documentation"
        title={<>Setup without the <em className="title-accent">guesswork.</em></>}
        description="Find out how to set up your server, connect your devices, and get more from your library."
      >
        <a className="text-link" href="#faq-title">Browse frequently asked questions <ArrowDown aria-hidden="true" /></a>
      </PageIntro>

      <section aria-labelledby="guides-title">
        <div className="section-heading-row"><h2 id="guides-title">Guides</h2></div>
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
                {external ? <ArrowUpRight aria-hidden="true" /> : <ArrowRight aria-hidden="true" />}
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
        <div className="section-heading-row"><h2 id="faq-title">Frequently asked questions</h2></div>
        <div className="guide-layout">
          <OnThisPage links={faqSections} />
          <div className="guide-layout-content">
            {faqSections.map(({ id, label }) => (
              <section className="faq-group" key={id} aria-labelledby={id}>
                <h3 id={id}>{label}</h3>
                {FAQ_ITEMS.filter((item) => item.category === label).map((item) => (
                  <details className="disclosure" key={item.id}>
                    <summary>{item.question}</summary>
                    <div className="disclosure-body prose" id={item.id}>
                      <p>{item.answer}</p>
                      {item.id === "watch-parties" && (
                        <Image
                          className="faq-screenshot"
                          src="/screenshots/web-watch-party.webp"
                          alt="The host sees two guests connected under the invite link, and a guest sees the Join party screen."
                          width={1600}
                          height={842}
                          sizes="(max-width: 680px) 92vw, 760px"
                        />
                      )}
                    </div>
                  </details>
                ))}
              </section>
            ))}
          </div>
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
