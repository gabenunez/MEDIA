export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://www.projectmedia.app"
).replace(/\/+$/, "");
export const GITHUB_REPO = "https://github.com/gabenunez/MEDIA";
export const GITHUB_RELEASES = `${GITHUB_REPO}/releases`;
export const GITHUB_ISSUES = `${GITHUB_REPO}/issues`;
export const GITHUB_BLOB = `${GITHUB_REPO}/blob/main`;
export const DOCKER_IMAGE = "ghcr.io/gabenunez/media-app:latest";
