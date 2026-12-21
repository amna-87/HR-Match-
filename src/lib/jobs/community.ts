import "server-only";
// "Submit a job" (feature pack §5, D-050). Anyone can share a job; it becomes a sourced job with
// origin 'community' ("Submitted by community"), applied to off-platform (rule 4). A submitter's
// first COMMUNITY_CONFIG.reviewFirst jobs wait for an admin; later ones publish at once and stay
// subject to reports, the scam screen and takedowns. Runs as trusted backend code.
import type { Queryable } from "@/lib/db";
import type { JobForm } from "@/lib/job-schema";
import { sourcedRow } from "@/lib/jobs/sourced";
import { COMMUNITY_CONFIG } from "@/lib/matching/config";

export type SubmitterMeta = {
  relationship: "employer" | "sharing";
  /** hash of the account id, contact or device: never raw */
  submitterHash: string;
  userId: string | null;
  contact: string | null;
  ipHash: string;
  /** the submitter looked at the possible duplicates and says this job is different */
  notDuplicate: boolean;
};

export type Duplicate = {
  job_id: string;
  title: string;
  company: string | null;
  location: string | null;
  similarity: number;
};

export type SubmitResult =
  | { kind: "duplicate"; duplicates: Duplicate[] }
  | { kind: "pending" | "published"; jobId: string; submissionId: string; held: boolean };

export async function submitCommunityJob(db: Queryable, j: JobForm, meta: SubmitterMeta): Promise<SubmitResult> {
  const dupes = (
    await db.query<Duplicate>(
      "select job_id, title, company, location, similarity from public.find_duplicate_jobs($1, $2, $3, $4)",
      [j.title, j.source_company_name, j.location, j.description_summary],
    )
  ).rows;
  if (dupes.length && !meta.notDuplicate) return { kind: "duplicate", duplicates: dupes };

  const approved = (
    await db.query<{ n: number }>("select public.submitter_published_count($1) as n", [meta.submitterHash])
  ).rows[0].n;
  // a possible duplicate always goes to a person, however trusted the submitter is
  const publishNow = approved >= COMMUNITY_CONFIG.reviewFirst && dupes.length === 0;

  const row = {
    ...sourcedRow(j),
    source_name: j.source_name ?? null,
    origin: "community",
    visibility: "public",
    owner_workspace_id: null,
    status: publishNow ? "published" : "draft",
  } as Record<string, unknown>;
  const cols = Object.keys(row);
  const job = (
    await db.query<{ id: string; hidden_at: string | null }>(
      `insert into public.jobs(${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")})
       returning id, hidden_at`,
      cols.map((c) => row[c]),
    )
  ).rows[0];
  try {
    const sub = (
      await db.query<{ id: string }>(
        `insert into public.job_submissions(job_id, submitter_hash, submitter_user_id, submitter_contact, relationship,
           right_to_share_at, status, possible_duplicate_of, ip_hash, reviewed_at)
         values ($1, $2, $3, $4, $5, now(), $6, $7, $8, $9) returning id`,
        [
          job.id,
          meta.submitterHash,
          meta.userId,
          meta.contact,
          meta.relationship,
          publishNow ? "published" : "pending",
          dupes[0]?.job_id ?? null,
          meta.ipHash,
          publishNow ? new Date() : null,
        ],
      )
    ).rows[0];
    return { kind: publishNow ? "published" : "pending", jobId: job.id, submissionId: sub.id, held: !!job.hidden_at };
  } catch (e) {
    await db.query("delete from public.jobs where id = $1", [job.id]);
    throw e;
  }
}
