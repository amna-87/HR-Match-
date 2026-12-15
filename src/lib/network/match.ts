// Recruiter Network matching (spec section 7, D-044). Trusted server code: runs
// when a job is saved/published and in the daily cron. Idempotent (unique job +
// person), capped per job and per person per week, and limited to people marked
// "can refer" in other workspaces that have the network on. Reuses the v1.0
// scoring (vector similarity, skill overlap, experience fit).
import type { Queryable } from "@/lib/db";
import type { EmbeddingProvider } from "@/lib/matching/embeddings";
import { prepareJobForRanking } from "@/lib/matching/engine";
import { scoreMatch } from "@/lib/matching/scoring";
import { NETWORK_CONFIG } from "@/lib/matching/config";
import { buildAnonymousSummary, cityOnly, type PoolPersonForSummary } from "./summary";

export interface NetworkDeps {
  db: Queryable;
  embedder: EmbeddingProvider;
  threshold?: number;
}

export interface NetworkRunResult {
  jobs: number;
  created: number;
}

type CandRow = PoolPersonForSummary & { id: string; workspace_id: string; similarity: number };

const ELIGIBLE_JOB = `
  j.status = 'published' and j.hidden_at is null and (j.expires_at is null or j.expires_at > now())
  and public.network_active(coalesce(j.owner_workspace_id, j.company_id))`;

/** Match one job (if eligible) against other workspaces' "can refer" people. */
export async function matchJobToNetwork(deps: NetworkDeps, jobId: string): Promise<number> {
  const meta = await deps.db.query<{ ws: string; title: string; location: string | null }>(
    `select coalesce(j.owner_workspace_id, j.company_id) as ws, j.title, j.location
     from public.jobs j where j.id = $1 and ${ELIGIBLE_JOB}`,
    [jobId],
  );
  const m = meta.rows[0];
  if (!m?.ws) return 0;
  const job = await prepareJobForRanking({ db: deps.db, embedder: deps.embedder }, jobId);
  if (!job) return 0;
  const existing = await deps.db.query<{ n: number }>(
    "select count(*)::int as n from public.network_matches where job_id = $1",
    [jobId],
  );
  const room = NETWORK_CONFIG.maxMatchesPerJob - (existing.rows[0]?.n ?? 0);
  if (room <= 0) {
    await deps.db.query("update public.jobs set network_matched_at = now() where id = $1", [jobId]);
    return 0;
  }
  const cands = await deps.db.query<CandRow>(
    `select p.id, p.workspace_id, p.full_name, p.headline, p.latest_title, p.latest_employer, p.location,
            p.experience_years::float8 as experience_years, p.skills, p.languages, p.experiences, p.education,
            (1 - (p.embedding operator(extensions.<=>) j.embedding))::float8 as similarity
     from public.pool_candidates p
     join public.jobs j on j.id = $1
     where j.embedding is not null and p.embedding is not null
       and p.can_refer and not p.do_not_contact
       and p.workspace_id <> $2 and public.network_active(p.workspace_id)
       -- hard filters: experience and (for on-site/hybrid jobs) a compatible city
       and p.experience_years >= coalesce(j.min_exp, 0)
       and (j.work_mode = 'remote' or j.location is null or btrim(j.location) = ''
            or (p.location is not null and (
                  lower(p.location) like '%' || lower(btrim(split_part(j.location, ',', 1))) || '%'
                  or lower(j.location) like '%' || lower(btrim(split_part(p.location, ',', 1))) || '%')))
       and not exists (select 1 from public.network_matches x where x.job_id = j.id and x.candidate_id = p.id)
       and (select count(*) from public.network_matches x
            where x.candidate_id = p.id and x.created_at > now() - interval '7 days') < $3
     order by p.embedding operator(extensions.<=>) j.embedding
     limit 60`,
    [jobId, m.ws, NETWORK_CONFIG.maxMatchesPerCandidatePerWeek],
  );
  const envThreshold = Number(process.env.NETWORK_MATCH_THRESHOLD);
  const threshold =
    deps.threshold ??
    (Number.isFinite(envThreshold) && process.env.NETWORK_MATCH_THRESHOLD
      ? envThreshold
      : NETWORK_CONFIG.matchThreshold);
  const scored = cands.rows
    .map((c) => ({
      c,
      s: scoreMatch(
        job,
        {
          id: c.id,
          experience_years: Number(c.experience_years) || 0,
          skills: (c.skills ?? []).map((x) => ({ skill: x, source: "parsed" as const, domain: null })),
          optedInDomains: [],
        },
        Number(c.similarity),
        deps.embedder.name,
      ),
    }))
    .filter((x) => x.s.score >= threshold)
    .sort((a, b) => b.s.score - a.s.score)
    .slice(0, room);

  const perSharing = new Map<string, number>();
  let created = 0;
  for (const { c, s } of scored) {
    const summary = buildAnonymousSummary(c, s.explanation);
    const ins = await deps.db.query<{ id: string }>(
      `insert into public.network_matches(job_id, requesting_workspace_id, candidate_id, sharing_workspace_id, score,
         score_breakdown, anonymous_summary, status)
       values ($1, $2, $3, $4, $5, $6, $7, 'notified')
       on conflict (job_id, candidate_id) do nothing returning id`,
      [jobId, m.ws, c.id, c.workspace_id, Math.min(100, s.score), JSON.stringify(s.breakdown), JSON.stringify(summary)],
    );
    if (!ins.rows[0]) continue;
    created++;
    perSharing.set(c.workspace_id, (perSharing.get(c.workspace_id) ?? 0) + 1);
    await deps.db.query("select public.write_audit('network.matched', 'network_matches', $1, $2)", [
      ins.rows[0].id,
      JSON.stringify({ job_id: jobId, score: s.score }),
    ]);
  }
  // one notice per workspace per run, not one per person
  const city = cityOnly(m.location);
  for (const [ws, n] of perSharing)
    await deps.db.query("select public.network_notify($1, 'network_match_for_your_candidate', $2)", [
      ws,
      JSON.stringify({ job_id: jobId, job_title: m.title, city, count: n }),
    ]);
  if (created)
    await deps.db.query("select public.network_notify($1, 'network_match_for_your_job', $2)", [
      m.ws,
      JSON.stringify({ job_id: jobId, job_title: m.title, count: created }),
    ]);
  await deps.db.query("update public.jobs set network_matched_at = now() where id = $1", [jobId]);
  return created;
}

/**
 * Daily/after-save run: jobs never matched, edited since their last run, or not
 * checked for a day (people newly marked "can refer" are picked up), then expiry.
 */
export async function runNetworkMatching(deps: NetworkDeps, opts: { limit?: number } = {}): Promise<NetworkRunResult> {
  await deps.db.query("select public.network_expire()");
  const jobs = await deps.db.query<{ id: string }>(
    `select j.id from public.jobs j
     where ${ELIGIBLE_JOB}
       and (j.network_matched_at is null or j.network_matched_at < j.updated_at
            or j.network_matched_at < now() - interval '20 hours')
     order by j.network_matched_at nulls first
     limit $1`,
    [opts.limit ?? 200],
  );
  let created = 0;
  for (const j of jobs.rows) {
    try {
      created += await matchJobToNetwork(deps, j.id);
    } catch (e) {
      console.error("[network] matching failed for job", j.id, e);
    }
  }
  return { jobs: jobs.rows.length, created };
}
