import Link from "next/link";
import { ArrowRight, ArrowLeftRight } from "lucide-react";
import { PageIntro } from "@/components/page-intro";

export const metadata = {
  title: "Switch from Plex",
  description: "Use your existing media folders and import watched status and resume points from Plex.",
  alternates: { canonical: "/plex/" },
};

export default function PlexPage() {
  return (
    <div className="container guide">
      <PageIntro
        eyebrow="Library migration"
        title={<>Switch from <em className="title-accent">Plex.</em></>}
        description="Keep your media where it is and bring over your watch progress."
      >
        <Link className="button button-primary" href="/install/">Install MEDIA! <ArrowRight aria-hidden="true" /></Link>
        <a className="text-link" href="#migration-title">See the import steps</a>
      </PageIntro>

      <div className="migration-layout">
        <section className="prose" aria-labelledby="migration-title">
          <h2 id="migration-title">Import your watch history</h2>
          <ol className="numbered-steps" role="list">
            <li>
              <div><strong>Scan your existing folders.</strong> <Link href="/install/">Install MEDIA!</Link>,
                then add the movie and TV folders you already use with Plex.</div>
            </li>
            <li>
              <div><strong>Stop Plex and find its database.</strong> In MEDIA!, open <strong>Settings → Connections → Import from Plex</strong>.
                If the database isn’t detected, enter the path to <code>com.plexapp.plugins.library.db</code> as seen by the MEDIA! server.
                With Docker, mount Plex’s config folder read-only and use the path inside the container.</div>
            </li>
            <li>
              <div><strong>Review the matches and import.</strong> Select <strong>Import watch history</strong>.
                You can restart Plex afterward.</div>
            </li>
          </ol>
        </section>

        <aside className="guide-note prose" aria-labelledby="migration-transfers-title">
          <span className="principle-icon" aria-hidden="true"><ArrowLeftRight /></span>
          <h2 id="migration-transfers-title">What transfers</h2>
          <p>MEDIA! copies watched status and resume points for matched titles. Plex accounts, ratings, collections, playlists, and custom artwork stay in Plex.</p>
        </aside>
      </div>
    </div>
  );
}
