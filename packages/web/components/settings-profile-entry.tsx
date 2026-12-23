"use client";

import Link from "next/link";
import { ChevronRight, Users } from "lucide-react";
import { useProfiles } from "@/components/profile-provider";
import { routes } from "@/lib/routes";

export function SettingsProfileEntry() {
  const { profiles } = useProfiles();
  const configured = profiles.length > 0;

  return (
    <Link
      href={routes.profiles()}
      className="group flex min-h-16 items-center gap-3 rounded-2xl bg-card/82 px-4 py-3 shadow-[0_18px_46px_rgba(0,0,0,0.16)] transition-colors hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
    >
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
        <Users className="h-4 w-4" aria-hidden="true" />
      </span>
      <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
        <span className="text-[15px] font-semibold">Profiles</span>
        {!configured ? (
          <span className="text-[11px] text-muted-foreground">Not set up</span>
        ) : null}
      </span>
      <span className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-muted/75 px-3 text-xs font-semibold text-foreground transition-colors group-hover:bg-muted">
        <span className="hidden sm:inline">{configured ? "Edit profile" : "Set up profiles"}</span>
        <span className="sm:hidden">{configured ? "Edit" : "Set up"}</span>
        <ChevronRight className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
      </span>
    </Link>
  );
}
