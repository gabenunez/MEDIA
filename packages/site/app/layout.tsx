import type { Metadata, Viewport } from "next";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import "./globals.css";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3001";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "MEDIA! — Self-hosted movies and TV",
    template: "%s · MEDIA!",
  },
  description:
    "Stream your own movies and TV on Android TV, your phone, or the web with a free media server you run yourself.",
  applicationName: "MEDIA!",
  keywords: ["self-hosted media server", "Plex alternative", "Android TV", "home theater", "movie library"],
  icons: {
    icon: "/icon.svg",
    apple: "/app-icon.png",
  },
  openGraph: {
    title: "MEDIA! — Self-hosted movies and TV",
    description:
      "Stream your own movies and TV on Android TV, your phone, or the web.",
    type: "website",
    siteName: "MEDIA!",
    images: [{ url: "/og.png", width: 1200, height: 630, alt: "MEDIA! on the web and Android TV" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "MEDIA! — Self-hosted movies and TV",
    description: "Stream your own movies and TV on Android TV, your phone, or the web.",
    images: ["/og.png"],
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
      </body>
    </html>
  );
}
