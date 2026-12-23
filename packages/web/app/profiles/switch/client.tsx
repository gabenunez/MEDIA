"use client";

import { ProfileChooser } from "@/components/profile-chooser";
import { useTvMode } from "@/lib/tv-mode";

export function ProfilesSwitchPageClient() {
  const isTv = useTvMode();
  return <ProfileChooser mode="page" insideTvShell={isTv} />;
}
