"use client";

import Link from "next/link";
import { Lock, Users } from "lucide-react";
import { ProfileChooser } from "@/components/profile-chooser";
import { ProfileAvatar } from "@/components/profile-avatar";
import { ProfileManager } from "@/components/profile-manager";
import { useProfiles } from "@/components/profile-provider";
import { Button } from "@/components/ui/button";
import { routes } from "@/lib/routes";
import { useTvMode } from "@/lib/tv-mode";
import { useDocumentTitle } from "@/lib/use-document-title";

function ProfilesAdultLock() {
  const { currentProfile } = useProfiles();

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <div className="mx-auto max-w-lg rounded-2xl bg-card/85 p-6 text-center shadow-[0_18px_46px_rgba(0,0,0,0.18)] ring-1 ring-border/60 sm:p-8">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-primary/10 text-primary">
          <Lock className="h-5 w-5" aria-hidden="true" />
        </div>
        <h1 className="mt-4 text-2xl font-bold tracking-[-0.03em]">Adult controls are locked</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Profiles can only be managed from an adult profile. Switch profiles to continue.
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
        <Button asChild className="mt-5">
          <Link href={routes.profilesSwitch()}>
            <Users className="h-4 w-4" aria-hidden="true" />
            Switch to an adult profile
          </Link>
        </Button>
      </div>
    </div>
  );
}

function ProfilesManagementPage() {
  useDocumentTitle("Profiles");
  const { profiles, currentProfile } = useProfiles();

  if (currentProfile?.isChild) return <ProfilesAdultLock />;

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-primary">Household</p>
          <h1 className="mt-1 text-2xl font-bold tracking-[-0.03em] sm:text-3xl">Profiles</h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            {profiles.length === 0
              ? "Create the owner profile first, then add adult and child profiles and choose what each can see."
              : "Choose a profile, then decide what it can see. Adult controls stay in an adult profile."}
          </p>
        </div>
        {profiles.length > 0 ? (
          <Button asChild variant="secondary" size="sm">
            <Link href={routes.profilesSwitch()}>
              <Users className="h-4 w-4" aria-hidden="true" />
              Switch profile
            </Link>
          </Button>
        ) : null}
      </header>
      <ProfileManager />
    </div>
  );
}

export function ProfilesPageClient() {
  const isTv = useTvMode();
  if (isTv) {
    return <ProfileChooser mode="page" insideTvShell />;
  }
  return <ProfilesManagementPage />;
}
