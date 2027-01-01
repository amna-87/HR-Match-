import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { type AccountMode, type AppRole, MODE_COOKIE, START_HIRING_PATH, homeFor, isDualAccount, requiredRoleFor, roleAllowed } from "@/lib/auth/routes";

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const required = requiredRoleFor(request.nextUrl.pathname);
  if (!url || !anon) {
    // Not configured (e.g. health check in CI): allow public pages only.
    return required ? NextResponse.redirect(new URL("/login", request.url)) : response;
  }
  // Anonymous visitors on public pages: no session cookie, nothing to refresh or check.
  if (!required && !request.cookies.getAll().some((c) => c.name.startsWith("sb-"))) return response;
  const supabase = createServerClient(url, anon, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (all) => {
        for (const { name, value } of all) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of all) response.cookies.set(name, value, options);
      },
    },
  });
  // Refreshes the session cookie if needed and verifies the token locally (ES256 signing keys).
  const { data } = await supabase.auth.getClaims();
  const user = data?.claims?.sub ? { id: data.claims.sub } : null;

  if (!required) return response;
  if (!user) {
    const login = new URL("/login", request.url);
    login.searchParams.set("next", request.nextUrl.pathname);
    return NextResponse.redirect(login);
  }
  const { data: profile } = await supabase
    .from("users")
    .select("role, status, onboarded, hiring_enabled_at")
    .eq("id", user.id)
    .single();
  if (!profile || profile.status !== "active") {
    return NextResponse.redirect(new URL("/login?error=account_unavailable", request.url));
  }
  if (!profile.onboarded && required !== "onboarding") {
    return NextResponse.redirect(new URL("/onboarding", request.url));
  }
  if (required === "onboarding") {
    return profile.onboarded ? NextResponse.redirect(new URL(homeFor(profile.role as AppRole), request.url)) : response;
  }
  const hiring = !!profile.hiring_enabled_at;
  if (required !== "any" && !roleAllowed(required, profile.role as AppRole, hiring)) {
    // a job seeker opening the recruiter area is offered hiring on this account (D-056)
    if (required === "recruiter" && profile.role === "candidate")
      return NextResponse.redirect(new URL(START_HIRING_PATH, request.url));
    return NextResponse.redirect(new URL(homeFor(profile.role as AppRole), request.url));
  }
  // remember which side a dual account is using, so the header shows the right menus
  if (isDualAccount(profile) && (required === "recruiter" || required === "candidate")) {
    const mode: AccountMode = required === "recruiter" ? "hiring" : "seeking";
    if (request.cookies.get(MODE_COOKIE)?.value !== mode) {
      // pass it to this request's render too (the header reads it), keeping any refreshed auth cookies
      request.cookies.set(MODE_COOKIE, mode);
      const carried = response.cookies.getAll();
      response = NextResponse.next({ request });
      for (const c of carried) response.cookies.set(c);
      response.cookies.set(MODE_COOKIE, mode, {
        path: "/",
        sameSite: "lax",
        httpOnly: true,
        secure: true,
        maxAge: 60 * 60 * 24 * 365,
      });
    }
  }
  return response;
}
