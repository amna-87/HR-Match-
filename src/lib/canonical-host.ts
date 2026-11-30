// Old public addresses that now redirect visitors to the main domain (D-042).
// API routes are left alone so scheduled jobs and webhooks that still call the
// old address keep working.
export const OLD_HOSTS = new Set(["vouch-jobs.vercel.app", "hr-match-gamma.vercel.app"]);

/** The URL to send a visitor to, or null when no redirect is needed. */
export function canonicalRedirect(
  host: string | null,
  pathAndQuery: string,
  appUrl: string | undefined,
): string | null {
  if (!host || !appUrl || !OLD_HOSTS.has(host.toLowerCase())) return null;
  if (pathAndQuery === "/api" || pathAndQuery.startsWith("/api/")) return null;
  let target: URL;
  try {
    target = new URL(appUrl);
  } catch {
    return null;
  }
  if (OLD_HOSTS.has(target.host)) return null; // never redirect to itself
  return `${target.origin}${pathAndQuery}`;
}
