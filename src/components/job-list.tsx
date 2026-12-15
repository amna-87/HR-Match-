import { jobPath, siteUrl } from "@/lib/slug";
import Link from "next/link";
import { Briefcase, CheckCircle2, Clock, MapPin, MessageCircle, SearchX, Wallet } from "lucide-react";
import { JobSourceBadge } from "@/components/job-source";
import { whatsappShareHref } from "@/lib/jobs/share";
import { formatSalary } from "@/lib/jobs/details";
import { CompanyAvatar } from "@/components/company-avatar";
import { employmentLabel, workModeLabel } from "@/components/job-source";
import { firstParagraph, timeAgo } from "@/lib/utils";

export const PUBLIC_JOB_COLUMNS =
  "id, title, location, work_mode, employment_type, published_at, source_type, source_name, source_company_name, description_summary, public_number, salary_min, salary_max, salary_currency, salary_period, origin, last_confirmed_at, company:companies!jobs_company_id_fkey(name, verified_at)";

export type PublicJob = {
  id: string;
  title: string;
  location: string | null;
  work_mode: string;
  employment_type?: string | null;
  published_at?: string | null;
  source_type: "verified" | "sourced";
  source_name: string | null;
  source_company_name: string | null;
  description_summary: string;
  public_number?: number | null;
  salary_min?: number | null;
  salary_max?: number | null;
  salary_currency?: string | null;
  salary_period?: string | null;
  origin?: string | null;
  last_confirmed_at?: string | null;
  company: unknown;
};

export function companyName(j: Pick<PublicJob, "company" | "source_company_name">) {
  return (j.company as { name: string } | null)?.name ?? j.source_company_name ?? null;
}

const salaryOf = (j: PublicJob) =>
  formatSalary({
    salary_min: j.salary_min ?? null,
    salary_max: j.salary_max ?? null,
    salary_currency: j.salary_currency ?? null,
    salary_period: j.salary_period ?? null,
  });

/** Display rule (addendum 4): the company name when known, otherwise "Hiring directly". */
export const HIRING_DIRECTLY = "Hiring directly";

/** Public job cards (anyone can browse published jobs; RLS jobs_select_published). */
export function JobList({ jobs, empty = "No open roles yet." }: { jobs: PublicJob[]; empty?: string }) {
  if (!jobs.length)
    return (
      <div className="border-border bg-card text-muted-foreground flex flex-col items-center gap-2 rounded-2xl border border-dashed px-6 py-14 text-center">
        <SearchX className="h-8 w-8" aria-hidden />
        <p>{empty}</p>
      </div>
    );
  return (
    <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
      {jobs.map((j) => {
        const company = companyName(j);
        return (
          <li
            key={j.id}
            className="group border-border bg-card relative flex min-w-0 flex-col gap-4 rounded-2xl border p-5 shadow-(--shadow-card) transition-all hover:-translate-y-0.5 hover:border-violet-200 hover:shadow-(--shadow-lift) dark:hover:border-violet-900"
          >
            <div className="flex items-start gap-4">
              <CompanyAvatar name={company} />
              <div className="min-w-0 flex-1">
                <h3 className="leading-snug font-semibold tracking-tight [overflow-wrap:anywhere]">
                  <Link
                    href={jobPath(j)}
                    className="group-hover:text-primary after:absolute after:inset-0 after:rounded-2xl after:content-['']"
                  >
                    {j.title}
                  </Link>
                </h3>
                <p className="text-muted-foreground mt-0.5 truncate text-sm">{company ?? HIRING_DIRECTLY}</p>
              </div>
              <span className="shrink-0">
                <JobSourceBadge
                  job={{ ...j, company_verified: !!(j.company as { verified_at?: string | null } | null)?.verified_at }}
                />
              </span>
            </div>
            <p className="text-muted-foreground line-clamp-2 text-sm [overflow-wrap:anywhere]">
              {firstParagraph(j.description_summary)}
            </p>
            <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
              <span className="bg-muted inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-medium">
                <Briefcase className="h-3.5 w-3.5" aria-hidden />
                {workModeLabel(j.work_mode)}
                {j.employment_type ? ` · ${employmentLabel(j.employment_type)}` : ""}
              </span>
              {j.location && (
                <span className="text-muted-foreground inline-flex max-w-full min-w-0 items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span className="truncate">{j.location}</span>
                </span>
              )}
              {salaryOf(j) && (
                <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                  <Wallet className="h-3.5 w-3.5" aria-hidden />
                  {salaryOf(j)}
                </span>
              )}
              {j.published_at && (
                <span className="text-muted-foreground inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5" aria-hidden />
                  Posted {timeAgo(j.published_at)}
                </span>
              )}
              {j.last_confirmed_at && (
                <span className="text-muted-foreground inline-flex items-center gap-1">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                  Checked {timeAgo(j.last_confirmed_at)}
                </span>
              )}
              <a
                href={whatsappShareHref(j.title, j.location, `${siteUrl()}${jobPath(j)}`)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Share ${j.title} on WhatsApp`}
                title="Share on WhatsApp"
                className="text-muted-foreground relative z-10 ml-auto inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-emerald-50 hover:text-emerald-700 dark:hover:bg-emerald-950"
              >
                <MessageCircle className="h-4 w-4" aria-hidden />
              </a>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
