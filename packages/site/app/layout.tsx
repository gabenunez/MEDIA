import type { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/next";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { IS_BETA, SITE_URL } from "@/lib/content";
import "./globals.css";

const productName = IS_BETA ? "MEDIA! Beta" : "MEDIA!";
const defaultTitle = `${productName} — Self-hosted movies and TV`;
const siteDescription = IS_BETA
  ? "MEDIA! is a self-hosted media server in open beta for Android TV, your phone, and the web."
  : "Stream your own movies and TV on Android TV, your phone, or the web with a free media server you run yourself.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: defaultTitle,
    template: `%s · ${productName}`,
  },
  description: siteDescription,
  applicationName: "MEDIA!",
  keywords: ["self-hosted media server", "Plex alternative", "Android TV", "home theater", "movie library"],
  icons: {
    icon: "/icon.svg",
    apple: "/app-icon.png",
  },
  openGraph: {
    title: defaultTitle,
    description: siteDescription,
    type: "website",
    siteName: "MEDIA!",
  },
  twitter: {
    card: "summary_large_image",
    title: defaultTitle,
    description: siteDescription,
  },
};

export const viewport: Viewport = {
  themeColor: "#071011",
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a className="skip-link" href="#main">Skip to content</a>
        <div className="site-shell">
          <SiteHeader />
          <main id="main">{children}</main>
          <SiteFooter />
        </div>
        <Analytics />
      </body>
    </html>
  );
}
