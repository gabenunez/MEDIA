import type { Metadata } from "next";
import { pageMetadataTitle } from "@/lib/document-title";
import { ProfilesPageClient } from "./client";

export const metadata: Metadata = {
  title: pageMetadataTitle("Profiles"),
};

export default function ProfilesPage() {
  return <ProfilesPageClient />;
}
