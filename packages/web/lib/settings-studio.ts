export const SETTINGS_STUDIO_TABS = [
  {
    id: "libraries",
    label: "Libraries",
    description: "Media folders, custom decks, and the titles available across your server.",
  },
  {
    id: "playback",
    label: "Playback",
    description: "Encoding, downloads, active sessions, and background analysis.",
  },
  {
    id: "connections",
    label: "Connections",
    description: "Metadata and subtitle services, Plex imports, and reverse proxy access.",
  },
  {
    id: "system",
    label: "System",
    description: "Updates, password protection, and the health of your MEDIA! server.",
  },
] as const;

export type SettingsStudioTabId = (typeof SETTINGS_STUDIO_TABS)[number]["id"];

export const SETTINGS_STUDIO_SECTIONS = [
  { id: "media-libraries", label: "Media Libraries", tab: "libraries" },
  { id: "library-decks", label: "Library Decks", tab: "libraries" },
  { id: "video-encoding", label: "Video encoding", tab: "playback" },
  { id: "missing-download-aliases", label: "Missing download aliases", tab: "playback" },
  { id: "device-downloads", label: "Downloads on this device", tab: "playback" },
  { id: "background-jobs", label: "Background jobs", tab: "playback" },
  { id: "playback-sessions", label: "Playback sessions", tab: "playback" },
  { id: "api-keys", label: "API keys", tab: "connections" },
  { id: "import-from-plex", label: "Import from Plex", tab: "connections" },
  { id: "reverse-proxy", label: "Reverse proxy", tab: "connections" },
  { id: "updates", label: "Updates", tab: "system" },
  { id: "password", label: "Password", tab: "system" },
  { id: "system-status", label: "System status", tab: "system" },
] as const satisfies ReadonlyArray<{
  id: string;
  label: string;
  tab: SettingsStudioTabId;
}>;

export type SettingsStudioSectionId = (typeof SETTINGS_STUDIO_SECTIONS)[number]["id"];

export function settingsStudioSectionIndex(sectionId: string) {
  return SETTINGS_STUDIO_SECTIONS.findIndex((section) => section.id === sectionId);
}

export function settingsStudioSection(sectionId: string) {
  return SETTINGS_STUDIO_SECTIONS.find((section) => section.id === sectionId) ?? null;
}

export function isSettingsStudioTabId(value: string): value is SettingsStudioTabId {
  return SETTINGS_STUDIO_TABS.some((tab) => tab.id === value);
}

export function settingsStudioTabForPath(pathname: string): SettingsStudioTabId | null {
  const segments = pathname.replace(/\/+$/, "").split("/").filter(Boolean);
  if (segments.length < 2 || segments.at(-2) !== "settings") return null;
  const candidate = segments.at(-1) ?? "";
  return isSettingsStudioTabId(candidate) ? candidate : null;
}

export function settingsStudioTabPath(tab: SettingsStudioTabId): string {
  return `/settings/${tab}/`;
}

export function settingsStudioTabForHash(hash: string): SettingsStudioTabId | null {
  const normalized = hash.replace(/^#/, "");
  return SETTINGS_STUDIO_SECTIONS.find((section) => section.id === normalized)?.tab ?? null;
}
