import type { Metadata } from "next";
import { pageMetadataTitle } from "@/lib/document-title";
import { ProfilesSwitchPageClient } from "./client";

export const metadata: Metadata = {
  title: pageMetadataTitle("Switch profile"),
};

export default function ProfilesSwitchPage() {
  return <ProfilesSwitchPageClient />;
}
