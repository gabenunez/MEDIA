import Link from "next/link";
import { ArrowUpRight, Github } from "lucide-react";
import { Brand } from "@/components/brand";
import { GITHUB_REPO } from "@/lib/content";

export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Brand />
        <nav className="site-nav" aria-label="Primary navigation">
          <Link href="/">Overview</Link>
          <Link href="/plex/">Switch from Plex</Link>
          <Link href="/install/">Install</Link>
          <Link href="/changelog/">Changelog</Link>
        </nav>
        <div className="site-header-actions">
          <a className="header-github" href={GITHUB_REPO} target="_blank" rel="noreferrer">
            <Github aria-hidden="true" />
            <span>GitHub</span>
          </a>
          <Link className="button button-small button-primary" href="/install/">
            Get MEDIA! <ArrowUpRight aria-hidden="true" />
          </Link>
        </div>
      </div>
    </header>
  );
}
