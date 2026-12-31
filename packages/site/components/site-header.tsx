import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Brand } from "@/components/brand";
import { IS_BETA } from "@/lib/content";

export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="container site-header-inner">
        <div className="brand-lockup">
          <Brand priority />
          {IS_BETA ? <span className="beta-badge">Beta</span> : null}
        </div>
        <nav className="site-nav" aria-label="Primary navigation">
          <Link href="/why/">Why MEDIA!</Link>
          <Link href="/docs/">Docs</Link>
          <Link href="/plex/">Switch from Plex</Link>
          <Link href="/changelog/">Changelog</Link>
        </nav>
        <Link className="button button-primary nav-install" href="/install/">
          Install <ArrowRight aria-hidden="true" />
        </Link>
      </div>
    </header>
  );
}
