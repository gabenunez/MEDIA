"use client";

import { useEffect, useSyncExternalStore } from "react";
import { withBasePath } from "@/lib/base-path";
import { isTvClient } from "@/lib/tv-mode-detect";
import { shouldRegisterServiceWorker } from "@/lib/pwa";
import {
  CLIENT_VERSION_POLL_MS,
  CLIENT_VERSION_RELOAD_GUARD_KEY,
  shouldReloadForServerVersion,
  versionReloadGuardAllows,
  versionReloadGuardValue,
} from "@/lib/client-version-refresh";

const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? "dev";

function subscribe() {
  return () => {};
}

export function PwaRegister() {
  const isTv = useSyncExternalStore(subscribe, isTvClient, () => false);
  const enabled = useSyncExternalStore(
    subscribe,
    () => shouldRegisterServiceWorker() && !isTv,
    () => false,
  );

  useEffect(() => {
    if (!enabled) return;
    const hadController = Boolean(navigator.serviceWorker.controller);
    let refreshing = false;
    const handleControllerChange = () => {
      if (!hadController || refreshing) return;
      refreshing = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", handleControllerChange);

    const scriptUrl = withBasePath(`/sw.js?v=${encodeURIComponent(APP_VERSION)}`);
    const scope = withBasePath("/");
    void navigator.serviceWorker
      .register(scriptUrl, { scope, updateViaCache: "none" })
      .then((registration) => registration.update())
      .catch((err) => {
        console.warn("Service worker registration failed", err);
      });

    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", handleControllerChange);
    };
  }, [enabled]);

  useEffect(() => {
    if (!isTv || APP_VERSION === "dev") return;
    let cancelled = false;
    const checkServerVersion = async () => {
      if (cancelled || document.visibilityState === "hidden") return;
      // A server release must not restart the app mid-playback or dismiss an
      // open transport/menu layer. The next check applies it after the viewer leaves.
      if (
        document.documentElement.hasAttribute("data-native-video") ||
        document.querySelector("[data-tv-watch-menu]")
      ) {
        return;
      }
      try {
        const response = await fetch(withBasePath("/api/health"), {
          cache: "no-store",
          credentials: "omit",
        });
        if (!response.ok) return;
        const payload = (await response.json()) as { version?: unknown };
        if (!shouldReloadForServerVersion(APP_VERSION, payload.version)) return;
        const serverVersion = String(payload.version);
        let previous: string | null = null;
        try {
          previous = window.sessionStorage.getItem(CLIENT_VERSION_RELOAD_GUARD_KEY);
        } catch {
          // Storage can be unavailable in locked-down WebViews.
        }
        if (!versionReloadGuardAllows(previous, serverVersion)) return;
        try {
          window.sessionStorage.setItem(
            CLIENT_VERSION_RELOAD_GUARD_KEY,
            versionReloadGuardValue(serverVersion),
          );
        } catch {
          // The reload still applies without a guard entry.
        }
        window.location.reload();
      } catch {
        // Offline and restarting servers are handled by the normal connection UI.
      }
    };

    void checkServerVersion();
    const timer = window.setInterval(() => void checkServerVersion(), CLIENT_VERSION_POLL_MS);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void checkServerVersion();
    };
    const onPageShow = () => void checkServerVersion();
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [isTv]);

  return null;
}
