import { ShieldCheck } from "lucide-react";
import { OnThisPage } from "@/components/on-this-page";
import { PageIntro } from "@/components/page-intro";

export const metadata = {
  title: "Privacy",
  description:
    "How MEDIA! handles your media, library data, optional third-party services, Android TV sessions, and analytics on the marketing website.",
  alternates: { canonical: "/privacy/" },
};

const externalServices = [
  ["IntroDB", "Anonymous playback-marker lookups that send an IMDb ID and, for TV, a season and episode number when MEDIA! checks intro, recap, outro, and post-credits timestamps."],
  ["TMDB", "Title searches, metadata, posters, and backdrops requested after you configure a TMDB key."],
  ["fanart.tv", "Artwork and theme lookups requested after you configure a fanart.tv key."],
  ["ThemerrDB and yt-dlp", "Theme-music lookups and downloads used for title pages."],
  ["OpenSubtitles and Wyzie", "Subtitle searches and downloads when you configure a key and request subtitles."],
  ["projectmedia.app", "Cached release metadata when your MEDIA! server checks for updates. The official website also relays end-to-end encrypted setup messages for the Play edition of the Android TV app; it cannot read the server address or password."],
  ["GitHub", "Requests made when you follow project links. The MEDIA! website reads public release data from GitHub to build its cached update feed."],
  ["Chromecast / Google Cast", "Device discovery and playback requests when you choose to cast to a Chromecast."],
];

const privacySections = [
  { id: "server-data-title", label: "Server data" },
  { id: "external-services-title", label: "External services" },
  { id: "android-title", label: "Android TV and casting" },
  { id: "website-title", label: "This website" },
  { id: "contact-title", label: "Questions and reports" },
];

