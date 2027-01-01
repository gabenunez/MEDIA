import { CodeBlock } from "@/components/code-block";
import { OpenLinkedDetails } from "@/components/open-linked-details";
import { PageIntro } from "@/components/page-intro";
import { ArrowDown } from "lucide-react";
import { DOCKER_IMAGE, GITHUB_RELEASES, GITHUB_REPO, IS_BETA } from "@/lib/content";

const compose = `services:
  media:
    image: ${DOCKER_IMAGE}
    container_name: media
    restart: unless-stopped
    ports:
      - "1818:1818"
    volumes:
      - ./config:/config
      - ./data:/data
      - /path/to/movies:/media/movies:ro
      - /path/to/tv:/media/tv:ro`;

const linuxCommand = "curl -fsSL https://raw.githubusercontent.com/gabenunez/MEDIA/main/install.sh | bash";

const sourceCommands = `git clone ${GITHUB_REPO}.git
cd MEDIA
pnpm install
pnpm build
pnpm start`;

const tvCommands = `pnpm android:build:release
adb install packages/android-tv/app/build/outputs/apk/sideload/app-sideload.apk`;

export const metadata = {
  title: "Install",
  description: IS_BETA
    ? "Install the MEDIA! beta with Docker, on Linux, or from source, then connect your Android TV."
    : "Set up a MEDIA! server with Docker, on Linux, or from source, then connect your Android TV.",
  alternates: { canonical: "/install/" },
};

export default function InstallPage() {
  return (
    <div className="container guide">
      <OpenLinkedDetails />
      <PageIntro
        eyebrow="Server setup"
        title={<>Install <em className="title-accent">MEDIA!</em></>}
        description="Set up the server on the computer that can access your media folders."
      >
        <a className="button button-primary" href="#docker">Docker Compose <ArrowDown aria-hidden="true" /></a>
        <a className="text-link" href="#setup-options-title">Other setup options</a>
        <a className="text-link" href="#connect-tv">Connect an Android TV</a>
      </PageIntro>

      {IS_BETA ? (
        <div className="beta-callout" role="note">
          <span className="beta-badge">Beta</span>
          <p>
            MEDIA! is currently in open beta. These steps work today, but setup details and features may change before the first stable release.
          </p>
        </div>
      ) : null}

      <section id="docker" className="docker-guide" aria-labelledby="docker-title">
        <div className="prose">
          <p className="eyebrow">Recommended</p>
          <h2 id="docker-title">Docker Compose</h2>
          <ol className="numbered-steps" role="list">
            <li><span>Save the example as <code>docker-compose.yml</code>.</span></li>
            <li><span>Replace the <code>/path/to/…</code> placeholders with your own folders. Remove a mount if you only have movies or TV.</span></li>
            <li><span>Run <code>docker compose up -d</code> and open <a href="http://localhost:1818">localhost:1818</a>. On another device, use your server’s address.</span></li>
            <li><span>Open MEDIA! and press <strong>Continue</strong>. Choose your shared folders, review the optional API keys, then select <strong>Go to your library</strong>. You can add folders later in <strong>Settings → Libraries → Media Libraries</strong>. Follow the on-screen volume and recreate steps to add another host drive.</span></li>
          </ol>
          <p><a href={`${GITHUB_REPO}/blob/main/docs/docker.md`}>Docker guide and updates</a></p>
        </div>
        <CodeBlock code={compose} label="Copy compose file" title="docker-compose.yml" />
      </section>

      <section className="setup-options" aria-labelledby="setup-options-title">
        <h2 id="setup-options-title">More setup options</h2>
        <details className="disclosure">
          <summary>Install on Linux without Docker</summary>
          <div className="disclosure-body prose">
            <p>Run this on your Linux server. When it finishes, open your server’s address on port 1818 and add your libraries.</p>
            <CodeBlock code={linuxCommand} label="Copy Linux command" />
          </div>
        </details>
        <details className="disclosure">
          <summary>Build from source</summary>
          <div className="disclosure-body prose">
            <p>Install Node.js 20 or later, pnpm, and FFmpeg first.</p>
            <CodeBlock code={sourceCommands} label="Copy build commands" />
          </div>
        </details>
        <details className="disclosure">
          <summary>Update an existing server</summary>
          <div className="disclosure-body prose">
            <p>
              Linux and source installs update from <strong>Settings → System → Updates</strong> as the Owner or by running <code>./update.sh</code>. MEDIA! stages the release beside the running server, verifies the exact release through the gateway, switches traffic without restarting the public listener, and keeps the previous release for rollback and automatic failover.
            </p>
            <p>Docker Compose installs update with <code>docker compose pull &amp;&amp; docker compose up -d</code>.</p>
            <p>
              To try a beta on Linux or from source, the Owner can turn on <strong>Beta releases</strong> in <strong>Settings → System → Updates</strong>. For Docker, replace the <code>latest</code> image tag with a prerelease tag from <a href={GITHUB_RELEASES}>GitHub Releases</a> before pulling and recreating the container.
            </p>
          </div>
        </details>
        <details className="disclosure">
          <summary>Connect an Android TV</summary>
          <div className="disclosure-body prose" id="connect-tv">
            <p>From the source checkout, build the sideload APK with JDK 17 and Android SDK Platform 35. Enable debugging on your TV and connect it with ADB before installing.</p>
            <CodeBlock code={tvCommands} label="Copy Android TV commands" />
            <p>Open MEDIA! on the TV and scan the QR code, enter the four-character code at projectmedia.app/link, or enter your server address with the remote. Play builds use encrypted pairing through projectmedia.app/link and require an HTTPS server address. Sideload builds can pair over LAN HTTP.</p>
            <p><a href={`${GITHUB_REPO}#android-tv-app`}>Full Android TV setup instructions</a></p>
          </div>
        </details>
      </section>
    </div>
  );
}
