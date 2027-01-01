"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import {
  CheckCircle2,
  ChevronDown,
  Cpu,
  Database,
  Folder,
  Globe,
  History,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Play,
  Search,
  SlidersHorizontal,
  XCircle,
} from "lucide-react";
import {
  HARDWARE_ACCELERATION_OPTIONS,
  hardwareAccelerationLabel,
  type HardwareAccelerationBackend,
} from "@media-app/shared";
import { api, type AppSettings, type PlexImportPreview } from "@/lib/api";
import { useAuth } from "@/components/auth-gate";
import { useProfiles } from "@/components/profile-provider";
import { isServerOwner } from "@/lib/profile-owner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiKeysSettings } from "@/components/api-keys-settings";
import { LibraryManager } from "@/components/library-manager";
import { DeckManager } from "@/components/deck-manager";
import { UpdateManager } from "@/components/update-manager";
import { SettingsSection } from "@/components/settings-shell";
import { AliasManager } from "@/components/alias-manager";
import { PlaybackActivitySettings } from "@/components/playback-activity-settings";
import { BackgroundJobsSettings } from "@/components/background-jobs-settings";
import { ThemeMusicSettingsPanel } from "@/components/theme-music-settings-panel";
import { SettingsProfileEntry } from "@/components/settings-profile-entry";
import { useDocumentTitle } from "@/lib/use-document-title";
import { useBrowserPathname } from "@/lib/use-browser-pathname";
import { startVisibilityAwarePolling } from "@/lib/visibility-poll";
import { withBasePath } from "@/lib/base-path";
import { routes } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { countLabel } from "@/lib/pluralize";
import {
  SETTINGS_STUDIO_SECTIONS,
  SETTINGS_STUDIO_TABS,
  settingsStudioSection,
  settingsStudioTabForHash,
  settingsStudioTabForPath,
  type SettingsStudioTabId,
} from "@/lib/settings-studio";

const SETTINGS_STUDIO_ICONS = {
  libraries: Folder,
  playback: Play,
  connections: KeyRound,
  system: SlidersHorizontal,
} as const;

const SETTINGS_LIBRARY_POLL_MS = 5_000;
const SETTINGS_IDLE_POLL_MS = 30_000;

export function settingsPollDelayMs(activeTab: SettingsStudioTabId): number {
  return activeTab === "libraries" ? SETTINGS_LIBRARY_POLL_MS : SETTINGS_IDLE_POLL_MS;
}

