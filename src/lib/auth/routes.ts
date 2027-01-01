// Route -> role mapping used by middleware (and tested in tests/unit/routes.test.ts).
export type AppRole = "candidate" | "recruiter" | "admin";
export type RouteRequirement = AppRole | "any" | "onboarding" | null;

export function requiredRoleFor(pathname: string): RouteRequirement {
  if (pathname === "/candidate" || pathname.startsWith("/candidate/")) return "candidate";
  if (pathname === "/recruiter" || pathname.startsWith("/recruiter/")) return "recruiter";
  if (pathname === "/admin" || pathname.startsWith("/admin/")) return "admin";
  if (pathname === "/onboarding") return "onboarding";
  if (pathname === "/account" || pathname.startsWith("/account/")) return "any";
  return null;
}

export function homeFor(role: AppRole): string {
  return role === "admin" ? "/admin" : role === "recruiter" ? "/recruiter" : "/candidate";
}

/**
 * Admins can use everything recruiters can (product-owner decision D-034). Job seekers who turned
 * hiring on can use the recruiter area too (D-056); they stay job seekers everywhere else.
 */
export function roleAllowed(required: AppRole, role: AppRole, hiringEnabled = false): boolean {
  return (
    role === required || (required === "recruiter" && (role === "admin" || (role === "candidate" && hiringEnabled)))
  );
}

/** A job seeker who also hires (D-056). */
export function isDualAccount(p: { role: string; hiring_enabled_at?: string | null } | null | undefined): boolean {
  return !!p && p.role === "candidate" && !!p.hiring_enabled_at;
}

/** Which side a dual account was last using; remembered in a cookie by the middleware. */
export const MODE_COOKIE = "vouch_mode";
export type AccountMode = "hiring" | "seeking";

/** Where to send someone after login or from the home page. */
export function homeForProfile(p: { role: string; hiring_enabled_at?: string | null }, mode?: string | null): string {
  if (isDualAccount(p) && mode === "hiring") return "/recruiter";
  return homeFor(p.role as AppRole);
}

/** Where a job seeker lands when they open the recruiter area without hiring turned on. */
export const START_HIRING_PATH = "/account/hiring";
