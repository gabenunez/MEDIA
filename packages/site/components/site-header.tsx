import Link from "next/link";
import { Brand } from "@/components/brand";

export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="container site-header-inner">
        <Brand />
        <nav className="site-nav" aria-label="Primary navigation">
          <Link href="/why/">Why MEDIA!</Link>
          <Link href="/install/">Install</Link>
          <Link href="/docs/">Docs</Link>
          <Link href="/plex/">Switch from Plex</Link>
          <Link href="/changelog/">Changelog</Link>
        </nav>
      </div>
    </header>
  );
}
