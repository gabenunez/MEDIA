"use client";

import { useEffect, type ReactNode } from "react";
import { ProfileChooser } from "@/components/profile-chooser";
import { useProfiles } from "@/components/profile-provider";
import { markTvBootContentReady } from "@/lib/tv-boot-ready";
import { AppLoadingScreen } from "@/lib/route-loading";

function ProfileGateError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="fixed inset-0 z-[200] grid place-items-center bg-background px-4">
      <div className="max-w-sm rounded-2xl bg-card p-6 text-center shadow-2xl ring-1 ring-border/70">
        <h1 className="text-lg font-bold">Profiles unavailable</h1>
        <p className="mt-2 text-sm text-muted-foreground">{message}</p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 inline-flex h-10 items-center rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground"
        >
          Try again
        </button>
      </div>
    </div>
  );
}

export function ProfileGatedContent({ children }: { children: ReactNode }) {
  const { profiles, selected, loading, error, refresh } = useProfiles();

  useEffect(() => {
    if (error) markTvBootContentReady();
  }, [error]);

  if (loading) {
    return <AppLoadingScreen label="Loading profiles" />;
  }
  if (error) {
    return <ProfileGateError message={error} onRetry={() => void refresh()} />;
  }
  if (profiles.length > 1 && !selected) {
    return <ProfileChooser mode="gate" />;
  }

  return <>{children}</>;
}
