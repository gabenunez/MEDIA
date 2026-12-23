"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { Lock, Users } from "lucide-react";
import { SettingsCardsSkeleton } from "@/lib/route-loading";
import { TvSettingsView } from "@/components/tv/views/settings-view";
import { useTvMode } from "@/lib/tv-mode";
import { useProfiles } from "@/components/profile-provider";
import { ProfileAvatar } from "@/components/profile-avatar";
import { useMarkTvBootReadyWhen } from "@/components/tv/tv-boot-ready";
import { routes } from "@/lib/routes";
import type { SettingsStudioTabId } from "@/lib/settings-studio";

const SettingsClient = dynamic(
  () => import("./settings-client").then((mod) => mod.SettingsClient),
  {
    loading: () => <SettingsCardsSkeleton />,
  },
);

function ChildSettingsLock() {
  const { currentProfile } = useProfiles();
  const isTv = useTvMode();
  useMarkTvBootReadyWhen(Boolean(currentProfile));

  return (
    <div className={isTv ? "tv-ui px-[var(--tv-page-gutter)] py-10" : "mx-auto max-w-4xl px-4 py-10 sm:px-6"}>
      <div className="mx-auto max-w-lg rounded-2xl bg-card/85 p-6 text-center shadow-[0_18px_46px_rgba(0,0,0,0.18)] ring-1 ring-border/60 sm:p-8">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-primary/10 text-primary">
          <Lock className="h-5 w-5" aria-hidden="true" />
        </div>
        <h1 className="mt-4 text-2xl font-bold tracking-[-0.03em]">Adult settings are locked</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Settings and profile controls are only available from an adult profile. Switch profiles to continue.
        </p>
        {currentProfile ? (
          <div className="mt-5 flex items-center justify-center gap-3 rounded-2xl bg-muted/30 px-4 py-3 text-left">
            <ProfileAvatar
              name={currentProfile.name}
              color={currentProfile.avatarColor}
              src={currentProfile.avatarPath}
              className="h-10 w-10 text-lg"
            />
            <div>
              <p className="text-sm font-semibold">{currentProfile.name}</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Kids profile · {currentProfile.movieRatingLimit} / {currentProfile.tvRatingLimit}
              </p>
            </div>
          </div>
        ) : null}
        <Link
          href={routes.profilesSwitch()}
          data-tv-item={isTv ? "" : undefined}
          tabIndex={isTv ? 0 : undefined}
          className={`mt-5 inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground ${
            isTv ? "tv-focus-button" : ""
          }`}
        >
          <Users className="h-4 w-4" aria-hidden="true" />
          Switch to an adult profile
        </Link>
      </div>
    </div>
  );
}

export function SettingsPageClient({ initialTab = "libraries" }: { initialTab?: SettingsStudioTabId }) {
  const isTv = useTvMode();
  const { currentProfile } = useProfiles();
  if (currentProfile?.isChild) return <ChildSettingsLock />;
  if (isTv) return <TvSettingsView />;
  return <div className="mx-auto max-w-[72rem] px-4 py-6 sm:px-6 sm:py-8"><SettingsClient initialTab={initialTab} /></div>;
}
