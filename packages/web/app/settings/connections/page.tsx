import type { Metadata } from "next";
import { pageMetadataTitle } from "@/lib/document-title";
import { SettingsPageClient } from "../page-client";

export const metadata: Metadata = {
  title: pageMetadataTitle("Connections settings"),
};

export default function SettingsConnectionsPage() {
  return <SettingsPageClient initialTab="connections" />;
}
