import { ClipboardList } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import Link from "next/link";
import { requireRole } from "@/lib/auth/session";
import { approvePublicJob, moderateJob, reviewHiddenJob, reviewSubmission } from "../actions";
import { sourceLabel } from "@/components/job-source";
import { Button, buttonClasses } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { JobSourceBadge } from "@/components/job-source";
import { Flash } from "@/components/flash";
import { formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function AdminJobs({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const { supabase } = await requireRole("admin");
  const { data: jobs } = await supabase
    .from("jobs")
    .select(
      "id, title, status, source_type, source_name, source_url, source_company_name, published_at, expires_at, company:companies!jobs_company_id_fkey(name)",
    )
    .eq("visibility", "public")
    .order("created_at", { ascending: false })
    .limit(200);
  const { data: requests } = await supabase
    .from("jobs")
    .select(
      "id, title, status, source_type, origin, source_name, source_url, source_company_name, apply_method, public_requested_at, owner:companies!jobs_owner_workspace_id_fkey(name)",
    )
    .eq("visibility", "workspace")
    .not("public_requested_at", "is", null)
    .order("public_requested_at");
  // §2: jobs hidden by reports or the scam check, with their open reports
  const { data: held } = await supabase
    .from("jobs")
    .select(
      "id, title, hidden_reason, hidden_at, source_type, origin, source_name, source_url, company:companies!jobs_company_id_fkey(name)",
    )
    .not("hidden_at", "is", null)
    .not("status", "eq", "removed")
    .order("hidden_at", { ascending: false })
    .limit(100);
  const { data: reports } = await supabase
    .from("job_reports")
    .select("job_id, reason, note, created_at, status")
    .eq("status", "open")
    .order("created_at", { ascending: false })
    .limit(500);
  // §5: shared (community) jobs waiting for their first-3 review
  const { data: submissions } = await supabase
    .from("job_submissions")
    .select(
      "id, relationship, created_at, possible_duplicate_of, job:jobs!job_submissions_job_id_fkey(id, title, location, source_company_name, apply_method, apply_target, hidden_reason)",
    )
    .eq("status", "pending")
    .order("created_at")
    .limit(100);
  const reportsBy = new Map<string, { reason: string; note: string | null; created_at: string }[]>();
  for (const r of reports ?? []) reportsBy.set(r.job_id, [...(reportsBy.get(r.job_id) ?? []), r]);
  const reportedVisible = [...reportsBy.keys()].filter((id) => !(held ?? []).some((h) => h.id === id));
  return (
    <div className="space-y-6">
      <Flash searchParams={sp} />
      <PageHeader
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Job moderation" }]}
        icon={ClipboardList}
        title="Job moderation"
        description="Publish, pause or remove any job on Vouch, and answer requests to show workspace jobs on the public board."
        actions={
          <Link href="/admin/sourced/new" className={buttonClasses()}>
            Add sourced job
          </Link>
        }
      />
      {(submissions ?? []).length > 0 && (
        <section aria-labelledby="sub-h" className="space-y-2">
          <h2 id="sub-h" className="text-lg font-semibold">
            Shared jobs waiting ({(submissions ?? []).length})
          </h2>
          <ul className="divide-border border-border divide-y rounded-lg border">
            {(submissions ?? []).map((s) => {
              const j = s.job as unknown as {
                id: string;
                title: string;
                location: string | null;
                source_company_name: string | null;
                apply_method: string;
                apply_target: string | null;
                hidden_reason: string | null;
              } | null;
              return (
                <li key={s.id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    {j ? (
                      <Link href={`/admin/jobs/${j.id}`} className="font-medium hover:underline">
                        {j.title}
                      </Link>
                    ) : (
                      <span className="font-medium">(job deleted)</span>
                    )}
                    <p className="text-muted-foreground text-xs">
                      {[j?.source_company_name, j?.location].filter(Boolean).join(" · ") || "No company or location"} ·
                      Apply by {j?.apply_method}: {j?.apply_target} ·{" "}
                      {s.relationship === "employer" ? "Sent by the employer" : "Shared by someone who saw it"} ·{" "}
                      {formatDate(s.created_at)}
                    </p>
                    {j?.hidden_reason === "scam_check" && <Badge tone="warning">Text may ask applicants to pay</Badge>}
                    {s.possible_duplicate_of && (
                      <p className="text-xs">
                        Possible duplicate of{" "}
                        <Link href={`/admin/jobs/${s.possible_duplicate_of}`} className="text-primary underline">
                          this job
                        </Link>
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <form action={reviewSubmission}>
                      <input type="hidden" name="id" value={s.id} />
                      <input type="hidden" name="decision" value="approve" />
                      <Button size="sm">Publish</Button>
                    </form>
                    <form action={reviewSubmission}>
                      <input type="hidden" name="id" value={s.id} />
                      <input type="hidden" name="decision" value="reject" />
                      <Button size="sm" variant="destructive">
                        Reject
                      </Button>
                    </form>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {((held ?? []).length > 0 || reportedVisible.length > 0) && (
        <section aria-labelledby="held-h" className="space-y-2">
          <h2 id="held-h" className="text-lg font-semibold">
            Review queue ({(held ?? []).length} hidden
            {reportedVisible.length ? `, ${reportedVisible.length} reported` : ""})
          </h2>
          <ul className="divide-border divide-y rounded-lg border border-red-300 bg-red-50/40 dark:border-red-900 dark:bg-red-950/20">
            {(held ?? []).map((j) => (
              <li key={j.id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <Link href={`/admin/jobs/${j.id}`} className="font-medium hover:underline">
                    {j.title}
                  </Link>
                  <p className="text-muted-foreground text-xs">
                    {j.hidden_reason === "scam_check"
                      ? "Held: text seems to ask applicants to pay"
                      : "Hidden by reports"}{" "}
                    · {formatDate(j.hidden_at)}
                  </p>
                  <ReportList reports={reportsBy.get(j.id)} />
                </div>
                <ReviewButtons id={j.id} />
              </li>
            ))}
            {reportedVisible.map((id) => (
              <li key={id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <Link href={`/admin/jobs/${id}`} className="font-medium hover:underline">
                    Reported job (still visible)
                  </Link>
                  <ReportList reports={reportsBy.get(id)} />
                </div>
                <ReviewButtons id={id} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {(requests ?? []).length > 0 && (
        <section aria-labelledby="req-h" className="space-y-2">
          <h2 id="req-h" className="text-lg font-semibold">
            Requests for the public board ({requests!.length})
          </h2>
          <ul className="divide-border divide-y rounded-lg border border-amber-400 bg-amber-50/50 dark:bg-amber-950/30">
            {requests!.map((j) => (
              <li key={j.id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <Link href={`/admin/jobs/${j.id}`} className="font-medium hover:underline">
                    {j.title}
                  </Link>
                  <p className="text-muted-foreground text-xs">
                    {j.source_company_name ?? "Hiring directly"} · {sourceLabel(j)} · apply by {j.apply_method} · from
                    workspace {(j.owner as unknown as { name: string } | null)?.name ?? "—"} · requested{" "}
                    {formatDate(j.public_requested_at!)}
                  </p>
                </div>
                <div className="flex gap-2">
                  <form action={approvePublicJob}>
                    <input type="hidden" name="id" value={j.id} />
                    <Button size="sm">Put on public board</Button>
                  </form>
                  <form action={approvePublicJob}>
                    <input type="hidden" name="id" value={j.id} />
                    <input type="hidden" name="decision" value="reject" />
                    <Button size="sm" variant="outline">
                      Decline
                    </Button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      <ul className="divide-border border-border bg-card divide-y rounded-lg border">
        {(jobs ?? []).map((j) => (
          <li key={j.id} className="flex flex-col gap-3 px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0">
              <Link href={`/admin/jobs/${j.id}`} className="font-medium hover:underline">
                {j.title}
              </Link>{" "}
              <JobSourceBadge job={j} /> <Badge>{j.status}</Badge>
              <p className="text-muted-foreground text-xs">
                {(j.company as unknown as { name: string } | null)?.name ?? j.source_company_name ?? "—"}
                {j.source_type === "sourced" && <> · from {j.source_name}</>} ·{" "}
                {j.status === "draft" ? "not published yet" : `published ${formatDate(j.published_at)}`} · expires{" "}
                {formatDate(j.expires_at)}
              </p>
            </div>
            <div className="flex flex-wrap gap-2 sm:flex-nowrap">
              {(j.status === "draft" || j.status === "paused") && (
                <form action={moderateJob}>
                  <input type="hidden" name="id" value={j.id} />
                  <input type="hidden" name="status" value="published" />
                  <Button size="sm">Publish</Button>
                </form>
              )}
              {j.status !== "removed" ? (
                <form action={moderateJob} className="flex min-w-0 flex-1 gap-2 lg:flex-none">
                  <input type="hidden" name="id" value={j.id} />
                  <input type="hidden" name="status" value="removed" />
                  <label htmlFor={`reason-${j.id}`} className="sr-only">
                    Reason
                  </label>
                  <input
                    id={`reason-${j.id}`}
                    name="reason"
                    placeholder="Reason"
                    className="border-border bg-background h-8 w-full min-w-0 rounded-md border px-2 text-sm lg:w-44"
                  />
                  <Button size="sm" variant="destructive">
                    Remove
                  </Button>
                </form>
              ) : (
                <form action={moderateJob}>
                  <input type="hidden" name="id" value={j.id} />
                  <input type="hidden" name="status" value="paused" />
                  <Button size="sm" variant="outline">
                    Restore as paused
                  </Button>
                </form>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

const REPORT_LABEL: Record<string, string> = {
  fake: "Looks fake",
  filled: "Filled or closed",
  scam: "Asks for money / scam",
  wrong_info: "Wrong details",
};

function ReportList({ reports }: { reports?: { reason: string; note: string | null; created_at: string }[] }) {
  if (!reports?.length) return null;
  return (
    <ul className="space-y-0.5 text-xs">
      {reports.slice(0, 6).map((r, i) => (
        <li key={i}>
          <Badge tone="danger">{REPORT_LABEL[r.reason] ?? r.reason}</Badge>{" "}
          <span className="text-muted-foreground">
            {formatDate(r.created_at)}
            {r.note ? ` — “${r.note}”` : ""}
          </span>
        </li>
      ))}
    </ul>
  );
}

function ReviewButtons({ id }: { id: string }) {
  return (
    <div className="flex shrink-0 gap-2">
      <form action={reviewHiddenJob}>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="action" value="restore" />
        <Button size="sm" variant="outline">
          Keep / restore
        </Button>
      </form>
      <form action={reviewHiddenJob}>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="action" value="remove" />
        <Button size="sm" variant="destructive">
          Remove
        </Button>
      </form>
    </div>
  );
}
