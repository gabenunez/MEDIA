export const PROFILE_SWITCHED_EVENT = "media:profile-switched";

export function announceProfileSwitched(profileId: number): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(PROFILE_SWITCHED_EVENT, { detail: { profileId } }),
  );
}
