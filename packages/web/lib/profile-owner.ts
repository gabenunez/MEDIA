export const SERVER_OWNER_PROFILE_ID = 1;

export function isServerOwner(profile: { id: number } | null | undefined): boolean {
  return profile?.id === SERVER_OWNER_PROFILE_ID;
}
