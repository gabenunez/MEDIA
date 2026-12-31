import { PROFILE_COOKIE } from "@media-app/shared";

/** Build the Cookie header for an internal request scoped to one profile. */
export function profileCookieHeader(value?: string | null): string | undefined {
  const profile = value?.trim();
  return profile ? `${PROFILE_COOKIE}=${profile}` : undefined;
}
