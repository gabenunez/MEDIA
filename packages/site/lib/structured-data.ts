import { IS_BETA, SITE_URL } from "@/lib/content";
import type { FaqItem } from "@/lib/docs";
import type { LatestRelease } from "@/lib/github";

export function softwareApplicationSchema(latestRelease?: LatestRelease | null) {
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "MEDIA!",
    applicationCategory: "MultimediaApplication",
    operatingSystem: "Docker, Linux, Web, Android TV",
    description: IS_BETA
      ? "A completely free, open-source, self-hosted media server for movies and TV, currently in open beta with web and Android TV apps."
      : "A completely free, open-source, self-hosted media server for movies and TV with a polished web and Android TV experience.",
    url: `${SITE_URL}/`,
    downloadUrl: "https://github.com/gabenunez/MEDIA",
    codeRepository: "https://github.com/gabenunez/MEDIA",
    license: "https://github.com/gabenunez/MEDIA/blob/main/LICENSE",
    isAccessibleForFree: true,
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "USD",
    },
    ...(latestRelease?.version ? { softwareVersion: latestRelease.version } : {}),
  };
}

export function faqPageSchema(items: FaqItem[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  };
}
