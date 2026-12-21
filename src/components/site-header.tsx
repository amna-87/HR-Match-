import Link from "next/link";
import {
  Briefcase,
  Building2,
  FileCheck2,
  LayoutDashboard,
  ScrollText,
  Settings,
  Mail,
  HeartPulse,
  Compass,
  LineChart,
  Shield,
  UserRound,
  Users,
  Rss,
  Handshake,
  Home,
} from "lucide-react";
import { getSession } from "@/lib/auth/session";
import { Logo } from "@/components/logo";
import { NavLinks, type NavItem } from "@/components/nav-links";
import { AccountMenu, type AccountLink } from "@/components/account-menu";
import { ThemeToggle } from "@/components/theme-toggle";
import { buttonClasses } from "@/components/ui/button";

type Role = "candidate" | "recruiter" | "admin";

const links: Record<Role, NavItem[]> = {
  candidate: [
    ["/candidate", "Dashboard"],
    ["/candidate/profile", "Profile"],
    ["/candidate/settings", "Preferences"],
  ],
  recruiter: [
    ["/recruiter", "Dashboard"],
    ["/recruiter/jobs/new", "Post a job"],
    ["/recruiter/talent", "Talent pool"],
    ["/recruiter/sources", "Job sources"],
    ["/recruiter/network", "Network"],
  ],
  admin: [
    ["/admin", "Dashboard"],
    ["/admin/jobs", "Moderation"],
    ["/recruiter", "My jobs"],
    ["/recruiter/talent", "Talent pool"],
    ["/recruiter/sources", "Job sources"],
  ],
};

/** Links in the profile dropdown, per role. */
const accountLinks: Record<Role, AccountLink[]> = {
  candidate: [
    { href: "/candidate", label: "My dashboard", icon: <LayoutDashboard /> },
    { href: "/candidate/profile", label: "My profile & resume", icon: <UserRound /> },
    { href: "/candidate/resume-health", label: "Resume health check", icon: <HeartPulse /> },
    { href: "/candidate/settings", label: "Job preferences & emails", icon: <Settings /> },
    { href: "/candidate/privacy", label: "Privacy & my data", icon: <Shield /> },
    { href: "/?site=1", label: "Vouch home page", icon: <Home /> },
  ],
  recruiter: [
    { href: "/recruiter", label: "My dashboard", icon: <LayoutDashboard /> },
    { href: "/recruiter/company", label: "Workspace & team", icon: <Building2 /> },
    { href: "/recruiter/talent", label: "Talent pool", icon: <Users /> },
    { href: "/recruiter/sources", label: "Job sources & feeds", icon: <Rss /> },
    { href: "/recruiter/network", label: "Recruiter Network", icon: <Handshake /> },
    { href: "/recruiter/network/settings", label: "Network settings", icon: <Settings /> },
    { href: "/recruiter/email-settings", label: "Email settings", icon: <Mail /> },
    { href: "/?site=1", label: "Vouch home page", icon: <Home /> },
  ],
  admin: [
    { href: "/admin", label: "Admin dashboard", icon: <LayoutDashboard /> },
    { href: "/admin/jobs", label: "Job moderation", icon: <FileCheck2 /> },
    { href: "/admin/users", label: "Users", icon: <Users /> },
    { href: "/admin/takedowns", label: "Takedown requests", icon: <Shield /> },
    { href: "/admin/consultations", label: "Consultations", icon: <Compass /> },
    { href: "/admin/insights", label: "Usage & feedback", icon: <LineChart /> },
    { href: "/admin/audit", label: "Audit log", icon: <ScrollText /> },
    { href: "/recruiter", label: "Recruiting: my jobs", icon: <Briefcase /> },
    { href: "/recruiter/talent", label: "Recruiting: talent pool", icon: <UserRound /> },
    { href: "/recruiter/sources", label: "Recruiting: job sources", icon: <Rss /> },
    { href: "/recruiter/network", label: "Recruiting: Recruiter Network", icon: <Handshake /> },
    { href: "/admin/network", label: "Network reports & access", icon: <Shield /> },
    { href: "/recruiter/company", label: "Recruiting: workspace", icon: <Building2 /> },
    { href: "/?site=1", label: "Vouch home page", icon: <Home /> },
  ],
};

const roleLabels: Record<Role, string> = { candidate: "Job seeker", recruiter: "Recruiter", admin: "Admin" };

export async function SiteHeader() {
  const { profile, user } = await getSession();
  const appName = process.env.APP_NAME ?? "Vouch";
  const role = profile?.onboarded ? (profile.role as Role) : null;
  // Signed-in people see their dashboard first; "Browse jobs" follows their own links.
  const items: NavItem[] = role ? [...links[role], ["/jobs", "Browse jobs"]] : [["/jobs", "Browse jobs"]];
  return (
    <header className="border-border/70 bg-card/80 supports-[backdrop-filter]:bg-card/65 sticky top-0 z-40 border-b backdrop-blur-lg">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
        <Logo name={appName} />
        {profile ? (
          <NavLinks
            items={items}
            pinned={
              <div className="flex items-center gap-2">
                <ThemeToggle />
                <AccountMenu
                  name={user?.name ?? null}
                  email={profile.email}
                  roleLabel={role ? roleLabels[role] : "New account"}
                  links={
                    role
                      ? accountLinks[role]
                      : [{ href: "/onboarding", label: "Finish setting up", icon: <UserRound /> }]
                  }
                />
              </div>
            }
          />
        ) : (
          <NavLinks
            items={items}
            account={
              <>
                <ThemeToggle />
                <Link href="/login" className={buttonClasses("ghost", "sm")}>
                  Log in
                </Link>
                <Link href="/signup" className={buttonClasses("default", "sm")}>
                  Sign up free
                </Link>
              </>
            }
          />
        )}
      </div>
    </header>
  );
}
