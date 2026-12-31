import Link from "next/link";
import { Github } from "lucide-react";
import { Brand } from "@/components/brand";
import { AGENT_GUIDE_PATH } from "@/lib/agent-guide";
import { GITHUB_BLOB, GITHUB_ISSUES, GITHUB_REPO, IS_BETA } from "@/lib/content";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="container site-footer-main">
        <div className="footer-intro">
          <Brand />
          <p>
            Your movies and shows, on the server you already run.
            {IS_BETA ? " Currently in open beta." : null}
          </p>
          <a className="footer-github" href={GITHUB_REPO}>
            <Github aria-hidden="true" /> GitHub
          </a>
        </div>
        <nav className="footer-links" aria-label="Footer navigation">
          <div>
            <p className="footer-heading">Product</p>
            <Link href="/why/">Why MEDIA!</Link>
            <Link href="/install/">Install</Link>
            <Link href="/docs/">Documentation</Link>
            <Link href="/plex/">Switch from Plex</Link>
            <Link href="/changelog/">Changelog</Link>
            <a href={AGENT_GUIDE_PATH}>agents.md</a>
          </div>
          <div>
            <p className="footer-heading">Project</p>
            <a href={GITHUB_ISSUES}>Issues</a>
            <a href={`${GITHUB_BLOB}/CONTRIBUTING.md`}>Contributing</a>
            <a href={`${GITHUB_BLOB}/SECURITY.md`}>Security</a>
          </div>
          <div>
            <p className="footer-heading">Trust</p>
            <Link href="/privacy/">Privacy</Link>
            <a href={`${GITHUB_BLOB}/LICENSE`}>MIT License</a>
            <a href={`${GITHUB_BLOB}/CODE_OF_CONDUCT.md`}>Code of Conduct</a>
            <a href="/changelog/feed.xml">Release feed</a>
          </div>
        </nav>
      </div>
      <div className="container site-footer-bottom">
        <span>© 2026 MEDIA! · Free and open source</span>
        <Link href="/privacy/">Your library stays yours.</Link>
      </div>
    </footer>
  );
}
