import Link from "next/link";

export const metadata = {
  title: "Switch from Plex",
  description: "Use your existing media folders and import watched status and resume points from Plex.",
  alternates: { canonical: "/plex/" },
};

export default function PlexPage() {
  return (
    <div className="container guide guide-narrow">
      <header className="page-heading">
        <h1>Switch from Plex</h1>
        <p>Keep your media where it is and bring over your watch progress.</p>
      </header>

      <section className="prose" aria-labelledby="migration-title">
        <h2 id="migration-title">Import your watch history</h2>
        <ol className="migration-steps">
          <li>
            <strong>Scan your existing folders.</strong> <Link href="/install/">Install MEDIA!</Link>,
            then add the movie and TV folders you already use with Plex.
          </li>
          <li>
            <strong>Stop Plex and find its database.</strong> In MEDIA!, open <strong>Settings → Connections → Import from Plex</strong>.
            If the database isn’t detected, enter the path to <code>com.plexapp.plugins.library.db</code> as seen by the MEDIA! server.
            With Docker, mount Plex’s config folder read-only and use the path inside the container.
          </li>
          <li>
            <strong>Review the matches and import.</strong> Select <strong>Import watch history</strong>.
            You can restart Plex afterward.
          </li>
        </ol>

        <div className="guide-note">
          <h2>What transfers</h2>
          <p>MEDIA! copies watched status and resume points for matched titles. Plex accounts, ratings, collections, playlists, and custom artwork stay in Plex.</p>
        </div>
      </section>
    </div>
  );
}
