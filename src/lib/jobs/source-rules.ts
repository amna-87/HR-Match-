// Source labels and link rules for jobs from other places (pure functions; used by components and tests).

export type JobLike = {
  source_type: "verified" | "sourced";
  source_name?: string | null;
  source_url?: string | null;
  source_company_name?: string | null;
  origin?: string | null;
  /** the employer's company is verified (admin, or a work email on its own domain) */
  company_verified?: boolean | null;
};

export type TrustBadge =
  "employer_verified" | "employer" | "career_page" | "job_board" | "community" | "sourced" | "not_specified";

export const TRUST_BADGE_LABEL: Record<TrustBadge, string> = {
  employer_verified: "Employer verified",
  employer: "Posted by employer",
  career_page: "Company career page",
  job_board: "Job board listing",
  community: "Submitted by community",
  sourced: "Sourced listing",
  not_specified: "Source not specified",
};

/**
 * The trust badge (feature pack §2, D-047), derived from the job's real source every time so it
 * can never drift: "Employer verified" only for verified companies; never implies more than we know.
 */
export function trustBadge(job: JobLike): TrustBadge {
  if (job.source_type !== "sourced") return job.company_verified ? "employer_verified" : "employer";
  if (job.origin === "community") return "community";
  if (job.origin === "api_feed") return job.source_name?.endsWith(" careers page") ? "career_page" : "job_board";
  return job.source_name || job.source_url ? "sourced" : "not_specified";
}

/** The on-screen source label (addendum 4): "From X careers page", "Sourced from X" or "Source: not specified". */
export function sourceLabel(job: JobLike): string {
  if (job.source_type !== "sourced") return "Posted by employer";
  if (job.origin === "api_feed" && job.source_name?.endsWith(" careers page")) return `From ${job.source_name}`;
  return job.source_name ? `Sourced from ${job.source_name}` : "Source: not specified";
}

/**
 * Rules from aggregator APIs' terms (D-039): Remote OK asks for a normal
 * (followed) link back; every other outbound job link is nofollow.
 */
export function outboundRel(sourceName: string | null | undefined) {
  return sourceName === "Remote OK" ? "noopener noreferrer" : "noopener noreferrer nofollow";
}

/**
 * Jobs from aggregator search feeds are not passed on to Google Jobs
 * (Remotive forbids it; we treat all aggregators the same way to be safe).
 */
export function allowsJobStructuredData(job: { origin?: string | null; source_name?: string | null }) {
  return !(job.origin === "api_feed" && !job.source_name?.endsWith(" careers page"));
}
