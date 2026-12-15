"use client";
import { usePathname } from "next/navigation";
import { Breadcrumbs } from "@/components/breadcrumbs";

const LABELS: Record<string, string> = {
  "/login": "Log in",
  "/signup": "Create account",
  "/forgot-password": "Reset your password",
  "/reset-password": "Choose a new password",
};

/** Breadcrumbs for the sign-in pages, which share one layout. */
export function AuthCrumbs() {
  const label = LABELS[usePathname()];
  return label ? <Breadcrumbs items={[{ label: "Home", href: "/" }, { label }]} className="mb-4" /> : null;
}