export function SettingsClient({
  initialTab = "libraries",
}: {
  initialTab?: SettingsStudioTabId;
}) {
  const { logout, refresh: refreshAuth } = useAuth();
  const { currentProfile } = useProfiles();
  const isOwner = isServerOwner(currentProfile);
  const browserPathname = useBrowserPathname();
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState<string | null>(null);
  const [plexPreview, setPlexPreview] = useState<PlexImportPreview | null>(null);
  const [plexPath, setPlexPath] = useState("");
  const [plexOverwrite, setPlexOverwrite] = useState(false);
  const [plexLoading, setPlexLoading] = useState(false);
  const [plexImporting, setPlexImporting] = useState(false);
  const [plexMessage, setPlexMessage] = useState<string | null>(null);
  const [publicPrefix, setPublicPrefix] = useState("");
  const [savingPrefix, setSavingPrefix] = useState(false);
  const [prefixMessage, setPrefixMessage] = useState<string | null>(null);
  const [hardwareAcceleration, setHardwareAcceleration] =
    useState<HardwareAccelerationBackend>("auto");
  const [hardwareDevice, setHardwareDevice] = useState("");
  const [savingHardware, setSavingHardware] = useState(false);
  const [hardwareMessage, setHardwareMessage] = useState<string | null>(null);
  const hardwareDirty = useRef(false);
  const plexPreviewRequested = useRef(false);
  const [activeStudioTab, setActiveStudioTab] = useState<SettingsStudioTabId>(initialTab);
  const [pendingStudioJump, setPendingStudioJump] = useState<string | null>(null);
  const visibleSettingsSections = isOwner
    ? SETTINGS_STUDIO_SECTIONS
    : SETTINGS_STUDIO_SECTIONS.filter((section) => section.id !== "updates");

  const loadSettings = useCallback(async (options?: { silent?: boolean }) => {
    if (!options?.silent) {
      setLoading(true);
    }
    try {
      const data = await api.getSettings();
      setSettings(data);
      setPublicPrefix(data.publicPrefix ?? "");
      if (!hardwareDirty.current) {
        setHardwareAcceleration(data.hardwareAcceleration?.requested ?? "auto");
        setHardwareDevice(
          data.hardwareAcceleration?.requested === "vaapi"
            ? data.hardwareAcceleration?.device ?? ""
            : "",
        );
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  useEffect(() => startVisibilityAwarePolling({
    poll: () => loadSettings({ silent: true }),
    nextDelayMs: () => settingsPollDelayMs(activeStudioTab),
    immediate: false,
  }), [activeStudioTab, loadSettings]);

  useEffect(() => {
    setActiveStudioTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    const syncStudioFromLocation = () => {
      const hash = window.location.hash;
      const sectionId = hash.replace(/^#/, "");
      const section = settingsStudioSection(sectionId);
      const accessibleSection = section && (isOwner || section.id !== "updates")
        ? section
        : null;
      const nextTab =
        settingsStudioTabForHash(hash) ??
        settingsStudioTabForPath(browserPathname) ??
        initialTab;
      setActiveStudioTab(nextTab);
      const canonicalPath = accessibleSection
        ? routes.settingsSection(accessibleSection.id)
        : routes.settingsTab(nextTab);
      const canonicalUrl = withBasePath(canonicalPath);
      if (`${window.location.pathname}${window.location.hash}` !== canonicalUrl) {
        window.history.replaceState(window.history.state, "", canonicalUrl);
      }
      setPendingStudioJump(accessibleSection ? accessibleSection.id : null);
    };
    syncStudioFromLocation();
    window.addEventListener("hashchange", syncStudioFromLocation);
    return () => window.removeEventListener("hashchange", syncStudioFromLocation);
  }, [browserPathname, initialTab, isOwner]);

  useEffect(() => {
    if (!pendingStudioJump) return;
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(pendingStudioJump);
      if (!target) return;
      if (typeof target.scrollIntoView === "function") {
        target.scrollIntoView({
          block: "start",
          behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
            ? "auto"
            : "smooth",
        });
      }
      if (target instanceof HTMLElement) target.focus({ preventScroll: true });
      setPendingStudioJump(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [activeStudioTab, pendingStudioJump]);

  const loadPlexPreview = useCallback(async (path?: string) => {
    setPlexLoading(true);
    setPlexMessage(null);
    try {
      const preview = await api.previewPlexImport(path);
      setPlexPreview(preview);
      if (preview.dbPath && !path) {
        setPlexPath(preview.dbPath);
      }
    } catch (err) {
      setPlexMessage(err instanceof Error ? err.message : "Failed to detect Plex");
      setPlexPreview(null);
    } finally {
      setPlexLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeStudioTab !== "connections" || plexPreviewRequested.current) return;
    plexPreviewRequested.current = true;
    void loadPlexPreview();
  }, [activeStudioTab, loadPlexPreview]);

  const handleImportPlex = async () => {
    setPlexImporting(true);
    setPlexMessage(null);
    try {
      const result = await api.importPlexWatchProgress({
        plexDbPath: plexPath.trim() || undefined,
        overwrite: plexOverwrite,
      });
      const parts = [
        `${result.imported} imported`,
        result.updated > 0 ? `${result.updated} updated` : null,
        result.skipped > 0 ? `${result.skipped} skipped` : null,
        result.unmatched > 0 ? `${result.unmatched} unmatched` : null,
      ].filter(Boolean);
      setPlexMessage(`Import complete: ${parts.join(", ")}.`);
      await loadPlexPreview(plexPath.trim() || undefined);
    } catch (err) {
      setPlexMessage(err instanceof Error ? err.message : "Import failed");
    } finally {
      setPlexImporting(false);
    }
  };

  const handleSavePublicPrefix = async () => {
    setSavingPrefix(true);
    setPrefixMessage(null);
    try {
      const result = await api.updateServerSettings({ public_prefix: publicPrefix });
      const normalizedPrefix = publicPrefix.trim().replace(/^\/+|\/+$/g, "");
      const nextPath = normalizedPrefix ? `/${normalizedPrefix}/` : "/";
      setPrefixMessage(
        result.rebuild
          ? `Prefix saved. MEDIA! is rebuilding and promoting without downtime. Continue at ${nextPath} shortly.`
          : "Prefix saved. MEDIA! is promoting the new runtime without downtime.",
      );
    } catch (err) {
      setPrefixMessage(err instanceof Error ? err.message : "Failed to save prefix");
    } finally {
      setSavingPrefix(false);
    }
  };

  const handleSavePassword = async () => {
    setSavingPassword(true);
    setPasswordMessage(null);

    if (password !== confirmPassword) {
      setPasswordMessage("Passwords do not match");
      setSavingPassword(false);
      return;
    }

    try {
      const result = await api.updatePassword({
        password,
        currentPassword: settings?.passwordConfigured ? currentPassword : undefined,
      });
      setPassword("");
      setConfirmPassword("");
      setCurrentPassword("");
      setPasswordMessage(
        result.passwordConfigured
          ? "Password saved. You'll need it to access MEDIA!."
          : "Password removed.",
      );
      await refreshAuth();
      await loadSettings();
    } catch (err) {
      setPasswordMessage(err instanceof Error ? err.message : "Failed to save password");
    } finally {
      setSavingPassword(false);
    }
  };

  const handleSaveHardwareAcceleration = async () => {
    setSavingHardware(true);
    setHardwareMessage(null);
    try {
      const result = await api.updateTranscodingSettings({
        hardware_acceleration: hardwareAcceleration,
        hardware_device: hardwareAcceleration === "vaapi" ? hardwareDevice.trim() : "",
      });
      hardwareDirty.current = false;
      setSettings((current) =>
        current
          ? { ...current, hardwareAcceleration: result.hardwareAcceleration }
          : current,
      );
      setHardwareMessage(
        result.hardwareAcceleration.active === "none"
          ? result.hardwareAcceleration.reason ?? "Using CPU encoding."
          : `${hardwareAccelerationLabel(result.hardwareAcceleration.active)} encoding enabled with ${result.hardwareAcceleration.encoder}.`,
      );
    } catch (err) {
      setHardwareMessage(err instanceof Error ? err.message : "Failed to save encoding settings");
    } finally {
      setSavingHardware(false);
    }
  };

  const handleRemovePassword = async () => {
    setSavingPassword(true);
    setPasswordMessage(null);
    try {
      await api.updatePassword({
        currentPassword,
        remove: true,
      });
      setCurrentPassword("");
      setPasswordMessage("Password removed.");
      await refreshAuth();
      await loadSettings();
    } catch (err) {
      setPasswordMessage(err instanceof Error ? err.message : "Failed to remove password");
    } finally {
      setSavingPassword(false);
    }
  };

  const handleLogout = async () => {
    await logout();
  };

  const initialLoad = loading && !settings;
  const hardwareReport = settings?.hardwareAcceleration;
  const hardwareRequestedFailed = Boolean(
    hardwareReport &&
      hardwareReport.requested !== "auto" &&
      hardwareReport.requested !== "none" &&
      hardwareReport.active !== hardwareReport.requested,
  );
  const hardwareStatus = hardwareDirty.current
    ? "Unsaved changes"
    : !hardwareReport
      ? "Checking…"
      : hardwareRequestedFailed
        ? "Encoder unavailable"
        : hardwareReport.active === "none"
          ? "CPU · libx264"
          : `${hardwareAccelerationLabel(hardwareReport.active)} · ${hardwareReport.encoder}`;
  const hardwareStatusTone = hardwareDirty.current || hardwareRequestedFailed
    ? "attention"
    : hardwareReport?.active !== "none" ? "positive" : "neutral";
  const ffmpegReady = Boolean(settings?.ffmpegAvailable);
  const plexStatus = plexPreview?.detected
    ? "Database found"
    : initialLoad || plexLoading
      ? "Checking…"
      : "Optional";
  const activeStudioMeta =
    SETTINGS_STUDIO_TABS.find((tab) => tab.id === activeStudioTab) ?? SETTINGS_STUDIO_TABS[0];
  const activeStudioDescription = activeStudioMeta.id === "system" && !isOwner
    ? "Password protection and the health of your MEDIA! server."
    : activeStudioMeta.description;
  useDocumentTitle(`${activeStudioMeta.label} settings`);

  function navigateStudio(path: string) {
    if (typeof window === "undefined") return;
    const target = withBasePath(path);
    if (`${window.location.pathname}${window.location.hash}` !== target) {
      window.history.pushState(window.history.state, "", target);
    }
  }

  function selectStudioTab(tabId: SettingsStudioTabId) {
    setActiveStudioTab(tabId);
    navigateStudio(routes.settingsTab(tabId));
  }

  function jumpToStudioSection(sectionId: string) {
    const section = settingsStudioSection(sectionId);
    if (!section) return;
    setActiveStudioTab(section.tab);
    setPendingStudioJump(section.id);
    navigateStudio(routes.settingsSection(section.id));
  }

  function handleStudioTabKeyDown(
    event: ReactKeyboardEvent<HTMLButtonElement>,
    tabId: SettingsStudioTabId,
  ) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    const currentIndex = SETTINGS_STUDIO_TABS.findIndex((tab) => tab.id === tabId);
    let nextIndex = currentIndex;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % SETTINGS_STUDIO_TABS.length;
    if (event.key === "ArrowLeft") {
      nextIndex = (currentIndex - 1 + SETTINGS_STUDIO_TABS.length) % SETTINGS_STUDIO_TABS.length;
    }
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = SETTINGS_STUDIO_TABS.length - 1;
    event.preventDefault();
    const nextTab = SETTINGS_STUDIO_TABS[nextIndex];
    selectStudioTab(nextTab.id);
    requestAnimationFrame(() => document.getElementById(`settings-tab-${nextTab.id}`)?.focus());
  }

  return (
    <div className="min-w-0 space-y-5" data-settings-studio="" data-settings-tab={activeStudioTab}>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-primary">
            Preferences
          </p>
          <h1 className="mt-1.5 text-3xl font-extrabold tracking-[-0.055em] sm:text-[2.35rem]">
            Settings
          </h1>
        </div>
        <div className="flex items-center justify-end">
          <SettingsProfileEntry />
        </div>
      </header>

      <div className="settings-studio-sticky z-20 flex flex-col gap-2 rounded-2xl bg-card/90 p-1.5 shadow-[0_18px_46px_rgba(0,0,0,0.22)] ring-1 ring-border/50 backdrop-blur-xl md:flex-row md:items-center">
        <nav
          role="tablist"
          aria-label="Settings sections"
          className="grid w-full grid-cols-2 gap-1 md:flex md:min-w-0 md:flex-1 md:items-center md:overflow-x-auto"
        >
          {SETTINGS_STUDIO_TABS.map((tab) => {
            const Icon = SETTINGS_STUDIO_ICONS[tab.id];
            const active = activeStudioTab === tab.id;
            return (
              <button
                key={tab.id}
                id={`settings-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls={`settings-panel-${tab.id}`}
                tabIndex={active ? 0 : -1}
                onClick={() => selectStudioTab(tab.id)}
                onKeyDown={(event) => handleStudioTabKeyDown(event, tab.id)}
                className={cn(
                  "inline-flex h-11 min-w-0 items-center justify-start gap-2 rounded-xl px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 sm:px-3.5 md:h-10 md:shrink-0 md:justify-center",
                  active
                    ? "bg-primary text-primary-foreground shadow-[0_10px_26px_hsl(var(--primary)/0.18)]"
                    : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                )}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {tab.label}
              </button>
            );
          })}
        </nav>
        <label className="relative hidden h-9 w-[205px] shrink-0 items-center md:flex">
          <Search
            className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-muted-foreground"
            aria-hidden="true"
          />
          <select
            aria-label="Jump to setting"
            value=""
            onChange={(event) => {
              const sectionId = event.target.value;
              if (sectionId) jumpToStudioSection(sectionId);
            }}
            className="h-full w-full appearance-none rounded-xl bg-muted/35 py-0 pl-8 pr-8 text-base text-muted-foreground sm:text-xs outline-none transition-colors hover:bg-muted/50 focus:bg-muted/55 focus:ring-2 focus:ring-primary/55"
          >
            <option value="">Jump to setting</option>
            {SETTINGS_STUDIO_TABS.map((tab) => (
              <optgroup key={tab.id} label={tab.label}>
                {visibleSettingsSections.filter((section) => section.tab === tab.id).map((section) => (
                  <option key={section.id} value={section.id}>
                    {section.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <ChevronDown
            className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-muted-foreground"
            aria-hidden="true"
          />
        </label>
      </div>

      <div>
        <h2 className="text-xl font-bold tracking-[-0.035em] sm:text-2xl">
          {activeStudioMeta.label}
        </h2>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          {activeStudioDescription}
        </p>
      </div>

      <section
        id="settings-panel-libraries"
        role="tabpanel"
        aria-labelledby="settings-tab-libraries"
        data-settings-panel="libraries"
        hidden={activeStudioTab !== "libraries"}
      >
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(310px,0.82fr)]">
          <div id="media-libraries" tabIndex={-1} className="min-w-0 settings-studio-jump-target focus:outline-none">
            <Card className="min-h-[10rem]">
              <CardContent className="p-4 sm:p-5">
                {initialLoad ? (
                  <SettingsCardSkeleton lines={4} />
                ) : (
                  <LibraryManager
                    libraries={settings?.libraries ?? []}
                    onChange={() => void loadSettings()}
                  />
                )}
              </CardContent>
            </Card>
          </div>
          <div id="library-decks" tabIndex={-1} className="min-w-0 settings-studio-jump-target focus:outline-none">
            <Card className="min-h-[8rem]">
              <CardContent className="p-4 sm:p-5">
                {initialLoad ? (
                  <SettingsCardSkeleton lines={3} />
                ) : (
                  <DeckManager
                    libraries={settings?.libraries ?? []}
                    decks={settings?.decks ?? []}
                    onChange={() => void loadSettings()}
                  />
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      </section>

      <section
        id="settings-panel-playback"
        role="tabpanel"
        aria-labelledby="settings-tab-playback"
        data-settings-panel="playback"
        hidden={activeStudioTab !== "playback"}
      >
        <div className="space-y-4">
            <div id="video-encoding" tabIndex={-1} className="settings-studio-jump-target focus:outline-none">
              {initialLoad ? (
                <SettingsStudioLoadingCard lines={3} />
              ) : settings ? (
      <SettingsSection
        icon={Cpu}
        title="Video encoding"
        status={hardwareStatus}
        statusTone={hardwareStatusTone}
        description="Hardware encoding speeds up browser and cast transcodes. Compatible input video is always copied without re-encoding, and CPU encoding remains the automatic fallback."
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label
              className="mb-1.5 block text-sm font-medium"
              htmlFor="hardware-acceleration"
            >
              Accelerated encoder
            </label>
            <select
              id="hardware-acceleration"
              value={hardwareAcceleration}
              onChange={(event) => {
                hardwareDirty.current = true;
                setHardwareAcceleration(event.target.value as HardwareAccelerationBackend);
              }}
              className="flex h-11 w-full rounded-xl bg-muted/45 px-3.5 py-2 text-base text-foreground outline-none focus:bg-muted/60 sm:text-sm focus:ring-2 focus:ring-primary/55"
            >
              {HARDWARE_ACCELERATION_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <Button
            onClick={() => void handleSaveHardwareAcceleration()}
            disabled={savingHardware}
          >
            {savingHardware ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Testing...
              </>
            ) : (
              "Save encoding"
            )}
          </Button>
        </div>
        {hardwareAcceleration === "vaapi" && (
          <div className="mt-3">
            <label className="mb-1.5 block text-sm font-medium" htmlFor="hardware-device">
              VAAPI render device
            </label>
            <Input
              id="hardware-device"
              value={hardwareDevice}
              onChange={(event) => {
                hardwareDirty.current = true;
                setHardwareDevice(event.target.value);
              }}
              placeholder="/dev/dri/renderD128"
              autoComplete="off"
              spellCheck={false}
            />
          </div>
        )}
        {settings?.hardwareAcceleration && (
          <div className="mt-3 flex items-start gap-2.5 rounded-xl bg-muted/25 px-3 py-2 text-sm">
            {settings.hardwareAcceleration.active === "none" ? (
              <Cpu className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
            )}
            <div className="min-w-0">
              <p className="font-medium">
                {settings.hardwareAcceleration.active === "none"
                  ? "Using CPU encoding"
                  : `${hardwareAccelerationLabel(settings.hardwareAcceleration.active)} active`}
                <span className="font-normal text-muted-foreground">
                  {" "}· {settings.hardwareAcceleration.encoder}
                </span>
              </p>
              <p className="mt-0.5 text-muted-foreground">
                {settings.hardwareAcceleration.reason
                  ?? (settings.hardwareAcceleration.hevcEncoder
                    ? `H.264 and HEVC hardware encoding available (${settings.hardwareAcceleration.hevcEncoder}).`
                    : "H.264 hardware encoding available.")}
                {settings.hardwareAcceleration.active !== "none" &&
                  settings.hardwareAcceleration.supports4K === true &&
                  " 4K encoders verified."}
                {settings.hardwareAcceleration.active !== "none" &&
                  settings.hardwareAcceleration.supports4K === false &&
                  " 4K transcoding remains disabled."}
              </p>
            </div>
          </div>
        )}
        {hardwareMessage ? (
          <p className="mt-2 text-sm text-muted-foreground">{hardwareMessage}</p>
        ) : null}
      </SettingsSection>
              ) : null}
            </div>
            <div id="theme-music" tabIndex={-1} className="settings-studio-jump-target focus:outline-none">
              {initialLoad ? (
                <SettingsStudioLoadingCard lines={2} />
              ) : settings ? (
                <ThemeMusicSettingsPanel />
              ) : null}
            </div>
            <div id="missing-download-aliases" tabIndex={-1} className="settings-studio-jump-target focus:outline-none">
              <AliasManager
                initialPath={settings?.downloadsDir ?? ""}
                onPathChange={(next) =>
                  setSettings((current) =>
                    current ? { ...current, downloadsDir: next } : current,
                  )
                }
              />
            </div>
            <div id="playback-sessions" tabIndex={-1} className="settings-studio-jump-target focus:outline-none">
              {initialLoad ? (
                <SettingsStudioLoadingCard lines={3} />
              ) : settings ? (
                <PlaybackActivitySettings active={activeStudioTab === "playback"} />
              ) : null}
            </div>
            <div id="background-jobs" tabIndex={-1} className="settings-studio-jump-target focus:outline-none">
              {initialLoad ? (
                <SettingsStudioLoadingCard lines={2} />
              ) : settings ? (
                <BackgroundJobsSettings active={activeStudioTab === "playback"} />
              ) : null}
            </div>
        </div>
      </section>

      <section
        id="settings-panel-connections"
        role="tabpanel"
        aria-labelledby="settings-tab-connections"
        data-settings-panel="connections"
        hidden={activeStudioTab !== "connections"}
      >
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(310px,0.82fr)]">
          <div className="min-w-0 space-y-4">
            <div className="settings-studio-jump-target">
              {initialLoad ? (
                <SettingsStudioLoadingCard lines={4} />
              ) : settings ? (
                <ApiKeysSettings settings={settings} onChange={() => void loadSettings()} />
              ) : null}
            </div>
            <div id="reverse-proxy" tabIndex={-1} className="min-w-0 settings-studio-jump-target focus:outline-none">
              {initialLoad ? (
                <SettingsStudioLoadingCard lines={2} />
              ) : settings ? (
                <SettingsSection
                  icon={Globe}
                  title="Reverse proxy"
                  status={settings.publicPrefix?.trim() || "Direct URL"}
                  statusTone={settings.publicPrefix?.trim() ? "positive" : "neutral"}
                  description={
                    <>
                      Public URL prefix when MEDIA! is served behind Apache or nginx (for example{" "}
                      <code className="text-foreground">/media-app</code>). Leave empty when using the direct
                      port URL.
                    </>
                  }
                >
                  <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
                    <div className="flex-1">
                      <label className="mb-1.5 block text-sm font-medium" htmlFor="public-prefix">
                        Public prefix
                      </label>
                      <Input
                        id="public-prefix"
                        value={publicPrefix}
                        onChange={(event) => setPublicPrefix(event.target.value)}
                        placeholder="/media-app"
                        autoComplete="off"
                        spellCheck={false}
                      />
                    </div>
                    <Button
                      onClick={() => void handleSavePublicPrefix()}
                      disabled={savingPrefix}
                    >
                      {savingPrefix ? (
                        <>
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          Saving...
                        </>
                      ) : (
                        "Save and restart"
                      )}
                    </Button>
                  </div>
                  {prefixMessage ? (
                    <p className="mt-2 text-sm text-muted-foreground">{prefixMessage}</p>
                  ) : null}
                </SettingsSection>
              ) : null}
            </div>
          </div>
          <div id="import-from-plex" tabIndex={-1} className="min-w-0 settings-studio-jump-target focus:outline-none">
            <SettingsSection
              icon={History}
              title="Import from Plex"
              status={plexStatus}
              statusTone={plexPreview?.detected ? "positive" : "neutral"}
              description="Detect a local Plex Media Server library database and copy resume points and watched state into MEDIA!."
            >
              {initialLoad ? (
                <SettingsCardSkeleton lines={4} />
              ) : (
                <div className="space-y-4">
                  <div className="rounded-xl bg-muted/30 px-4 py-3 text-sm text-muted-foreground">
                    {plexPreview?.detected ? (
                      <>
                        <p className="font-medium text-foreground">Plex library database detected</p>
                        <p className="mt-1 break-all font-mono text-xs">{plexPreview.dbPath}</p>
                      </>
                    ) : (
                      <>
                        <p>{plexPreview?.warning ?? "Scanning for Plex…"}</p>
                        {plexPreview?.candidates?.length ? (
                          <details className="mt-2 text-xs">
                            <summary className="cursor-pointer text-foreground/80">
                              Paths checked
                            </summary>
                            <ul className="mt-2 space-y-1 break-all font-mono text-muted-foreground">
                              {plexPreview.candidates.map((candidate) => (
                                <li key={candidate}>{candidate}</li>
                              ))}
                            </ul>
                          </details>
                        ) : null}
                      </>
                    )}
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-medium" htmlFor="plex-db-path">
                      Plex database path
                    </label>
                    <Input
                      id="plex-db-path"
                      value={plexPath}
                      onChange={(e) => setPlexPath(e.target.value)}
                      placeholder="Optional (auto-detect when empty)"
                      className="font-mono text-base sm:text-xs"
                    />
                    <p className="break-words text-xs text-muted-foreground">
                      Usually{" "}
                      <span className="font-mono">
                        …/Plex Media Server/Plug-in Support/Databases/com.plexapp.plugins.library.db
                      </span>
                      . For Docker, mount Plex’s config directory and set <span className="font-mono">PLEX_DB_PATH</span> on the MEDIA! server. Stop Plex before importing.
                    </p>
                  </div>

                  {plexLoading ? (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Checking Plex database…
                    </div>
                  ) : plexPreview?.detected ? (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <StatusRow
                        label="Plex entries"
                        ok
                        okText={`${plexPreview.plexEntries} with play history`}
                        failText=""
                      />
                      <StatusRow
                        label="Can import"
                        ok={plexPreview.matchableEntries > 0}
                        okText={`${plexPreview.matchableEntries} matched in MEDIA!`}
                        failText="No matching files yet. Scan libraries first"
                      />
                      <StatusRow
                        label="Resume points"
                        ok={plexPreview.resumeEntries > 0}
                        okText={`${plexPreview.resumeEntries} in Plex`}
                        failText="None found"
                      />
                      <StatusRow
                        label="MEDIA! library"
                        ok={plexPreview.mediaMovieFiles + plexPreview.mediaEpisodes > 0}
                        okText={`${countLabel(plexPreview.mediaMovieFiles, "movie")} / ${countLabel(plexPreview.mediaEpisodes, "episode")}`}
                        failText="No scanned media yet"
                      />
                    </div>
                  ) : null}

                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={plexOverwrite}
                      onChange={(e) => setPlexOverwrite(e.target.checked)}
                      className="accent-primary"
                    />
                    Overwrite existing MEDIA! progress when Plex is newer or further along
                  </label>

                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={plexLoading}
                      onClick={() => void loadPlexPreview(plexPath.trim() || undefined)}
                    >
                      {plexLoading ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        "Refresh detection"
                      )}
                    </Button>
                    <Button
                      type="button"
                      disabled={
                        plexImporting ||
                        plexLoading ||
                        !plexPreview?.detected ||
                        plexPreview.matchableEntries === 0
                      }
                      onClick={() => void handleImportPlex()}
                    >
                      {plexImporting ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Importing…
                        </>
                      ) : (
                        "Import watch history"
                      )}
                    </Button>
                  </div>

                  {plexPreview?.warning && plexPreview.detected && (
                    <p className="text-xs text-muted-foreground">{plexPreview.warning}</p>
                  )}

                  {plexMessage && (
                    <p className="text-sm text-muted-foreground">{plexMessage}</p>
                  )}
                </div>
              )}
            </SettingsSection>
          </div>
        </div>
      </section>

      <section
        id="settings-panel-system"
        role="tabpanel"
        aria-labelledby="settings-tab-system"
        data-settings-panel="system"
        hidden={activeStudioTab !== "system"}
      >
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1.48fr)_minmax(300px,0.8fr)]">
          <div className="min-w-0 space-y-4">
            {isOwner ? (
              <div id="updates" tabIndex={-1} className="settings-studio-jump-target focus:outline-none">
                {initialLoad ? <SettingsStudioLoadingCard lines={3} /> : <UpdateManager />}
              </div>
            ) : null}
            <div id="password" tabIndex={-1} className="settings-studio-jump-target focus:outline-none">
              <SettingsSection
                icon={Lock}
                title="Password"
                description="Protect MEDIA! with a password. When enabled, all pages and API routes require sign-in."
              >
                  {initialLoad ? (
                    <SettingsCardSkeleton lines={4} />
                  ) : (
                    <>
                    {settings?.passwordConfigured ? (
                      <p className="mb-3 text-sm text-muted-foreground">
                        Status:{" "}
                        <span className="font-medium text-accent">Enabled</span>
                      </p>
                    ) : (
                      <p className="mb-3 text-sm text-muted-foreground">
                        No password set. Open to anyone on this network.
                      </p>
                    )}

                    {settings?.passwordConfigured && (
                      <Input
                        type="password"
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        placeholder="Current password"
                        className="mb-2"
                        autoComplete="current-password"
                      />
                    )}

                    <div className="flex flex-col gap-2 sm:flex-row">
                      <Input
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={settings?.passwordConfigured ? "New password (8+ characters)" : "Password (8+ characters)"}
                        minLength={8}
                        autoComplete="new-password"
                      />
                      <Input
                        type="password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Confirm password"
                        minLength={8}
                        autoComplete="new-password"
                      />
                    </div>

                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        className="h-11 sm:h-9"
                        onClick={handleSavePassword}
                        disabled={
                          savingPassword ||
                          !password.trim() ||
                          !confirmPassword.trim() ||
                          (settings?.passwordConfigured && !currentPassword.trim())
                        }
                      >
                        {savingPassword ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                        {settings?.passwordConfigured ? "Change password" : "Set password"}
                      </Button>

                      {settings?.passwordConfigured && (
                        <>
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-11 sm:h-9"
                            onClick={handleRemovePassword}
                            disabled={savingPassword || !currentPassword.trim()}
                          >
                            Remove password
                          </Button>
                          <Button variant="ghost" size="sm" className="h-11 sm:h-9" onClick={handleLogout}>
                            <LogOut className="mr-2 h-4 w-4" />
                            Sign out
                          </Button>
                        </>
                      )}
                    </div>

                    {passwordMessage && (
                      <p className="mt-2 text-sm text-muted-foreground">{passwordMessage}</p>
                    )}
                    </>
                  )}
              </SettingsSection>
            </div>
          </div>
          <div id="system-status" tabIndex={-1} className="min-w-0 settings-studio-jump-target focus:outline-none">
            {initialLoad ? (
              <SettingsStudioLoadingCard lines={3} />
            ) : settings ? (
              <SettingsSection
                icon={Database}
                title="System status"
                status={ffmpegReady ? "FFmpeg ready" : "FFmpeg missing"}
                statusTone={ffmpegReady ? "positive" : "attention"}
                description="Check FFmpeg and your connected metadata and subtitle services."
              >
                <div className="space-y-1">
                  <StatusRow
                    label="FFmpeg"
                    ok={settings?.ffmpegAvailable ?? false}
                    okText="Available"
                    failText="Not found. Install ffmpeg"
                  />
                  <StatusRow
                    label="TMDB API"
                    ok={settings?.metadata.tmdbConfigured ?? false}
                    okText="Configured"
                    failText="Not configured"
                  />
                  <StatusRow
                    label="Fanart.tv"
                    ok={settings?.metadata.fanartConfigured ?? false}
                    okText="Configured"
                    failText="Not configured"
                  />
                  <StatusRow
                    label="OpenSubtitles"
                    ok={settings?.subtitles.opensubtitlesConfigured ?? false}
                    okText="Configured"
                    failText="Not configured"
                  />
                  <StatusRow
                    label="Wyzie"
                    ok={settings?.subtitles.wyzieConfigured ?? false}
                    okText="Configured"
                    failText="Not configured"
                  />
                </div>
              </SettingsSection>
            ) : null}
          </div>
        </div>
      </section>
    </div>
  );
}

function SettingsStudioLoadingCard({ lines }: { lines: number }) {
  return (
    <Card>
      <CardContent className="p-4 sm:p-5">
        <SettingsCardSkeleton lines={lines} />
      </CardContent>
    </Card>
  );
}

function SettingsCardSkeleton({ lines }: { lines: number }) {
  return (
    <div className="space-y-3">
      <Skeleton className="h-6 w-40" />
      {Array.from({ length: lines }).map((_, index) => (
        <Skeleton key={index} className="h-10 w-full" />
      ))}
    </div>
  );
}

function StatusRow({
  label,
  ok,
  okText,
  failText,
}: {
  label: string;
  ok: boolean;
  okText: string;
  failText: string;
}) {
  return (
    <div className="flex items-center gap-2.5 rounded-xl bg-muted/25 px-3 py-2">
      {ok ? (
        <CheckCircle2 className="h-4 w-4 shrink-0 text-accent" />
      ) : (
        <XCircle className="h-4 w-4 shrink-0 text-red-400" />
      )}
      <div className="min-w-0 text-sm">
        <span className="font-medium">{label}</span>
        <span className="text-muted-foreground"> · {ok ? okText : failText}</span>
      </div>
    </div>
  );
}
