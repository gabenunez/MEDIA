"use client";

import Link from "next/link";
import { ChevronRight, Users } from "lucide-react";
import { useProfiles } from "@/components/profile-provider";
import { routes } from "@/lib/routes";

export function SettingsProfileEntry() {
  const { profiles } = useProfiles();
  const configured = profiles.length > 0;
  const label = configured ? "Profiles" : "Set up profiles";

  return (
    <Link
      href={routes.profiles()}
      aria-label={configured ? "Manage profiles" : "Set up profiles"}
      className="group inline-flex h-9 items-center gap-2 rounded-full bg-muted/45 px-3 text-[11px] font-semibold text-muted-foreground ring-1 ring-border/50 transition-colors hover:bg-muted/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
    >
      <Users className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
      {label}
      <ChevronRight
        className="h-3.5 w-3.5 text-primary transition-transform group-hover:translate-x-0.5"
        aria-hidden="true"
      />
    </Link>
  );
}
