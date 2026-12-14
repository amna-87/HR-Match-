import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { requireRole } from "@/lib/auth/session";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { JobSourceBadge } from "@/components/job-source";
import { formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Job preview (admin)" };

/**
 * Admin preview of any job, including drafts, removed jobs and jobs kept inside a
 * recruiter's workspace (which have no public page). Read through the admin RLS policy.
 */
export default async function AdminJobPreview({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await requireRole("admin");
  const { data: j } = await supabase
    .from("jobs")
    .select(
      "id, title, status, visibility, source_type, origin, source_name, source_url, source_company_name, description_summary, required_skills, nice_skills, min_exp, max_exp, location, work_mode, employment_type, salary_min, salary_max, salary_currency, apply_method, apply_target, apply_instructions, created_at, published_at, expires_at, public_requested_at, company:companies!jobs_company_id_fkey(name), owner:companies!jobs_owner_workspace_id_fkey(name)",
    )
    .eq("id", id)
    .maybeSingle();
  if (!j) notFound();
  const company = (j.company as unknown as { name: string } | null)?.name ?? j.source_company_name ?? "Hiring directly";
  const owner = (j.owner as unknown as { name: string } | null)?.name ?? null;
  const isPublic = j.status === "published" && j.visibility === "public";
  const rows: [string, React.ReactNode][] = [
    ["Company", company],
    ["Workspace", owner ?? "—"],
    ["Visibility", j.visibility === "public" ? "Public job board" : "Workspace only (no public page)"],
    ["Location", [j.location, j.work_mode, j.employment_type?.replace("_", "-")].filter(Boolean).join(" · ") || "—"],
    ["Experience", j.min_exp != null ? `${j.min_exp}${j.max_exp ? `-${j.max_exp}` : "+"} years` : "—"],
    [
      "Salary",
      j.salary_min
        ? `${j.salary_currency ?? ""} ${j.salary_min}${j.salary_max ? ` - ${j.salary_max}` : ""}`.trim()
        : "—",
    ],
    ["Skills", [...(j.required_skills ?? []), ...(j.nice_skills ?? [])].join(", ") || "—"],
    ["How to apply", `${j.apply_method}${j.apply_target ? `: ${j.apply_target}` : ""}`],
    [
      "Source",
      j.source_type === "sourced" ? `${j.source_name ?? "Not specified"} (${j.origin})` : "Posted by the employer",
    ],
    [
      "Dates",
      `Created ${formatDate(j.created_at)} · ${j.published_at ? `published ${formatDate(j.published_at)}` : "not published"} · expires ${formatDate(j.expires_at)}`,
    ],
  ];
  return (
    <div className="space-y-6">
      <Link
        href="/admin/jobs"
        className="text-muted-foreground inline-flex items-center gap-1.5 text-sm hover:underline"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden /> Job moderation
      </Link>
      <PageHeader
        eyebrow="Admin preview"
        title={j.title}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <JobSourceBadge job={j} /> <Badge>{j.status}</Badge>
            {j.public_requested_at && j.visibility !== "public" && (
              <Badge tone="warning">Asked for the public board</Badge>
            )}
          </span>
        }
        actions={
          isPublic ? (
            <Link href={`/jobs/${j.id}`} className={buttonClasses("outline")}>
              <ExternalLink className="h-4 w-4" aria-hidden /> Public page
            </Link>
          ) : undefined
        }
      />
      <section className="border-border bg-card space-y-4 rounded-2xl border p-5 shadow-(--shadow-card)">
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[140px_1fr]">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="min-w-0 break-words">{v}</dd>
            </div>
          ))}
        </dl>
        {j.description_summary && (
          <div className="border-border border-t pt-4">
            <p className="mb-1 text-sm font-medium">Summary</p>
            <p className="text-sm whitespace-pre-line">{j.description_summary}</p>
          </div>
        )}
        {j.apply_instructions && <p className="text-muted-foreground text-sm">Next steps: {j.apply_instructions}</p>}
        {j.source_url && (
          <a
            href={j.source_url}
            rel="noopener noreferrer nofollow"
            target="_blank"
            className="text-primary text-sm underline"
          >
            Original listing
          </a>
        )}
      </section>
    </div>
  );
}
