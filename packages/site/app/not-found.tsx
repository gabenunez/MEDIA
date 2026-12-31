import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { PageIntro } from "@/components/page-intro";

export default function NotFound() {
  return (
    <section className="container guide">
      <PageIntro eyebrow="404" title="Page not found" description="Check the address or return to the homepage.">
        <Link className="button button-primary" href="/">Back to home <ArrowRight aria-hidden="true" /></Link>
        <Link className="text-link" href="/docs/">Browse the docs</Link>
      </PageIntro>
    </section>
  );
}
