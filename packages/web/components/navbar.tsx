"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ChevronDown, Download, Film, Heart, Home, Lock, Settings, ShieldCheck, Tv, Users } from "lucide-react";
import { ProfileAvatar } from "@/components/profile-avatar";
import { useProfiles } from "@/components/profile-provider";
import { MediaIcon, MediaWordmark } from "@/components/media-icon";
import { mainNavGroupClassName, NavTab } from "@/components/nav-tabs";
import { SearchPopover } from "@/components/search-popover";
import { UpdateAvailableButton } from "@/components/update-available-button";
import { AppNotifications } from "@/components/app-notifications";
import { isNavActive } from "@/lib/nav-utils";
import { prefetchCatalogHref, prefetchTvRoute } from "@/lib/prefetch-artwork";
import { routes } from "@/lib/routes";
import { useOfflineDownloadsSupported } from "@/lib/use-mobile-client";

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const supportsOfflineDownloads = useOfflineDownloadsSupported();
  const { profiles, currentProfile } = useProfiles();
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const homeActive = isNavActive(pathname, "/");

  useEffect(() => {
    setProfileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!profileMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!profileMenuRef.current?.contains(event.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setProfileMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [profileMenuOpen]);

  // Home JSON and artwork, warmed while the user is anywhere else — including
  // watch, where this bar is hidden but still mounted.
  useEffect(() => {
    if (homeActive) return;
    const run = () => prefetchTvRoute(router, routes.home());
    const idle =
      typeof window.requestIdleCallback === "function"
        ? window.requestIdleCallback
        : (cb: IdleRequestCallback) => window.setTimeout(() => cb({} as IdleDeadline), 1);
    const cancel =
      typeof window.cancelIdleCallback === "function"
        ? window.cancelIdleCallback
        : window.clearTimeout;
    const handle = idle(run, { timeout: 1000 });
    return () => cancel(handle as number);
  }, [homeActive, router]);

  if (pathname.startsWith("/watch")) {
    return null;
  }

  const downloadsActive = isNavActive(pathname, "/downloads");
  const favoritesActive = isNavActive(pathname, "/favorites");
  const settingsActive = isNavActive(pathname, "/settings");

  return (
    <header className="sticky top-0 z-50 border-b border-border/60 bg-background">
      <div className="web-page-container web-page-gutter flex h-16 items-center gap-3 sm:h-[4.5rem] sm:gap-4">
        <Link
          href={routes.home()}
          aria-label="MEDIA! home"
          onMouseEnter={() => prefetchCatalogHref(routes.home())}
          onPointerDown={() => prefetchCatalogHref(routes.home())}
          className="group flex h-10 shrink-0 items-center justify-center rounded-lg outline-none ring-primary/40 focus-visible:ring-2"
        >
          <MediaWordmark className="hidden text-[1.7rem] sm:inline-block lg:text-[1.85rem]" />
          <MediaIcon background={false} className="h-11 w-auto sm:hidden" />
        </Link>

        <div className="hidden min-w-0 flex-1 md:block md:max-w-md lg:max-w-xl">
          <SearchPopover variant="bar" />
        </div>

        <div className="ml-auto flex min-h-9 items-center gap-2 sm:gap-2.5">
          <SearchPopover variant="icon" className="hidden sm:block md:hidden" />

          <nav aria-label="Main" className={mainNavGroupClassName}>
            <NavTab href={routes.home()} icon={Home} label="Home" active={homeActive} compact />
            {supportsOfflineDownloads ? (
              <NavTab
                href={routes.downloads()}
                icon={Download}
                label="Downloads"
                active={downloadsActive}
                compact
              />
            ) : null}
            <NavTab
              href={routes.favorites()}
              icon={Heart}
              label="Favorites"
              active={favoritesActive}
              compact
            />
            <NavTab
              href={routes.settingsTab("libraries")}
              icon={Settings}
              label="Settings"
              active={settingsActive}
              compact
            />
          </nav>

          <div className="min-h-9">
            <UpdateAvailableButton />
          </div>

          <AppNotifications />

          {currentProfile ? (
            <div ref={profileMenuRef} className="relative">
              <button
                type="button"
                aria-label={`${currentProfile.name} profile menu`}
                aria-haspopup="menu"
                aria-expanded={profileMenuOpen}
                onClick={() => setProfileMenuOpen((open) => !open)}
                className={`flex h-10 items-center gap-2 rounded-xl px-1.5 pr-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${
                  profileMenuOpen ? "bg-muted/80 text-foreground" : "bg-card text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                }`}
              >
                <ProfileAvatar
                  name={currentProfile.name}
                  color={currentProfile.avatarColor}
                  src={currentProfile.avatarPath}
                  className="h-7 w-7 text-xs"
                />
                <span className="hidden max-w-24 truncate lg:inline">{currentProfile.name}</span>
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              </button>

              {profileMenuOpen ? (
                <div
                  role="menu"
                  className="absolute right-0 top-[calc(100%+10px)] z-[70] w-72 rounded-2xl bg-card p-3 shadow-[0_24px_62px_rgba(0,0,0,0.5)] ring-1 ring-border/80"
                >
                  <div className="flex items-center gap-3 px-1 pb-3">
                    <ProfileAvatar
                      name={currentProfile.name}
                      color={currentProfile.avatarColor}
                      src={currentProfile.avatarPath}
                      className="h-11 w-11 text-lg"
                    />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-bold">{currentProfile.name}</div>
                      <div className="mt-0.5 text-[11px] text-muted-foreground">
                        {currentProfile.isChild
                          ? "Kids profile"
                          : currentProfile.id === 1
                            ? "Owner"
                            : "Adult profile"}
                      </div>
                      {currentProfile.isChild ? (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          <span className="rounded-md bg-primary/10 px-1.5 py-0.5 text-[9px] font-semibold text-primary">
                            Movies up to {currentProfile.movieRatingLimit}
                          </span>
                          <span className="rounded-md bg-primary/10 px-1.5 py-0.5 text-[9px] font-semibold text-primary">
                            TV up to {currentProfile.tvRatingLimit}
                          </span>
                        </div>
                      ) : null}
                    </div>
                  </div>
                  <div className="h-px bg-border/60" />
                  <Link
                    href={routes.profilesSwitch()}
                    role="menuitem"
                    className="mt-1.5 flex h-10 items-center gap-2.5 rounded-xl px-2.5 text-xs font-semibold text-foreground transition-colors hover:bg-muted/60"
                  >
                    <Users className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    Switch profile
                    <span className="ml-auto text-[10px] font-medium text-muted-foreground">
                      {profiles.length} {profiles.length === 1 ? "profile" : "profiles"}
                    </span>
                  </Link>
                  {currentProfile.isChild ? (
                    <Link
                      href={routes.profilesSwitch()}
                      role="menuitem"
                      className="flex h-10 items-center gap-2.5 rounded-xl px-2.5 text-xs font-semibold text-foreground transition-colors hover:bg-muted/60"
                    >
                      <Lock className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                      Adult controls
                      <span className="ml-auto text-[10px] font-medium text-muted-foreground">
                        Switch to an adult
                      </span>
                    </Link>
                  ) : (
                    <Link
                      href={routes.profiles()}
                      role="menuitem"
                      className="flex h-10 items-center gap-2.5 rounded-xl px-2.5 text-xs font-semibold text-foreground transition-colors hover:bg-muted/60"
                    >
                      <ShieldCheck className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                      Manage profiles
                    </Link>
                  )}
                  {currentProfile.isChild ? (
                    <p className="px-2.5 pb-1 pt-2 text-[10px] leading-relaxed text-muted-foreground">
                      Switching to an adult profile requires its PIN when one is set.
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      <div className="web-page-container web-page-gutter border-t border-border/40 pb-3 pt-2 sm:hidden">
        <SearchPopover variant="bar" />
      </div>
    </header>
  );
}

export function LibraryIcon({ type }: { type: "movies" | "tv" }) {
  return type === "movies" ? (
    <Film className="h-5 w-5" />
  ) : (
    <Tv className="h-5 w-5" />
  );
}
