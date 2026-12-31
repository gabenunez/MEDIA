import type { Metadata } from "next";
import { PairPageClient } from "./PairPageClient";

export const metadata: Metadata = {
  title: "Connect your TV",
  description: "Securely connect your Android TV to your MEDIA! server.",
  robots: { index: false, follow: false },
};

export default function PairPage() {
  return <PairPageClient />;
}
