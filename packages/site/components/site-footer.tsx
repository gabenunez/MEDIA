import { ArrowUpRight } from "lucide-react";
import { GITHUB_REPO } from "@/lib/content";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="container site-footer-inner">
        <span>MEDIA! · MIT license</span>
        <a href={GITHUB_REPO}>GitHub <ArrowUpRight aria-hidden="true" /></a>
      </div>
    </footer>
  );
}
