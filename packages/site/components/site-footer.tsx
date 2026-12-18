import Link from "next/link";
import { Github, Heart } from "lucide-react";
import { Brand } from "@/components/brand";
import { GITHUB_RELEASES, GITHUB_REPO, getProductVersion } from "@/lib/content";

export function SiteFooter() {
  const version = getProductVersion();
  return (
    <footer className="site-footer">
      <div className="footer-glow" aria-hidden="true" />
      <div className="site-footer-inner">
        <div className="footer-brand">
          <Brand compact />
          <p>A cinematic, self-hosted home for your movies and shows.</p>
          <span className="version-pill">v{version} · MIT licensed</span>
        </div>
        <div className="footer-links">
          <div>
            <h2>Product</h2>
            <Link href="/install/">Install</Link>
            <Link href="/plex/">Plex migration</Link>
            <Link href="/changelog/">Changelog</Link>
          </div>
          <div>
            <h2>Project</h2>
            <a href={GITHUB_REPO} target="_blank" rel="noreferrer"><Github aria-hidden="true" /> GitHub</a>
            <a href={GITHUB_RELEASES} target="_blank" rel="noreferrer">Releases</a>
            <a href={`${GITHUB_REPO}/issues`} target="_blank" rel="noreferrer">Issues</a>
          </div>
        </div>
      </div>
      <div className="footer-bottom">
        <span>MEDIA! — your library, front and center.</span>
        <span className="footer-made">Built for movie night <Heart aria-hidden="true" /></span>
      </div>
    </footer>
  );
}
