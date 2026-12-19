"use client";

import { useEffect, useSyncExternalStore } from "react";
import { withBasePath } from "@/lib/base-path";
import { isTvClient } from "@/lib/tv-mode-detect";
import { shouldRegisterServiceWorker } from "@/lib/pwa";

const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? "dev";

function subscribe() {
  return () => {};
}

export function PwaRegister() {
  const enabled = useSyncExternalStore(
    subscribe,
    () => shouldRegisterServiceWorker() && !isTvClient(),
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

  return null;
}
