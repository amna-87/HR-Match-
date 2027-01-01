import Link from "next/link";
import { redirect } from "next/navigation";
import { BriefcaseBusiness, EyeOff, ArrowLeftRight, ShieldCheck } from "lucide-react";
import { getSession } from "@/lib/auth/session";
import { isDualAccount } from "@/lib/auth/routes";
import { PageHeader } from "@/components/page-header";
import { Flash } from "@/components/flash";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SubmitButton } from "@/components/submit-button";
import { enableHiring } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Start hiring" };

const POINTS = [
  {
    icon: ArrowLeftRight,
    title: "One login, two sides",
    body: "Switch between job search and hiring from your account menu. Your job search keeps working as it does now.",
  },
  {
    icon: EyeOff,
    title: "Your job search stays private",
    body: "Your company never sees your job-seeker profile, and you are never matched to, or able to apply to, its jobs.",
  },
  {
    icon: ShieldCheck,
    title: "Same rules as every employer",
    body: "Candidates approve every application before you see their details, and internal notes stay inside your team.",
  },
];

export default async function StartHiring({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const { profile } = await getSession();
  if (!profile) redirect("/login?next=/account/hiring");
  // recruiters, admins and people who already turned hiring on go straight to the hiring area
  if (profile.role !== "candidate" || isDualAccount(profile)) redirect("/recruiter");
  return (
    <div className="space-y-6">
      <Flash searchParams={await searchParams} />
      <PageHeader
        crumbs={[{ label: "Dashboard", href: "/candidate" }, { label: "Start hiring" }]}
        icon={BriefcaseBusiness}
        title="Hire with this account"
        description="Post jobs and find candidates without making a second account or giving up your job search."
      />
      <div className="grid gap-4 md:grid-cols-3">
        {POINTS.map(({ icon: Icon, title, body }) => (
          <Card key={title}>
            <CardHeader>
              <span className="bg-primary/10 text-primary mb-2 flex h-9 w-9 items-center justify-center rounded-lg">
                <Icon className="h-4 w-4" aria-hidden />
              </span>
              <CardTitle className="text-base">{title}</CardTitle>
              <CardDescription>{body}</CardDescription>
            </CardHeader>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Turn on hiring</CardTitle>
          <CardDescription>
            Next you&apos;ll set up a workspace: your company, or a personal one if you recruit on your own. If you
            already applied to a company through Vouch, you can&apos;t join that company&apos;s hiring team from this
            account.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action={enableHiring} className="space-y-4">
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" name="understood" required className="accent-primary mt-0.5 h-4 w-4" />
              <span>
                I&apos;ll post only real openings for a company I represent, or for myself, and follow the{" "}
                <Link href="/terms" className="text-primary underline underline-offset-2">
                  Terms
                </Link>{" "}
                for recruiters.
              </span>
            </label>
            <SubmitButton>Turn on hiring</SubmitButton>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
