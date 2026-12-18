import Link from "next/link";
import {
  ArrowRight,
  Check,
  CircleCheck,
  Database,
  FolderOpen,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Tv,
} from "lucide-react";
import { BrowserShowcase, TvShowcase } from "@/components/device-showcase";
import { GITHUB_LATEST_RELEASE, plexComparison, plexSteps, screenshots } from "@/lib/content";

const stepIcons = [FolderOpen, RefreshCw, Database, Play] as const;

export const metadata = {
  title: "Switch from Plex",
  description: "Move from Plex to MEDIA! without moving files or losing your watch history.",
};

export default function PlexPage() {
  return (
    <>
      <section className="page-hero plex-page-hero">
        <div className="page-hero-glow lime" aria-hidden="true" />
        <div className="container page-hero-inner">
          <div>
            <p className="eyebrow">Switch from Plex</p>
            <h1>Keep your files.<br /><span>Keep your history.</span></h1>
            <p>You do not need to reorganize a decade of media to try something new. Point MEDIA! at your existing folders, bring over Plex’s watched state, and start watching.</p>
            <div className="hero-actions">
              <Link className="button button-primary button-large" href="/install/"><Sparkles aria-hidden="true" /> Install MEDIA!</Link>
              <a className="button button-secondary button-large" href={GITHUB_LATEST_RELEASE} target="_blank" rel="noreferrer">Download latest release</a>
            </div>
            <div className="migration-note"><ShieldCheck aria-hidden="true" /><span><strong>Non-destructive by design.</strong> Plex can stay online while you test your MEDIA! setup.</span></div>
          </div>
          <div className="plex-hero-stack">
            <TvShowcase src={screenshots.tvHome.src} alt={screenshots.tvHome.alt} priority />
            <BrowserShowcase src={screenshots.webHome.src} alt={screenshots.webHome.alt} />
          </div>
        </div>
      </section>

      <section className="section migration-steps-section">
        <div className="container">
          <div className="section-heading centered">
            <p className="eyebrow">The switch</p>
            <h2>Four steps. No starting over.</h2>
            <p>Your movies, episodes, and folder structure do the heavy lifting.</p>
          </div>
          <div className="migration-steps">
            {plexSteps.map((step, index) => {
              const Icon = stepIcons[index];
              return (
                <article className="migration-step" key={step.number}>
                  <div className="step-top"><span>{step.number}</span><Icon aria-hidden="true" /></div>
                  <h3>{step.title}</h3>
                  <p>{step.body}</p>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      <section className="section comparison-section">
        <div className="container comparison-layout">
          <div className="comparison-copy">
            <p className="eyebrow">What comes with you</p>
            <h2>An honest migration.</h2>
            <p>MEDIA! reads Plex’s local SQLite database and matches entries against files already scanned into MEDIA!. It imports watched state and resume points—not Plex accounts, playlists, collections, or custom metadata.</p>
            <div className="callout lime-callout">
              <CircleCheck aria-hidden="true" />
              <p><strong>Good fit:</strong> you already have clean movie and TV folders and want a simpler self-hosted stack.</p>
            </div>
            <div className="callout">
              <CircleCheck aria-hidden="true" />
              <p><strong>Keep in mind:</strong> Plex-specific artwork and hand-built playlists will not transfer automatically.</p>
            </div>
          </div>
          <div className="comparison-card">
            <div className="comparison-row comparison-head">
              <span>Capability</span><span>MEDIA!</span><span>Plex</span>
            </div>
            {plexComparison.map((row) => (
              <div className="comparison-row" key={row.label}>
                <span>{row.label}</span>
                <span className="media-value"><Check aria-hidden="true" /> {row.media}</span>
                <span className="plex-value">{row.plex}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section compact-section">
        <div className="container migration-shot-grid">
          <article className="migration-shot-card">
            <TvShowcase src={screenshots.tvSeries.src} alt={screenshots.tvSeries.alt} />
            <div><span>Android TV</span><h3>Your episode progress follows you</h3><p>Resume an episode from Plex and continue on the couch with the same row highlighted and the same progress bar.</p></div>
          </article>
          <article className="migration-shot-card">
            <BrowserShowcase src={screenshots.webSeries.src} alt={screenshots.webSeries.alt} />
            <div><span>Web</span><h3>Same library. Another screen.</h3><p>Open a browser and keep going without installing a second media stack on another machine.</p></div>
          </article>
        </div>
      </section>

      <section className="section compact-section">
        <div className="container checklist-card">
          <div>
            <p className="eyebrow">Before you switch</p>
            <h2>A quick readiness check</h2>
            <p>You can start with just one library and expand later.</p>
          </div>
          <ul className="big-checklist">
            <li><Check aria-hidden="true" /><span><strong>Media folders are readable</strong>Movies and TV shows are organized in normal folders on the server host.</span></li>
            <li><Check aria-hidden="true" /><span><strong>Plex database is reachable</strong>MEDIA! can read <code>com.plexapp.plugins.library.db</code> on the server host.</span></li>
            <li><Check aria-hidden="true" /><span><strong>FFmpeg is available</strong>Most files direct play, while unsupported codecs can transcode.</span></li>
            <li><Check aria-hidden="true" /><span><strong>You can keep Plex installed</strong>Try your libraries and playback before making the full switch.</span></li>
          </ul>
        </div>
      </section>

      <section className="section faq-section">
        <div className="container faq-layout">
          <div>
            <p className="eyebrow">Questions</p>
            <h2>Switching without surprises.</h2>
          </div>
          <div className="faq-list">
            <details>
              <summary>Will MEDIA! modify my existing media files? <span>+</span></summary>
              <p>No. Library mounts are read-only in the recommended Docker setup, and the Plex import only reads the Plex database.</p>
            </details>
            <details>
              <summary>Does the Plex import copy ratings, collections, or playlists? <span>+</span></summary>
              <p>No. It focuses on watched state and resume points, which are the two pieces that make a trial feel like a continuation instead of a reset.</p>
            </details>
            <details>
              <summary>Can Plex and MEDIA! use the same media folders? <span>+</span></summary>
              <p>Yes. Both can read the same mounted folders. Run them side by side while you decide.</p>
            </details>
            <details>
              <summary>What about the Android TV app? <span>+</span></summary>
              <p>The TV app connects to your MEDIA! server, supports QR pairing from a phone, and keeps the remote-focused interface consistent with the web catalog.</p>
            </details>
          </div>
        </div>
      </section>

      <section className="final-cta">
        <div className="final-cta-glow lime" aria-hidden="true" />
        <div className="container final-cta-inner">
          <p className="eyebrow">Try the switch</p>
          <h2>Keep the library. Lose the friction.</h2>
          <p>Install MEDIA!, scan one folder, and bring your watch history with you.</p>
          <div className="hero-actions centered-actions">
            <Link className="button button-primary button-large" href="/install/">Install MEDIA! <ArrowRight aria-hidden="true" /></Link>
            <Link className="button button-secondary button-large" href="/changelog/">Read the changelog</Link>
          </div>
        </div>
      </section>
    </>
  );
}
