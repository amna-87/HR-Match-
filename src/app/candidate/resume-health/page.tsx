import Link from "next/link";
import { HeartPulse } from "lucide-react";
import { requireRole } from "@/lib/auth/session";
import { PageHeader } from "@/components/page-header";
import { Flash } from "@/components/flash";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form";
import { SubmitButton } from "@/components/submit-button";
import { RESUME_REPORT_CONFIG } from "@/lib/matching/config";
import { formatDate } from "@/lib/utils";
import { generateResumeReport } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Resume health check" };

export default async function ResumeHealth({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const { supabase, user } = await requireRole("candidate");
  const [{ data: reports }, { data: cand }] = await Promise.all([
    supabase
      .from("resume_reports")
      .select("id, score, target_role, created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(24),
    supabase
      .from("candidates")
      .select("id, resumes(id, parse_status, is_current)")
      .eq("user_id", user.id)
      .maybeSingle(),
  ]);
  const hasResume = ((cand?.resumes ?? []) as { parse_status: string; is_current: boolean }[]).some(
    (r) => r.is_current && (r.parse_status === "succeeded" || r.parse_status === "manual"),
  );
  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
  const used = (reports ?? []).filter((r) => new Date(r.created_at) >= monthStart).length;
  const left = Math.max(0, RESUME_REPORT_CONFIG.perMonth - used);
  let jobTitle: string | null = null;
  if (sp.job) {
    const { data } = await supabase.from("jobs").select("title").eq("id", sp.job).maybeSingle();
    jobTitle = (data?.title as string | undefined) ?? null;
  }
  return (
    <div className="space-y-6">
      <Flash searchParams={sp} />
      <PageHeader
        crumbs={[{ label: "Dashboard", href: "/candidate" }, { label: "Resume health check" }]}
        icon={HeartPulse}
        title="Resume health check"
        description="Free, specific tips to make your resume clearer and stronger. It stays private to you."
      />
      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle>Check my resume</CardTitle>
          <CardDescription>
            {left} of {RESUME_REPORT_CONFIG.perMonth} free reports left this month. A report takes about half a minute.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!hasResume ? (
            <p className="text-sm">
              Upload your resume first.{" "}
              <Link href="/candidate/profile" className="text-primary underline">
                Go to my profile
              </Link>
            </p>
          ) : (
            <form action={generateResumeReport} className="space-y-4">
              {sp.job && <input type="hidden" name="job_id" value={sp.job} />}
              {jobTitle ? (
                <p className="text-sm">
                  Checking for: <strong>{jobTitle}</strong>
                </p>
              ) : (
                <Field
                  label="Check it for a role (optional)"
                  htmlFor="target_role"
                  hint="For example: Accountant, Sales Executive. We compare with skills that open jobs ask for."
                >
                  <Input id="target_role" name="target_role" maxLength={200} />
                </Field>
              )}
              <SubmitButton disabled={left === 0} pendingText="Checking your resume…">
                Check my resume
              </SubmitButton>
            </form>
          )}
        </CardContent>
      </Card>
      {(reports ?? []).length > 0 && (
        <section aria-labelledby="past-h" className="max-w-2xl space-y-2">
          <h2 id="past-h" className="text-lg font-semibold">
            Your reports
          </h2>
          <ul className="divide-border border-border bg-card divide-y rounded-xl border">
            {(reports ?? []).map((r) => (
              <li key={r.id}>
                <Link
                  href={`/candidate/resume-health/${r.id}`}
                  className="hover:bg-muted/50 flex items-center justify-between gap-3 px-4 py-3"
                >
                  <span>
                    <span className="font-medium">{r.score}/100</span>
                    {r.target_role ? <span className="text-muted-foreground"> · for {r.target_role}</span> : null}
                  </span>
                  <span className="text-muted-foreground text-sm">{formatDate(r.created_at)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="text-muted-foreground max-w-2xl text-xs">
        These are suggestions, not a guarantee of interviews or jobs. Reports never change your job matches, and
        employers never see them.
      </p>
    </div>
  );
}
