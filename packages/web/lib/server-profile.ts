import { cookies } from "next/headers";
import { PROFILE_COOKIE } from "@media-app/shared";

/** Read the selected profile cookie before passing it into a cached server read. */
export async function requestProfileCookie(): Promise<string | undefined> {
  const value = (await cookies()).get(PROFILE_COOKIE)?.value?.trim();
  return value || undefined;
}
