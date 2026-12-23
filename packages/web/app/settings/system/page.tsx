import type { Metadata } from "next";
import { pageMetadataTitle } from "@/lib/document-title";
import { SettingsPageClient } from "../page-client";

export const metadata: Metadata = {
  title: pageMetadataTitle("System settings"),
};

export default function SettingsSystemPage() {
  return <SettingsPageClient initialTab="system" />;
}
