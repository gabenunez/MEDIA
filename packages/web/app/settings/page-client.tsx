"use client";

import dynamic from "next/dynamic";
import { TvInfoPage } from "@/components/tv/tv-page-header";
import { useTvMode } from "@/lib/tv-mode";

const SettingsClient = dynamic(
  () => import("./settings-client").then((mod) => mod.SettingsClient),
  {
    loading: () => (
      <div className="flex min-h-[40vh] items-center justify-center">
        <div className="h-9 w-9 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    ),
  },
);

export function SettingsPageClient() {
  const isTv = useTvMode();
  if (isTv) {
    return (
      <TvInfoPage title="Settings" browse>
        <p>Manage libraries and server settings by opening MEDIA! in a browser on your phone or computer.</p>
        <p className="text-muted-foreground">To connect to another server, press Menu on your remote and choose Sign out.</p>
      </TvInfoPage>
    );
  }
  return <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-8"><SettingsClient /></div>;
}
