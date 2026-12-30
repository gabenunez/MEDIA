/** API operations that change server-wide state and are limited to adults. */
export function isChildBlockedApiPath(pathname: string, method: string): boolean {
  const upperMethod = method.toUpperCase();
  if (pathname === "/api/updates/apply" || pathname === "/api/updates/progress") return true;
  if (pathname === "/api/background-jobs") return true;
  if (pathname.startsWith("/api/settings")) return true;
  if (pathname.startsWith("/api/metadata/")) return true;
  if (/^\/api\/profiles\/\d+\/switch$/.test(pathname)) return false;
  if (/^\/api\/profiles(?:\/\d+)?(?:\/|$)/.test(pathname) && upperMethod !== "GET") return true;
  if (/^\/api\/profiles\/\d+\/exclusions/.test(pathname)) return true;
  if (/^\/api\/media\/\d+\/match$/.test(pathname) && upperMethod === "POST") return true;
  if (/^\/api\/libraries(?:\/|$)/.test(pathname) && upperMethod !== "GET") return true;
  if (/^\/api\/decks(?:\/|$)/.test(pathname) && upperMethod !== "GET") return true;
  if (pathname === "/api/subtitles/download" && upperMethod === "POST") return true;
  if (/^\/api\/subtitles\/\d+$/.test(pathname) && upperMethod === "DELETE") return true;
  return false;
}
