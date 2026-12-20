export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://www.projectmedia.app"
).replace(/\/+$/, "");
export const RELEASE_CHANNEL: "beta" | "stable" = "stable";
export const IS_BETA = (RELEASE_CHANNEL as string) === "beta";
export const BETA_RELEASES_THROUGH_VERSION = "0.1.409";
export const GITHUB_REPO = "https://github.com/gabenunez/MEDIA";
export const GITHUB_RELEASES = `${GITHUB_REPO}/releases`;
export const GITHUB_ISSUES = `${GITHUB_REPO}/issues`;
export const GITHUB_BLOB = `${GITHUB_REPO}/blob/main`;
export const DOCKER_IMAGE = "ghcr.io/gabenunez/media:latest";

function compareVersions(left: string, right: string): number {
  const leftParts = left.split(".").map((part) => Number.parseInt(part, 10) || 0);
  const rightParts = right.split(".").map((part) => Number.parseInt(part, 10) || 0);
  for (let index = 0; index < 3; index++) {
    const difference = (leftParts[index] ?? 0) - (rightParts[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

export function isBetaVersion(version: string): boolean {
  return IS_BETA || compareVersions(version, BETA_RELEASES_THROUGH_VERSION) <= 0;
}
