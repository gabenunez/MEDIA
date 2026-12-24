import type { Metadata } from "next";
import { pageMetadataTitle } from "@/lib/document-title";
import { SettingsPageClient } from "../page-client";

export const metadata: Metadata = {
  title: pageMetadataTitle("Playback settings"),
};

export default function SettingsPlaybackPage() {
  return <SettingsPageClient initialTab="playback" />;
}
