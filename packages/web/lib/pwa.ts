const AUTH_CACHE_KEY = "media:auth-status";

export function cacheAuthStatus(status: {
  required: boolean;
  authenticated: boolean;
}): void {
  try {
    localStorage.setItem(AUTH_CACHE_KEY, JSON.stringify(status));
  } catch {
    // quota / private mode
  }
}

export function readCachedAuthStatus(): {
  required: boolean;
  authenticated: boolean;
} | null {
  try {
    const raw = localStorage.getItem(AUTH_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      required?: boolean;
      authenticated?: boolean;
    };
    return {
      required: Boolean(parsed.required),
      authenticated: Boolean(parsed.authenticated),
    };
  } catch {
    return null;
  }
}

export function shouldRegisterServiceWorker(): boolean {
  if (typeof window === "undefined") return false;
  if (!("serviceWorker" in navigator)) return false;
  return true;
}
