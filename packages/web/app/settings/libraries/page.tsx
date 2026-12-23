import type { Metadata } from "next";
import { pageMetadataTitle } from "@/lib/document-title";
import { SettingsPageClient } from "../page-client";

export const metadata: Metadata = {
  title: pageMetadataTitle("Libraries settings"),
};

export default function SettingsLibrariesPage() {
  return <SettingsPageClient initialTab="libraries" />;
}
