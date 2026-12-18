import Link from "next/link";
import {
  ArrowRight,
  Check,
  Download,
  Layers,
  Play,
  RefreshCw,
  Server,
  Smartphone,
  Sparkles,
  Tv,
  Zap,
} from "lucide-react";
import { BrowserShowcase, TvShowcase } from "@/components/device-showcase";
import { CodeBlock } from "@/components/code-block";
import { featureHighlights, screenshots } from "@/lib/content";
import { getChangelogReleases } from "@/lib/changelog";

const featureIcons = {
  tv: Tv,
  sparkles: Sparkles,
  server: Server,
  refresh: RefreshCw,
  smartphone: Smartphone,
  layers: Layers,
} as const;

const dockerCompose = `services:
  media:
    image: ghcr.io/gabenunez/media-app:latest
    container_name: media
    restart: unless-stopped
    ports:
      - "8096:8096"
    volumes:
      - ./config:/config
      - ./data:/data
      - /path/to/movies:/media/movies:ro
      - /path/to/tv:/media/tv:ro`;

export default function HomePage() {
  const releases = getChangelogReleases();
  const latestReleases = releases.slice(0, 2);

  return (
    <>
      <section className="hero">
        <div className="hero-grid" aria-hidden="true" />
        <div className="hero-aurora hero-aurora-cyan" aria-hidden="true" />
        <div className="hero-aurora hero-aurora-lime" aria-hidden="true" />
        <div className="container hero-inner">
          <div className="hero-copy">
            <p className="eyebrow"><span className="pulse-dot" /> Self-hosted movies & TV</p>
            <h1>Your library.<br /><span>Front and center.</span></h1>
            <p className="hero-lead">
              MEDIA! turns your movie and TV folders into a fast, cinematic experience on the web,
              phone, and Android TV. No subscription sitting between you and movie night.
            </p>
            <div className="hero-actions">
              <Link className="button button-primary button-large" href="/install/">
                <Download aria-hidden="true" /> Install MEDIA!
              </Link>
              <Link className="button button-secondary button-large" href="/plex/">
                Switch from Plex <ArrowRight aria-hidden="true" />
              </Link>
            </div>
            <ul className="hero-proof">
              <li><Check aria-hidden="true" /> One compact server</li>
              <li><Check aria-hidden="true" /> Native Android TV app</li>
              <li><Check aria-hidden="true" /> Free and open source</li>
            </ul>
          </div>

          <div className="hero-visual">
            <div className="hero-tv-glow" aria-hidden="true" />
            <TvShowcase src={screenshots.tvHome.src} alt={screenshots.tvHome.alt} priority className="hero-tv" />
            <BrowserShowcase src={screenshots.webHome.src} alt={screenshots.webHome.alt} priority className="hero-browser" />
            <div className="floating-chip chip-download">
              <span className="chip-icon"><RefreshCw aria-hidden="true" /></span>
              <span><strong>Live download status</strong>Downloading · Unpacking · Finishing</span>
            </div>
            <div className="floating-chip chip-plex">
              <span className="chip-icon lime"><Layers aria-hidden="true" /></span>
              <span><strong>Plex watch state</strong>Resume points come with you</span>
            </div>
          </div>
        </div>
      </section>

      <section className="signal-strip" aria-label="Product highlights">
        <div className="container signal-grid">
          <div><Server aria-hidden="true" /><span><strong>One container</strong>API, web, and FFmpeg together</span></div>
          <div><Tv aria-hidden="true" /><span><strong>4K-ready TV</strong>Built for the remote and couch</span></div>
          <div><Zap aria-hidden="true" /><span><strong>Direct play first</strong>Transcode only when it helps</span></div>
          <div><Sparkles aria-hidden="true" /><span><strong>MIT licensed</strong>Yours to run and extend</span></div>
        </div>
      </section>

      <section className="section feature-section">
        <div className="container">
          <div className="section-heading centered">
            <p className="eyebrow">Everything you need</p>
            <h2>Less server admin.<br />More movie night.</h2>
            <p>Thoughtful playback, a real TV interface, and the practical tools that make a library feel finished.</p>
          </div>
          <div className="feature-grid">
            {featureHighlights.map((feature) => {
              const Icon = featureIcons[feature.icon];
              return (
                <article className="feature-card" key={feature.title}>
                  <span className="feature-icon"><Icon aria-hidden="true" /></span>
                  <p className="mini-eyebrow">{feature.eyebrow}</p>
                  <h3>{feature.title}</h3>
                  <p>{feature.body}</p>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      <section className="section showcase-section">
        <div className="container">
          <div className="section-heading split-heading">
            <div>
              <p className="eyebrow">The living room, done right</p>
              <h2>Built for the biggest screen in the house.</h2>
            </div>
            <p>Every D-pad step is deliberate. The sidebar stays hidden until you need it, the current choice is unmistakable, and episode lists keep the active row in view.</p>
          </div>

          <div className="showcase-tv-block">
            <div className="showcase-copy">
              <span className="tag">Android TV</span>
              <h3>Lean back. Stay in control.</h3>
              <p>Native ExoPlayer handles video. The refreshed interface handles everything else: quick resume, episode browsing, scan controls, subtitles, audio tracks, and live download activity.</p>
              <ul className="check-list">
                <li><Check aria-hidden="true" /> Predictable full-row D-pad movement</li>
                <li><Check aria-hidden="true" /> Subtitle and audio drawers built for a remote</li>
                <li><Check aria-hidden="true" /> Scan libraries without reaching for another device</li>
              </ul>
            </div>
            <TvShowcase src={screenshots.tvSeries.src} alt={screenshots.tvSeries.alt} className="showcase-tv" />
          </div>

          <div className="showcase-triptych">
            <article className="showcase-panel wide">
              <BrowserShowcase src={screenshots.webSeries.src} alt={screenshots.webSeries.alt} />
              <div className="panel-caption">
                <span>Web app</span>
                <h3>Your library in every browser</h3>
                <p>Search, browse, cast, download for offline viewing, or pick up playback exactly where you left it.</p>
              </div>
            </article>
            <article className="showcase-panel">
              <TvShowcase src={screenshots.tvSettings.src} alt={screenshots.tvSettings.alt} />
              <div className="panel-caption">
                <span>TV settings</span>
                <h3>Library scans on the big screen</h3>
                <p>Start a scan, watch progress, and see which folders need attention.</p>
              </div>
            </article>
          </div>
        </div>
      </section>

      <section className="section plex-section">
        <div className="container plex-card">
          <div className="plex-copy">
            <p className="eyebrow">Coming from Plex?</p>
            <h2>Keep your files.<br />Keep your history.</h2>
            <p>Keep the same folders on disk. Point MEDIA! at them, import Plex’s watched state and resume points, then keep watching while Plex stays untouched.</p>
            <div className="plex-stats">
              <div><strong>4</strong><span>guided steps</span></div>
              <div><strong>0</strong><span>file moves</span></div>
              <div><strong>1</strong><span>database import</span></div>
            </div>
            <Link className="button button-primary button-large" href="/plex/">
              See the Plex switch guide <ArrowRight aria-hidden="true" />
            </Link>
          </div>
          <div className="plex-visual">
            <TvShowcase src={screenshots.tvSetup.src} alt={screenshots.tvSetup.alt} />
            <div className="plex-badge"><Play aria-hidden="true" /><span><strong>Still yours</strong>Media stays in your folders</span></div>
          </div>
        </div>
      </section>

      <section className="section install-section">
        <div className="container install-card">
          <div className="install-copy">
            <p className="eyebrow">Up and running in minutes</p>
            <h2>One compose file.<br />One beautiful library.</h2>
            <p>Docker mounts your media read-only, runs the API and web app together, and keeps your database local. Prefer bare metal? A Linux installer and full source build are ready too.</p>
            <div className="hero-actions">
              <Link className="button button-primary" href="/install/">Read the install guide <ArrowRight aria-hidden="true" /></Link>
              <a className="button button-secondary" href="https://github.com/gabenunez/MEDIA" target="_blank" rel="noreferrer">View on GitHub</a>
            </div>
          </div>
          <div className="install-code">
            <div className="code-window-title"><span className="terminal-dots"><i /><i /><i /></span>docker-compose.yml</div>
            <CodeBlock code={dockerCompose} label="Copy compose" />
          </div>
        </div>
      </section>

      <section className="section changelog-teaser-section">
        <div className="container">
          <div className="section-heading split-heading">
            <div>
              <p className="eyebrow">Always getting sharper</p>
              <h2>Shipping visible polish.</h2>
            </div>
            <Link className="text-link" href="/changelog/">Read every release <ArrowRight aria-hidden="true" /></Link>
          </div>
          <div className="release-teasers">
            {latestReleases.map((release) => (
              <article className="release-teaser" key={release.version}>
                <div className="release-teaser-head">
                  <span>v{release.version}</span>
                  <time>{release.date}</time>
                </div>
                {release.sections.slice(0, 2).map((section) => (
                  <div key={section.title}>
                    <h3>{section.title}</h3>
                    <p>{section.items[0]}</p>
                  </div>
                ))}
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="final-cta">
        <div className="final-cta-glow" aria-hidden="true" />
        <div className="container final-cta-inner">
          <p className="eyebrow">Your next movie night starts here</p>
          <h2>Give your library the home screen it deserves.</h2>
          <p>Install locally, bring your Plex history, and press play.</p>
          <div className="hero-actions centered-actions">
            <Link className="button button-primary button-large" href="/install/"><Download aria-hidden="true" /> Install MEDIA!</Link>
            <Link className="button button-secondary button-large" href="/plex/">Plan your Plex switch <ArrowRight aria-hidden="true" /></Link>
          </div>
        </div>
      </section>
    </>
  );
}
