"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useBrowserPathname } from "@/lib/use-browser-pathname";
import type { ReactNode } from "react";
import { Home, Heart, LibraryBig, LogOut, Search, Settings } from "lucide-react";
import { useAuth } from "@/components/auth-gate";
import { MediaBang } from "@/components/media-icon";
import { TvSpatialNav } from "@/components/tv/tv-spatial-nav";
import { tvNavItemClassName, TvFocusButton } from "@/components/tv/tv-focus-link";
import {
  getAndroidTvAccountAction,
  nativeTvPlayerAvailable,
  raiseNativeWebOverlay,
  stopNativePlayback,
} from "@/lib/android-bridge";
import { prefetchCatalogHref } from "@/lib/prefetch-artwork";
import { routes } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { closeTvSideNav, dismissTvSideNav } from "@/lib/tv-side-nav";
import { resetTvScrollPosition } from "@/lib/tv-focus";
import { installTvWholeRows } from "@/lib/tv-whole-rows";
import { installTvNativeNavigation } from "@/lib/tv-navigation";
import {
  installTvRemoteBackBridge,
  installTvWatchReentryGuard,
} from "@/lib/tv-back";

function TvNavButton({
  href,
  label,
  active,
  children,
}: {
  href: string;
  label: string;
  active: boolean;
  children: ReactNode;
}) {
  const router = useRouter();
  return (
    <Link
      href={href}
      data-tv-item=""
      tabIndex={0}
      aria-current={active ? "page" : undefined}
      prefetch={false}
      onClick={(event) => {
        if (event.currentTarget.href === window.location.href) {
          event.preventDefault();
          dismissTvSideNav();
        }
      }}
      onFocus={() => {
        prefetchCatalogHref(href);
        router.prefetch(href);
      }}
      {...(active ? { "data-tv-nav-active": "" as const } : {})}
      className={tvNavItemClassName}
    >
      {children}
      <span>{label}</span>
    </Link>
  );
}

function TvLogoutButton({ onLogout }: { onLogout: () => void }) {
  return (
    <TvFocusButton
      variant="nav"
      onClick={onLogout}
    >
      <LogOut aria-hidden="true" />
      <span>Sign out</span>
    </TvFocusButton>
  );
}

export function TvShell({ children }: { children: React.ReactNode }) {
  const pathname = useBrowserPathname();
  const router = useRouter();
  const wasOnWatchRef = useRef(false);
  const mainRef = useRef<HTMLElement>(null);
  const [openAccountMenu, setOpenAccountMenu] = useState<(() => void) | undefined>();
  const { required, authenticated, logout } = useAuth();
  const onWatch = pathname.startsWith("/watch");
  const homeActive = pathname === "/" || pathname === "";
  const favoritesActive = pathname.startsWith("/favorites");
  const searchActive = pathname.startsWith("/search");
  const libraryActive = /^\/(?:browse|library|deck)(?:\/|$)/.test(pathname);
  const showLogout = required && authenticated;

  useEffect(() => {
    setOpenAccountMenu(() => getAndroidTvAccountAction());
  }, []);

  useLayoutEffect(() => {
    closeTvSideNav();
    if (mainRef.current) resetTvScrollPosition(mainRef.current);
  }, [pathname]);

  useLayoutEffect(() => {
    const main = mainRef.current;
    if (main) return installTvWholeRows(main);
  }, [onWatch]);

  useEffect(() => {
    closeTvSideNav();
    const uninstallBack = installTvRemoteBackBridge((href) => router.replace(href));
    const uninstallNativeNavigation = installTvNativeNavigation(router);
    // Catalog Back must never reopen a leftover /watch history entry.
    const uninstallWatchGuard = installTvWatchReentryGuard({
      replace: (href) => router.replace(href),
    });
    return () => {
      uninstallBack();
      uninstallNativeNavigation();
      uninstallWatchGuard();
    };
  }, [router]);

  useEffect(() => {
    if (homeActive) return;
    prefetchCatalogHref(routes.home());
    router.prefetch(routes.home());
  }, [router, homeActive]);

  useEffect(() => {
    // Set before watch-view mounts so loading.tsx / CSS can cover the rail
    // without waiting for the player client bundle.
    if (onWatch) {
      document.documentElement.setAttribute("data-tv-watch-active", "true");
    } else {
      document.documentElement.removeAttribute("data-tv-watch-active");
    }

    if (wasOnWatchRef.current && !onWatch) {
      if (nativeTvPlayerAvailable()) {
        // Cover the native surface first, then unbind immediately so the last
        // title is not still attached when the next play starts.
        document.documentElement.removeAttribute("data-native-video");
        raiseNativeWebOverlay();
        stopNativePlayback();
      }
      const video = document.querySelector("video");
      if (video) {
        video.pause();
        video.removeAttribute("src");
        video.load();
      }
    }
    wasOnWatchRef.current = onWatch;
    if (onWatch) closeTvSideNav();
  }, [onWatch]);

  const handleLogout = () => {
    void logout();
  };

  return (
    <TvSpatialNav>
      <div className="tv-ui relative flex h-screen max-h-screen overflow-hidden">
        {/*
          Overlay rail: hidden until Left has nowhere else to go. Keep it mounted
          on /watch so catalog → player does not remount the nav tree.
        */}
        <aside
          data-tv-rail=""
          className={cn("flex flex-col", onWatch && "pointer-events-none")}
          inert
          aria-hidden={onWatch || undefined}
        >
          <div className="tv-rail-brand" aria-hidden="true">MEDIA<MediaBang /></div>
          <nav data-tv-row="" data-tv-nav-row="" data-tv-vertical="" aria-label="TV navigation">
            <TvNavButton href={routes.home()} label="Home" active={homeActive}>
              <Home aria-hidden="true" />
            </TvNavButton>
            <TvNavButton href={routes.search()} label="Search" active={searchActive}>
              <Search aria-hidden="true" />
            </TvNavButton>
            <TvNavButton href={routes.browse()} label="Library" active={libraryActive}>
              <LibraryBig aria-hidden="true" />
            </TvNavButton>
            <TvNavButton href={routes.favorites()} label="Favorites" active={favoritesActive}>
              <Heart aria-hidden="true" />
            </TvNavButton>
            {/* Keep mounted so unlock doesn't reshuffle nav focus targets. */}
            {openAccountMenu ? (
              <TvFocusButton variant="nav" onClick={openAccountMenu} aria-label="Server settings">
                <Settings aria-hidden="true" />
                <span>Settings</span>
              </TvFocusButton>
            ) : required ? (
              <div className={showLogout ? undefined : "hidden"} aria-hidden={showLogout ? undefined : true}>
                <TvLogoutButton onLogout={handleLogout} />
              </div>
            ) : null}
          </nav>
        </aside>

        <main
          ref={mainRef}
          data-tv-scroll-viewport={onWatch ? undefined : ""}
          className="relative min-w-0 flex-1 overflow-y-auto bg-background"
        >
          {children}
        </main>
      </div>
    </TvSpatialNav>
  );
}
