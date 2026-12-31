"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUpCircle, Sparkles, X } from "lucide-react";
import { api, type HomeData } from "@/lib/api";
import { HOME_CACHE_INVALIDATED_EVENT } from "@/lib/api-cache";
import { withBasePath } from "@/lib/base-path";
import { useUpdateStatus } from "@/components/update-status-provider";
import { useProfiles } from "@/components/profile-provider";
import { isServerOwner } from "@/lib/profile-owner";
import { routes } from "@/lib/routes";
import { cn } from "@/lib/utils";

const tmdbTaskDismissedKey = `media:tmdb-tip-dismissed:${withBasePath("/")}`;

function readDismissedTask(key: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function hasCatalogContent(home: HomeData | null): boolean {
  return Boolean(
    home &&
      (home.continueWatching.length > 0 ||
        home.recentlyAdded.length > 0 ||
        home.favorites.length > 0),
  );
}

export function AppNotifications() {
  const pathname = usePathname();
  const { status, loading, openModal } = useUpdateStatus();
  const { currentProfile } = useProfiles();
  const isOwner = isServerOwner(currentProfile);
  const [home, setHome] = useState<HomeData | null>(null);
  const [tmdbDismissed, setTmdbDismissed] = useState(false);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const applyHome = useCallback((next: HomeData) => {
    setHome((previous) => {
      if (
        previous &&
        previous.tmdbConfigured === next.tmdbConfigured &&
        hasCatalogContent(previous) === hasCatalogContent(next)
      ) {
        return previous;
      }
      return next;
    });
  }, []);

  const loadHome = useCallback(() => {
    let cancelled = false;
    void api.getHome()
      .then((next) => {
        if (!cancelled) applyHome(next);
      })
      .catch(() => {
        // Keep the last known task state through transient API failures.
      });
    return () => {
      cancelled = true;
    };
  }, [applyHome]);

  useLayoutEffect(() => {
    setTmdbDismissed(readDismissedTask(tmdbTaskDismissedKey));
  }, []);

  useEffect(() => loadHome(), [loadHome]);

  useEffect(() => {
    const refresh = () => {
      void api.getHome().then(applyHome).catch(() => {});
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener(HOME_CACHE_INVALIDATED_EVENT, refresh);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener(HOME_CACHE_INVALIDATED_EVENT, refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [applyHome]);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const showUpdateTask = Boolean(
    isOwner && !loading && status?.updateAvailable && !status.updateInProgress,
  );
  const showTmdbTask = Boolean(
    hasCatalogContent(home) &&
      home?.tmdbConfigured === false &&
      !tmdbDismissed,
  );
  const taskCount = Number(showUpdateTask) + Number(showTmdbTask);

  useEffect(() => {
    if (taskCount === 0 && open) setOpen(false);
  }, [open, taskCount]);

  if (taskCount === 0) return null;

  const dismissTmdbTask = () => {
    setTmdbDismissed(true);
    try {
      window.localStorage.setItem(tmdbTaskDismissedKey, "1");
    } catch {
      // The task still stays hidden for the current page visit.
    }
    if (!showUpdateTask) setOpen(false);
  };

  const updateLabel = status?.updateSupported ? "Update now" : "View update";
  const updateDescription = status?.updateSupported
    ? "Install it while MEDIA! stays online."
    : "Open the update options for this install.";

  return (
    <div ref={containerRef} className="relative min-h-9">
      <button
        type="button"
        data-app-notifications-trigger=""
        aria-label={`Up next: ${taskCount} active ${taskCount === 1 ? "task" : "tasks"}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="app-notifications-panel"
        onClick={() => setOpen((current) => !current)}
        className={cn(
          "flex h-9 items-center gap-1.5 rounded-full bg-card px-2.5 text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
          open ? "bg-muted/80 text-foreground" : "hover:bg-muted/60 hover:text-foreground",
        )}
      >
        <span
          aria-hidden="true"
          className="block size-2.5 rounded-full bg-accent shadow-[0_0_0_3px_hsl(var(--accent)/0.12),0_0_12px_hsl(var(--accent)/0.58)]"
        />
        <span className="text-[11px] font-bold leading-none tabular-nums">{taskCount}</span>
      </button>

      {open ? (
        <section
          id="app-notifications-panel"
          data-app-notifications-panel=""
          role="dialog"
          aria-label="Up next"
          className="app-notifications-panel absolute right-0 top-[calc(100%+14px)] z-[70] w-[392px] max-w-[calc(100vw-1.75rem)] rounded-[24px] border border-white/10 p-0 pb-3 text-foreground shadow-[0_30px_96px_rgba(0,0,0,0.66),inset_0_1px_0_rgba(255,255,255,0.04)] backdrop-blur-xl"
          style={{
            background: "linear-gradient(180deg, rgba(15,29,31,0.988), rgba(8,17,19,0.992))",
          }}
        >
          <div className="flex items-center justify-between px-5 pb-3 pt-4">
            <div className="flex items-center gap-2 text-[13px] font-bold tracking-[0.01em]">
              <span
                aria-hidden="true"
                className="size-1.5 rounded-full bg-accent shadow-[0_0_8px_hsl(var(--accent)/0.7)]"
              />
              Up next
            </div>
            <span className="text-[10px] font-semibold text-muted-foreground">
              {taskCount} {taskCount === 1 ? "item" : "items"}
            </span>
          </div>

          <div className="space-y-2.5 px-3">
            {showUpdateTask ? (
              <article
                data-notification-task="update"
                className="relative overflow-hidden rounded-[17px] px-[15px] pb-[14px] pt-[15px]"
                style={{
                  background:
                    "radial-gradient(circle at 88% 18%, hsl(var(--primary) / 0.19), transparent 34%), linear-gradient(142deg, rgba(22,64,68,0.92), rgba(11,28,31,0.96) 68%)",
                  boxShadow: "inset 0 0 0 1px hsl(var(--primary) / 0.16)",
                }}
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -right-[18px] -top-[18px] size-[108px] rounded-full border border-white/10"
                >
                  <span className="absolute inset-[18px] rounded-full border border-white/10" />
                  <span className="absolute inset-[40px] rounded-full bg-primary/65 shadow-[0_0_22px_hsl(var(--primary)/0.3)]" />
                </div>
                <div className="relative flex items-center gap-1.5 text-[9px] font-extrabold uppercase tracking-[0.11em] text-primary">
                  <ArrowUpCircle className="size-3" aria-hidden="true" />
                  Update{status?.latestVersion ? ` · v${status.latestVersion}` : ""}
                </div>
                <div className="relative mt-2 text-[15px] font-bold tracking-[-0.02em]">
                  A new version is ready
                </div>
                <p className="relative mt-1 max-w-[265px] text-[11.5px] leading-[1.45] text-muted-foreground">
                  {updateDescription}
                </p>
                <div className="relative mt-3 flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      openModal();
                    }}
                    className="inline-flex h-[31px] items-center justify-center rounded-[10px] bg-primary px-3 text-[11px] font-bold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                  >
                    {updateLabel}
                  </button>
                  {status?.releaseUrl ? (
                    <a
                      href={status.releaseUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-[31px] items-center justify-center rounded-[10px] bg-white/[0.055] px-3 text-[10.5px] font-semibold text-foreground transition-colors hover:bg-white/10"
                    >
                      Release notes
                    </a>
                  ) : null}
                </div>
              </article>
            ) : null}

            {showTmdbTask ? (
              <article
                data-notification-task="tmdb"
                className="relative overflow-hidden rounded-[17px] px-[15px] pb-[14px] pt-[15px]"
                style={{
                  background:
                    "radial-gradient(circle at 86% 20%, rgba(225,141,75,0.19), transparent 33%), linear-gradient(142deg, rgba(82,48,28,0.86), rgba(34,23,17,0.95) 72%)",
                  boxShadow: "inset 0 0 0 1px rgba(232,154,88,0.13)",
                }}
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -right-[18px] -top-[18px] size-[108px] rounded-full border border-white/10"
                >
                  <span className="absolute inset-[18px] rounded-full border border-white/10" />
                  <span className="absolute inset-[40px] rounded-full bg-accent shadow-[0_0_20px_hsl(var(--accent)/0.24)]" />
                </div>
                <div className="relative flex items-center gap-1.5 text-[9px] font-extrabold uppercase tracking-[0.11em] text-[#f0bd8a]">
                  <Sparkles className="size-3" aria-hidden="true" />
                  Setup
                </div>
                <div className="relative mt-2 text-[15px] font-bold tracking-[-0.02em]">
                  Make your library look its best
                </div>
                <p className="relative mt-1 max-w-[265px] text-[11.5px] leading-[1.45] text-white/60">
                  Add a TMDB key for posters, descriptions, and ratings.
                </p>
                <div className="relative mt-3 flex items-center gap-2.5 pr-7">
                  <Link
                    href={routes.apiKeys()}
                    onClick={() => setOpen(false)}
                    className="text-[11px] font-bold text-[#f1c08e] hover:underline hover:underline-offset-2"
                  >
                    Open API key settings →
                  </Link>
                </div>
                <button
                  type="button"
                  aria-label="Dismiss TMDB key task"
                  onClick={dismissTmdbTask}
                  className="absolute bottom-2.5 right-2.5 inline-flex size-7 items-center justify-center rounded-lg text-white/55 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30"
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              </article>
            ) : null}
          </div>
        </section>
      ) : null}
    </div>
  );
}
