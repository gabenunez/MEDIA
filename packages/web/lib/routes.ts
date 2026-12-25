import type { WatchType } from "@media-app/shared";
import {
  settingsStudioSection,
  settingsStudioTabPath,
  type SettingsStudioSectionId,
  type SettingsStudioTabId,
} from "@/lib/settings-studio";

export const API_KEYS_SECTION_ID = "api-keys";

export const routes = {
  home: () => "/",
  login: () => "/login/",
  search: (query?: string) => query ? `/search/?${new URLSearchParams({ q: query })}` : "/search/",
  library: (id: number) => `/library/${id}/`,
  deck: (id: number) => `/deck/${id}/`,
  media: (id: number) => `/media/${id}/`,
  favorites: (type?: "movie" | "tv") =>
    type ? `/favorites/${type}/` : "/favorites/",
  continueWatching: () => "/continue/",
  recentlyAdded: () => "/recent/",
  watchParty: (id: string) => `/watch/party/${encodeURIComponent(id)}/`,
  profiles: () => "/profiles/",
  profilesSwitch: () => "/profiles/switch/",
  browse: () => "/browse/",
  settings: () => "/settings/",
  settingsTab: (tab: SettingsStudioTabId) => settingsStudioTabPath(tab),
  settingsSection: (section: SettingsStudioSectionId) =>
    `${settingsStudioTabPath(settingsStudioSection(section)?.tab ?? "libraries")}#${section}`,
  apiKeys: () => `/settings/connections/#${API_KEYS_SECTION_ID}`,
  watch: (type: WatchType, fileId: number, mediaId?: number, options?: { startSeconds: number }) => {
    const path = `/watch/${type}/${fileId}/`;
    const params = new URLSearchParams();
    if (mediaId) params.set("media", String(mediaId));
    if (options) params.set("start", String(options.startSeconds));
    const query = params.toString();
    return query ? `${path}?${query}` : path;
  },
  watchFromStart: (type: WatchType, fileId: number, mediaId?: number) => {
    const path = `/watch/${type}/${fileId}/`;
    const params = new URLSearchParams({ fromStart: "1" });
    if (mediaId) params.set("media", String(mediaId));
    return `${path}?${params.toString()}`;
  },
};