export default function PrivacyPage() {
  return (
    <div className="container guide">
      <PageIntro
        eyebrow="Privacy"
        title={<>Your library stays <em className="title-accent">on your server.</em></>}
        description="MEDIA! is self-hosted software. You choose the machine, the storage, the network, and which optional services to enable."
      />

      <div className="guide-layout">
        <OnThisPage links={privacySections} />
        <div className="guide-layout-content">
          <section className="privacy-summary" aria-labelledby="privacy-summary-title">
            <ShieldCheck aria-hidden="true" />
            <div>
              <h2 id="privacy-summary-title">At a glance</h2>
              <ul>
                <li>Your media files stay in your folders and are not uploaded to MEDIA!.</li>
                <li>There is no central MEDIA! account, subscription, or cloud library.</li>
                <li>Library data and API keys remain on the server you run.</li>
                <li>Optional metadata and subtitle providers are contacted only when their features are used. Built-in playback-marker analysis sends anonymous IMDb and episode coordinates to IntroDB.</li>
                <li>The Android TV app stores your server address and session token on the TV, and includes no advertising or analytics SDKs.</li>
                <li>If you use voice search, Android&apos;s system speech recognizer turns your speech into search text.</li>
                <li>The public marketing site uses Vercel Web Analytics to measure aggregate page traffic.</li>
              </ul>
            </div>
          </section>

          <section className="prose privacy-section" aria-labelledby="server-data-title">
            <h2 id="server-data-title">Data stored by your MEDIA! server</h2>
            <p>
              MEDIA! stores configuration, the catalog database, watch progress and favorites, authentication settings, cached artwork, and temporary transcoding or preview data in the configuration and data directories you provide. In the Docker example these are <code>/config</code> and <code>/data</code>. Backups and access to those folders remain under your control.
            </p>
            <p>
              MEDIA! does not require a cloud account or relay your library through a MEDIA! service. If you expose the server outside your home, you are responsible for using HTTPS, a VPN or reverse proxy, a strong server password, and appropriate firewall rules. Household profiles keep activity and child restrictions separate, while server access still uses one optional shared password rather than separate sign-in accounts.
            </p>
          </section>

          <section className="prose privacy-section" aria-labelledby="external-services-title">
            <h2 id="external-services-title">External services</h2>
            <p>
              Playback from your local network does not require third-party metadata services. Built-in playback-marker analysis contacts IntroDB anonymously. Features you enable can contact the following providers from your server:
            </p>
            <div className="privacy-table-wrap">
              <table className="privacy-table">
                <thead>
                  <tr><th>Service</th><th>When and why it is contacted</th></tr>
                </thead>
                <tbody>
                  {externalServices.map(([service, purpose]) => (
                    <tr key={service}><th scope="row">{service}</th><td>{purpose}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>
              API keys are stored in your local configuration and are not sent to MEDIA! or anyone other than the provider that issued the key. Review each provider&apos;s own privacy policy before enabling it.
            </p>
          </section>

          <section className="prose privacy-section" aria-labelledby="android-title">
            <h2 id="android-title">Android TV and casting</h2>
            <p>
              When you connect the Android TV app, it stores the server address and, when used, a remembered session token on the TV so you can return without signing in again. The Play edition includes its privacy notice during setup and in Server settings. The TV app contains no advertising or analytics SDKs and does not send your library, search terms, playback activity, or credentials to any MEDIA! service.

              Encrypted setup uses a short-lived pairing code. Scanning the QR code keeps the pairing ID and the TV’s public key in the URL fragment so they are not sent to the website. Entering the four-character code manually looks up the TV’s temporary pairing invitation, which publishes only the pairing ID and public key for up to one hour and is deleted after pairing. In both cases, your phone encrypts the server address and optional password for that TV before sending them to projectmedia.app. The official site temporarily stores only opaque ciphertext in a private Vercel Blob store; it has no key to decrypt the message. The TV retrieves and decrypts the details in memory, connects directly to your server over HTTPS, and sends an encrypted success or error response for the phone. Each encrypted message is deleted when delivered, with a one-day automatic expiry as a fallback. The plaintext password is sent only to the MEDIA! server you configured, over HTTPS.
            </p>
            <p>
              Signing out of the TV app or clearing its data in Android settings removes the saved login from that TV. It does not delete records stored on your MEDIA! server. The server operator controls those records and determines how long they are kept; contact that operator about access, retention, or deletion.
            </p>
            <p>
              Voice search is optional. When you choose it, Android&apos;s system speech recognizer processes your speech and returns the recognized text to the app. The recognizer is governed by its own provider&apos;s privacy policy. The app then sends your search text to the MEDIA! server you configured.
            </p>
            <p>
              Sideload builds can connect to a server over LAN HTTP; use HTTPS when connecting outside a trusted network. Android TV casting sends discovery and playback requests only when you choose to cast.
            </p>
          </section>

          <section className="prose privacy-section" aria-labelledby="website-title">
            <h2 id="website-title">This marketing website</h2>
            <p>
              This site is hosted on Vercel. It uses Vercel Web Analytics to understand aggregate traffic such as page views and referring sites. Vercel describes Web Analytics as a privacy-friendly, cookieless product; see the <a href="https://vercel.com/legal/privacy-policy">Vercel Privacy Policy</a> for its current processing details. MEDIA! does not add advertising trackers or cross-site profiles to this site, and website analytics are separate from your self-hosted library. The pairing relay stores the temporary code lookup and ciphertext envelopes described above in private storage; its API responses are marked no-store.
            </p>
          </section>

          <section className="prose privacy-section" aria-labelledby="contact-title">
            <h2 id="contact-title">Questions and reports</h2>
            <p>
              For privacy questions, open a GitHub issue without including secrets or personal library details. Report security vulnerabilities privately using the process in <a href="https://github.com/gabenunez/MEDIA/blob/main/SECURITY.md">SECURITY.md</a>.
            </p>
            <p className="privacy-updated">Last updated December 31, 2026.</p>
          </section>
        </div>
      </div>
    </div>
  );
}
