"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ChevronRight,
  Film,
  LibraryBig,
  Loader2,
  LogOut,
  RefreshCw,
  Settings,
  Tv,
} from "lucide-react";
import { hardwareAccelerationLabel } from "@media-app/shared";
import type { AppSettings, SettingsLibrary } from "@/lib/api";
import { api } from "@/lib/api";
import { useAuth } from "@/components/auth-gate";
import { useScanStatus } from "@/components/scan-status-provider";
import { TvFocusButton, TvFocusLink } from "@/components/tv/tv-focus-link";
import { TvPageHeader, TvPageShell, tvPageMeta } from "@/components/tv/tv-page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { getAndroidTvAccountAction } from "@/lib/android-bridge";
import { routes } from "@/lib/routes";
import {
  scanActivityShortLabel,
  scanDetailLabel,
  scanPercent,
  scanStatusLabel,
  scanSubjectActivity,
} from "@/lib/scan-activity";
import { focusTvItem } from "@/lib/tv-focus";
import { useDocumentTitle } from "@/lib/use-document-title";
import { countLabel, titleCountLabel } from "@/lib/pluralize";

function formatLastScanned(value?: string | null): string {
  if (!value) return "Never scanned";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Never scanned";
  return `Last scanned ${new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date)}`;
}

function libraryTypeLabel(library: SettingsLibrary): string {
  return library.type === "movies" ? "Movies" : "TV Shows";
}

function TvSettingsRowsSkeleton() {
  return (
    <div className="tv-settings-stack" role="status" aria-label="Loading library settings">
      <div className="tv-settings-scan-hero" aria-hidden="true">
        <span className="tv-settings-scan-copy">
          <Skeleton className="h-3 w-24 rounded-lg" />
          <Skeleton className="mt-2 h-5 w-52 rounded-lg" />
          <Skeleton className="mt-2 h-4 w-72 max-w-full rounded-lg" />
        </span>
        <Skeleton className="h-11 w-28 rounded-xl" />
      </div>
      <div className="tv-settings-library-grid" aria-hidden="true">
        {[0, 1, 2, 3].map((item) => (
          <div key={item} className="tv-settings-library-card is-skeleton">
            <span className="tv-library-card-head">
              <Skeleton className="h-9 w-9 rounded-xl" />
              <span className="tv-library-card-copy">
                <Skeleton className="h-4 w-32 rounded-lg" />
                <Skeleton className="mt-2 h-3 w-44 max-w-full rounded-lg" />
              </span>
            </span>
            <Skeleton className="h-3 w-56 max-w-full rounded-lg" />
          </div>
        ))}
      </div>
      <div className="tv-settings-utility-row" aria-hidden="true">
        <Skeleton className="h-10 w-36 rounded-xl" />
        <Skeleton className="h-10 w-36 rounded-xl" />
      </div>
    </div>
  );
}

