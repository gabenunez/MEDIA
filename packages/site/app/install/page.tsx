import Link from "next/link";
import {
  ArrowRight,
  Check,
  Download,
  HardDrive,
  MonitorPlay,
  Server,
  Smartphone,
  Terminal,
  Tv,
  RefreshCcw,
} from "lucide-react";
import { CodeBlock } from "@/components/code-block";
import { TvShowcase } from "@/components/device-showcase";
import { DOCKER_IMAGE, GITHUB_LATEST_RELEASE, GITHUB_REPO, screenshots } from "@/lib/content";

const compose = `services:
  media:
    image: ${DOCKER_IMAGE}
    container_name: media
    restart: unless-stopped
    ports:
      - "8096:8096"
    volumes:
      - ./config:/config
      - ./data:/data
      - /path/to/movies:/media/movies:ro
      - /path/to/tv:/media/tv:ro`;

const linuxCommand = `curl -fsSL https://raw.githubusercontent.com/gabenunez/MEDIA/main/install.sh | bash`;

const sourceCommands = `git clone https://github.com/gabenunez/MEDIA.git
cd MEDIA
pnpm install
pnpm build
pnpm start`;

const tvCommands = `pnpm android:build
adb install packages/android-tv/app/build/outputs/apk/debug/app-debug.apk`;

export const metadata = {
  title: "Install",
  description: "Install MEDIA! with Docker, Linux, source, or the Android TV app.",
};

