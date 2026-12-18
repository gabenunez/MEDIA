"use client";

import dynamic from "next/dynamic";
import { SettingsCardsSkeleton } from "@/lib/route-loading";
import { TvSettingsView } from "@/components/tv/views/settings-view";
import { useTvMode } from "@/lib/tv-mode";

const SettingsClient = dynamic(
  () => import("./settings-client").then((mod) => mod.SettingsClient),
  {
    loading: () => <SettingsCardsSkeleton />,
  },
);

export function SettingsPageClient() {
  const isTv = useTvMode();
  if (isTv) return <TvSettingsView />;
  return <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-8"><SettingsClient /></div>;
}