export function TvSettingsView() {
  useDocumentTitle("Settings");
  const { status, activeScan, refresh: refreshStatus } = useScanStatus();
  const { required, authenticated, logout } = useAuth();
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [starting, setStarting] = useState<Record<number, boolean>>({});
  const [bulkStarting, setBulkStarting] = useState(false);
  const [scanErrors, setScanErrors] = useState<Record<number, string | undefined>>({});
  const [openAccountMenu, setOpenAccountMenu] = useState<(() => void) | undefined>();
  const contentRef = useRef<HTMLDivElement>(null);
  const retryRef = useRef<HTMLButtonElement>(null);
  const focusedInitial = useRef(false);
  const previousScanCount = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    setOpenAccountMenu(() => getAndroidTvAccountAction());
    return () => { mounted.current = false; };
  }, []);

  const loadSettings = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setLoadError(null);
    }
    try {
      const next = await api.getSettings();
      if (!mounted.current) return;
      setSettings(next);
      setLoadError(null);
    } catch (err) {
      if (!silent && mounted.current) {
        setSettings(null);
        setLoadError(err instanceof Error ? err.message : "Could not load libraries.");
      }
    } finally {
      if (!silent && mounted.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const scans = status?.activeScans ?? (activeScan ? [activeScan] : []);
  const scanCount = scans.length;

  useEffect(() => {
    if (previousScanCount.current > 0 && scanCount === 0) {
      void loadSettings(true);
    }
    previousScanCount.current = scanCount;
  }, [loadSettings, scanCount]);

  useEffect(() => {
    if (!bulkStarting && Object.keys(starting).length === 0) return;
    const timer = window.setTimeout(() => {
      setBulkStarting(false);
      setStarting({});
    }, 2_500);
    return () => window.clearTimeout(timer);
  }, [bulkStarting, starting]);

  useEffect(() => {
    if (loading || focusedInitial.current) return;
    focusedInitial.current = true;
    const frame = requestAnimationFrame(() => {
      const target = contentRef.current?.querySelector<HTMLElement>("[data-tv-item]") ??
        retryRef.current;
      if (target) focusTvItem(target);
    });
    return () => cancelAnimationFrame(frame);
  }, [loading]);

  const libraries = (settings?.libraries ?? []).map((library) => {
    const live = status?.libraries.find((entry) => entry.id === library.id);
    return {
      ...library,
      itemCount: live?.itemCount ?? library.itemCount ?? 0,
      lastScannedAt: live?.lastScannedAt ?? library.lastScannedAt ?? null,
    };
  });
  const totalTitles = libraries.reduce((total, library) => total + (library.itemCount ?? 0), 0);
  const scanningAll = bulkStarting || Object.values(starting).some(Boolean);
  const averageProgress = scans.length > 0
    ? Math.round(scans.reduce((total, scan) => total + scan.progress, 0) / scans.length)
    : 0;

  const beginScans = async (ids: number[], bulk = false) => {
    const activeIds = new Set(scans.map((scan) => scan.libraryId));
    const validIds = ids.filter((id) => {
      const library = libraries.find((entry) => entry.id === id);
      return Boolean(library?.pathExists) && !activeIds.has(id) && !starting[id];
    });
    if (validIds.length === 0) return;

    setScanErrors((current) => {
      const next = { ...current };
      for (const id of validIds) delete next[id];
      return next;
    });
    if (bulk) setBulkStarting(true);
    else {
      setStarting((current) => {
        const next = { ...current };
        for (const id of validIds) next[id] = true;
        return next;
      });
    }

    const results = await Promise.allSettled(validIds.map(async (id) => {
      await api.scanLibrary(id);
      return id;
    }));
    if (!mounted.current) return;
    const failedIds: number[] = [];
    results.forEach((result, index) => {
      if (result.status === "rejected") failedIds.push(validIds[index]);
    });
    if (failedIds.length > 0) {
      setScanErrors((current) => {
        const next = { ...current };
        for (const id of failedIds) next[id] = "Could not start the scan. Try again.";
        return next;
      });
      setStarting((current) => {
        const next = { ...current };
        for (const id of failedIds) delete next[id];
        return next;
      });
      if (failedIds.length === validIds.length) setBulkStarting(false);
    }

    await refreshStatus();
    window.setTimeout(() => {
      if (!mounted.current) return;
      void refreshStatus();
      void loadSettings(true);
    }, 750);
  };

  const hasReadableLibrary = libraries.some((library) => library.pathExists);
  const startingTargets = libraries.filter((library) => (
    library.pathExists && (bulkStarting || starting[library.id])
  ));
  const singleStartingLibrary = startingTargets.length === 1 ? startingTargets[0] : null;
  const scanBusy = scanCount > 0 || scanningAll;
  const scanAllDisabled = !hasReadableLibrary || scanBusy;
  const scanAllLabel = scanCount > 0
    ? scanSubjectActivity(
        scans[0].phase,
        scans.length === 1 ? scans[0].libraryName : `${scans.length} libraries`,
      )
    : scanningAll
      ? singleStartingLibrary
        ? `Starting ${singleStartingLibrary.name} scan`
        : "Starting library scans"
      : !hasReadableLibrary
        ? "Scan unavailable"
        : libraries.length === 1
          ? `Scan ${libraries[0].name}`
          : "Scan all libraries";
  const scanAllDetail = scanCount > 0
    ? scans.length === 1
      ? scans[0].message
        ? `${scans[0].message} · ${scanPercent(scans[0].progress)}%`
        : scanStatusLabel(scans[0])
      : `${averageProgress}% overall · ${countLabel(scans.length, "scan")} in progress`
    : scanningAll
      ? singleStartingLibrary
        ? `Preparing ${singleStartingLibrary.name} for scanning…`
        : "Preparing libraries for scanning…"
      : !hasReadableLibrary
        ? "Add a readable library folder before scanning."
        : libraries.length === 1
          ? `Check ${libraries[0].name} for new movies and files`
          : `Check ${libraries.length} libraries for new movies and TV files`;
  const scanAllProgress = scanCount > 0 ? averageProgress : null;
  const scanAllCta = scanCount > 0
    ? scanActivityShortLabel(scans[0].phase)
    : scanningAll
      ? "Starting"
      : libraries.length === 1
        ? "Scan"
        : "Scan all";
  const showSignOut = required && authenticated && !openAccountMenu;
  const encodingLabel = settings
    ? settings.hardwareAcceleration.active === "none"
      ? "CPU encoding"
      : `${hardwareAccelerationLabel(settings.hardwareAcceleration.active)} encoding`
    : null;

  return (
    <TvPageShell className="tv-library-settings-page">
      <TvPageHeader
        title="Settings"
        hideScanStatus
        subtitle={settings
          ? tvPageMeta([
              `${libraries.length} ${libraries.length === 1 ? "library" : "libraries"}`,
              titleCountLabel(totalTitles),
              ...(encodingLabel ? [encodingLabel] : []),
            ])
          : "Library updates"}
      />

      {loading ? (
        <TvSettingsRowsSkeleton />
      ) : loadError ? (
        <div
          data-tv-row=""
          data-tv-content-row=""
          data-tv-wrap-nav=""
          data-tv-whole-row=""
          className="tv-settings-error"
        >
          <AlertTriangle aria-hidden="true" />
          <span role="status">{loadError}</span>
          <TvFocusButton
            ref={retryRef}
            className="tv-settings-retry"
            onClick={() => void loadSettings()}
          >
            <span>Try again</span>
            <ChevronRight aria-hidden="true" />
          </TvFocusButton>
        </div>
      ) : (
        <div ref={contentRef} className="tv-settings-stack">
          {libraries.length > 0 ? (
            <section
              data-tv-row=""
              data-tv-content-row=""
              data-tv-wrap-nav=""
              data-tv-whole-row=""
              className="tv-settings-scan-hero"
              aria-labelledby="tv-settings-scan-title"
            >
              <div className="tv-settings-scan-copy">
                <p className="tv-settings-kicker">Library updates</p>
                <h2 id="tv-settings-scan-title" className="tv-settings-scan-title">{scanAllLabel}</h2>
                <p className="tv-settings-scan-detail">{scanAllDetail}</p>
                {scanAllProgress !== null ? (
                  <span className="tv-settings-scan-progress" aria-hidden="true">
                    <span style={{ width: `${Math.min(100, Math.max(0, scanAllProgress))}%` }} />
                  </span>
                ) : null}
              </div>
              <TvFocusButton
                data-tv-scan-all=""
                aria-disabled={scanAllDisabled || undefined}
                aria-label={`${scanAllLabel}. ${scanAllDetail}`}
                onClick={() => { if (!scanAllDisabled) void beginScans(libraries.map((lib) => lib.id), true); }}
                className="tv-settings-scan-action bg-primary"
              >
                {scanCount > 0 || scanningAll ? (
                  <Loader2 className="motion-safe:animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw aria-hidden="true" />
                )}
                <span>{scanAllCta}</span>
              </TvFocusButton>
            </section>
          ) : null}

          {libraries.length > 0 ? (
            <div
              data-tv-row=""
              data-tv-content-row=""
              data-tv-grid=""
              className="tv-settings-library-grid"
            >
              {libraries.map((library) => {
                const scan = scans.find((entry) => entry.libraryId === library.id);
                const scanSubject = scan
                  ? scanSubjectActivity(scan.phase, library.name)
                  : null;
                const scanShort = scan
                  ? scanActivityShortLabel(scan.phase)
                  : null;
                const unavailable = !library.pathExists;
                const isStarting = !unavailable && (bulkStarting || Boolean(starting[library.id]));
                const isScanning = Boolean(scan) || isStarting;
                const error = scanErrors[library.id];
                const progress = scan ? Math.min(100, Math.max(0, scan.progress)) : null;
                const result = !isScanning && !unavailable && library.scanResult?.message
                  ? library.scanResult
                  : null;
                const statusText = unavailable
                  ? "Folder unavailable — update it from a browser"
                  : scan
                    ? scanDetailLabel(scan)
                    : isStarting
                      ? "Starting scan…"
                      : error
                        ? error
                        : result
                          ? result.message
                          : formatLastScanned(library.lastScannedAt);
                const statusClass = unavailable || error || result?.status === "failed"
                  ? "tv-library-card-status is-warning"
                  : scan || isStarting || result
                    ? "tv-library-card-status is-active"
                    : "tv-library-card-status";
                const meta = `${libraryTypeLabel(library)} · ${titleCountLabel(library.itemCount ?? 0)}`;
                const ariaLabel = isScanning
                  ? `${scanSubject ?? `Starting scan for ${library.name}`}. ${statusText}`
                  : unavailable
                    ? `${library.name} library folder is unavailable`
                    : `Scan ${library.name}. ${meta}. ${statusText}`;

                return (
                  <TvFocusButton
                    key={library.id}
                    variant="card"
                    data-tv-library-id={library.id}
                    aria-disabled={isScanning || unavailable || undefined}
                    aria-label={ariaLabel}
                    onClick={() => {
                      if (!isScanning && !unavailable) void beginScans([library.id]);
                    }}
                    className="tv-settings-library-card"
                  >
                    <span className="tv-library-card-head">
                      <span className="tv-library-card-icon" aria-hidden="true">
                        {unavailable ? (
                          <AlertTriangle />
                        ) : library.type === "movies" ? (
                          <Film />
                        ) : (
                          <Tv />
                        )}
                      </span>
                      <span className="tv-library-card-copy">
                        <span className="tv-library-card-title">{library.name}</span>
                        <span className="tv-library-card-meta">{meta}</span>
                      </span>
                      <span className="tv-library-card-cta" aria-hidden="true">
                        {isScanning ? (
                          <Loader2 className="motion-safe:animate-spin" />
                        ) : (
                          <RefreshCw />
                        )}
                        {isScanning ? (scan ? scanShort : "Starting") : "Scan"}
                      </span>
                    </span>
                    <span className={statusClass}>{statusText}</span>
                    {progress !== null ? (
                      <span className="tv-library-card-progress" aria-hidden="true">
                        <span style={{ width: `${progress}%` }} />
                      </span>
                    ) : null}
                  </TvFocusButton>
                );
              })}
            </div>
          ) : (
            <div className="tv-settings-empty">
              <LibraryBig aria-hidden="true" />
              <span>
                <strong>No libraries configured</strong>
                <span>Add a movie or TV folder from MEDIA! in a browser.</span>
              </span>
            </div>
          )}

          <nav
            aria-label="Settings shortcuts"
            data-tv-row=""
            data-tv-content-row=""
            data-tv-wrap-nav=""
            data-tv-whole-row=""
            className="tv-settings-utility-row"
          >
            {openAccountMenu ? (
              <TvFocusButton
                onClick={openAccountMenu}
                className="tv-settings-utility-button"
              >
                <Settings aria-hidden="true" />
                <span>Server settings</span>
              </TvFocusButton>
            ) : null}

            {showSignOut ? (
              <TvFocusButton
                onClick={() => void logout()}
                className="tv-settings-utility-button"
              >
                <LogOut aria-hidden="true" />
                <span>Sign out</span>
              </TvFocusButton>
            ) : null}

            <TvFocusLink
              href={routes.browse()}
              className="tv-settings-utility-button"
            >
              <LibraryBig aria-hidden="true" />
              <span>Browse library</span>
            </TvFocusLink>
          </nav>
        </div>
      )}
    </TvPageShell>
  );
}