export default function InstallPage() {
  return (
    <>
      <section className="page-hero">
        <div className="page-hero-glow" aria-hidden="true" />
        <div className="container page-hero-inner">
          <div>
            <p className="eyebrow">Install MEDIA!</p>
            <h1>From zero to movie night<br /><span>in minutes.</span></h1>
            <p>Run one compact server on the machine that already holds your media. The Android TV app connects over your LAN and brings the same interface to the couch.</p>
            <div className="hero-actions">
              <a className="button button-primary button-large" href="#docker"><Download aria-hidden="true" /> Start with Docker</a>
              <a className="button button-secondary button-large" href={GITHUB_REPO} target="_blank" rel="noreferrer">Browse source</a>
            </div>
          </div>
          <div className="install-hero-art">
            <TvShowcase src={screenshots.tvSetup.src} alt={screenshots.tvSetup.alt} priority />
          </div>
        </div>
      </section>

      <section className="section compact-section">
        <div className="container install-pillars">
          <article><span><Server aria-hidden="true" /></span><h2>One server</h2><p>API, web app, SQLite database, and FFmpeg in one deployment.</p></article>
          <article><span><HardDrive aria-hidden="true" /></span><h2>Your folders</h2><p>Mount movies and TV read-only. MEDIA! never needs to move your files.</p></article>
          <article><span><Tv aria-hidden="true" /></span><h2>Any screen</h2><p>Use a browser, install the PWA, or pair the Android TV app with your phone.</p></article>
        </div>
      </section>

      <section id="docker" className="section instruction-section">
        <div className="container instruction-layout">
          <div className="instruction-copy">
            <p className="eyebrow">Recommended</p>
            <h2>Docker Compose</h2>
            <p>Create a folder for MEDIA!, add the compose file, and replace the two media paths with your real Movies and TV folders.</p>
            <ol className="number-list">
              <li><span>1</span><div><strong>Create the compose file</strong><p>Save the example as <code>docker-compose.yml</code>.</p></div></li>
              <li><span>2</span><div><strong>Set your media paths</strong><p>The right side of each volume is the path inside MEDIA!.</p></div></li>
              <li><span>3</span><div><strong>Start the stack</strong><p>Run <code>docker compose up -d</code>, then open <code>http://localhost:8096</code>.</p></div></li>
              <li><span>4</span><div><strong>Add your libraries</strong><p>Use <code>/media/movies</code> and <code>/media/tv</code> inside the container.</p></div></li>
            </ol>
          </div>
          <div className="instruction-code">
            <div className="code-window-title"><Terminal aria-hidden="true" /> docker-compose.yml</div>
            <CodeBlock code={compose} label="Copy compose" />
            <div className="code-note"><Check aria-hidden="true" /> Port 8096 can be changed on the left side of the mapping.</div>
          </div>
        </div>
      </section>

      <section className="section instruction-section alt-surface">
        <div className="container two-column-instructions">
          <article className="instruction-card">
            <span className="instruction-icon"><Terminal aria-hidden="true" /></span>
            <p className="mini-eyebrow">Linux VPS or home server</p>
            <h2>One-line installer</h2>
            <p>Installs the dependencies, builds MEDIA!, and sets up the server for you.</p>
            <CodeBlock code={linuxCommand} label="Copy installer" />
          </article>
          <article className="instruction-card">
            <span className="instruction-icon"><MonitorPlay aria-hidden="true" /></span>
            <p className="mini-eyebrow">Developers</p>
            <h2>From source</h2>
            <p>Requires Node 20+, pnpm, and FFmpeg on your PATH.</p>
            <CodeBlock code={sourceCommands} label="Copy commands" />
          </article>
        </div>
      </section>

      <section className="section tv-install-section">
        <div className="container tv-install-layout">
          <div className="tv-install-copy">
            <p className="eyebrow">Android TV</p>
            <h2>A real TV app, not a browser bookmark.</h2>
            <p>The Android TV client wraps MEDIA! in a leanback shell with native ExoPlayer, D-pad focus, voice search, and a phone pairing page for setup.</p>
            <ul className="check-list">
              <li><Check aria-hidden="true" /> Android API 21 and later</li>
              <li><Check aria-hidden="true" /> QR pairing or remote-friendly manual setup</li>
              <li><Check aria-hidden="true" /> Sideload APK supports LAN HTTP</li>
              <li><Check aria-hidden="true" /> Build an HTTPS-only bundle for Play submission</li>
            </ul>
            <div className="instruction-code compact-code">
              <div className="code-window-title"><Tv aria-hidden="true" /> Build and install</div>
              <CodeBlock code={tvCommands} label="Copy ADB commands" />
            </div>
            <p className="fine-print">Requires JDK 17+ and the Android SDK. For Play distribution, build the App Bundle and host MEDIA! behind HTTPS.</p>
          </div>
          <div className="tv-install-art">
            <TvShowcase src={screenshots.tvSetup.src} alt={screenshots.tvSetup.alt} />
          </div>
        </div>
      </section>

      <section className="section compact-section">
        <div className="container updates-grid">
          <article className="update-card">
            <RefreshCcw aria-hidden="true" />
            <div><h2>Docker updates</h2><p>Run <code>docker compose pull &amp;&amp; docker compose up -d</code>.</p></div>
          </article>
          <article className="update-card">
            <Smartphone aria-hidden="true" />
            <div><h2>Open your first library</h2><p>After setup, add a folder, run the scan, and relax.</p></div>
          </article>
          <article className="update-card">
            <ArrowRight aria-hidden="true" />
            <div><h2>Switch from Plex</h2><p>Keep your folders and import watched state.</p><Link href="/plex/">Read the migration guide</Link></div>
          </article>
        </div>
      </section>

      <section className="final-cta">
        <div className="final-cta-glow" aria-hidden="true" />
        <div className="container final-cta-inner">
          <p className="eyebrow">Ready when you are</p>
          <h2>Bring your media home.</h2>
          <p>The latest release, source, and Android TV build live on GitHub.</p>
          <div className="hero-actions centered-actions">
            <a className="button button-primary button-large" href={GITHUB_LATEST_RELEASE} target="_blank" rel="noreferrer"><Download aria-hidden="true" /> Latest release</a>
            <Link className="button button-secondary button-large" href="/changelog/">See what’s new</Link>
          </div>
        </div>
      </section>
    </>
  );
}
