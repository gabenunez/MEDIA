import type { WatchType } from "@media-app/shared";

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
  downloads: () => "/downloads/",
  browse: () => "/browse/",
  settings: () => "/settings/",
  watch: (type: WatchType, fileId: number, mediaId?: number) => {
    const path = `/watch/${type}/${fileId}/`;
    return mediaId ? `${path}?media=${mediaId}` : path;
  },
  watchFromStart: (type: WatchType, fileId: number, mediaId?: number) => {
    const path = `/watch/${type}/${fileId}/`;
    const params = new URLSearchParams({ fromStart: "1" });
    if (mediaId) params.set("media", String(mediaId));
    return `${path}?${params.toString()}`;
  },
};
