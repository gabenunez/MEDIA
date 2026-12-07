import type { Metadata } from "next";
import { pageMetadataTitle } from "@/lib/document-title";
import { SettingsPageClient } from "./page-client";

export const metadata: Metadata = {
  title: pageMetadataTitle("Settings"),
};

export default function SettingsPage() {
  return <SettingsPageClient />;
}
