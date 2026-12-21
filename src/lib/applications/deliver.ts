import "server-only";
// §1/§9: candidate emails about their own applications (received + status changes), and the
// 7-day recruiter nudge. The database queues updates; this sends them, logged, respecting
// the suppression list. Called right after an action and caught up by the daily cron.
import type { Queryable } from "@/lib/db";
import type { EmailSender } from "@/lib/email/sender";
import { applicationReceivedEmail, applicationStatusEmail, recruiterReminderEmail } from "@/lib/email/messages";
import { appUrl, optOutUrls, sendLogged } from "@/lib/email/send";
import { candidateStatus, closedReasonText, isClosedStage } from "@/lib/applications/status";

type Pending = {
  id: string;
  kind: "received" | "status";
  stage: string;
  closed_reason: string | null;
  email: string | null;
  job_title: string;
  company: string | null;
};

export async function deliverApplicationUpdates(
  deps: { db: Queryable; sender: EmailSender },
  opts: { applicationId?: string; limit?: number } = {},
) {
  // claimed candidates only: the email is the account's own address, never one parsed from a resume (rule 2)
  const { rows } = await deps.db.query<Pending>(
    `select u.id, u.kind, u.stage::text as stage, a.closed_reason, us.email, j.title as job_title,
            coalesce(co.name, j.source_company_name) as company
       from public.application_updates u
       join public.applications a on a.id = u.application_id
       join public.candidates c on c.id = a.candidate_id
       left join public.users us on us.id = c.user_id and us.status = 'active'
       join public.jobs j on j.id = a.job_id
       left join public.companies co on co.id = j.company_id
      where u.sent_at is null and ($1::uuid is null or u.application_id = $1)
      order by u.created_at
      limit $2
      for update of u skip locked`,
    [opts.applicationId ?? null, opts.limit ?? 100],
  );
  let sent = 0;
  for (const r of rows) {
    let outcome = "no_address";
    if (r.email) {
      const stop = optOutUrls(r.email);
      const company = r.company ?? "The employer";
      const url = `${appUrl()}/candidate#applications`;
      const email =
        r.kind === "received"
          ? applicationReceivedEmail(r.job_title, company, url, stop.page)
          : applicationStatusEmail(
              r.job_title,
              company,
              candidateStatus(r.stage),
              isClosedStage(r.stage) ? closedReasonText(r.closed_reason) : null,
              url,
              stop.page,
            );
      outcome = await sendLogged(deps.db, deps.sender, {
        template: r.kind === "received" ? "application_received" : "application_status",
        to: r.email,
        email,
        oneClickUrl: stop.oneClick,
      });
      if (outcome === "sent" || outcome === "skipped") sent++;
    }
    await deps.db.query("update public.application_updates set sent_at = now(), outcome = $2 where id = $1", [
      r.id,
      outcome,
    ]);
  }
  return { processed: rows.length, sent };
}

/** One reminder per poster listing their applications still "received" after 7 days; each application nudges once. */
export async function runRecruiterNudges(deps: { db: Queryable; sender: EmailSender }) {
  const { rows } = await deps.db.query<{ application_id: string; job_title: string; email: string }>(
    "select application_id, job_title, email from public.applications_needing_nudge(500)",
  );
  const byPoster = new Map<string, { ids: string[]; titles: Map<string, number> }>();
  for (const r of rows) {
    const g = byPoster.get(r.email) ?? { ids: [] as string[], titles: new Map<string, number>() };
    g.ids.push(r.application_id);
    g.titles.set(r.job_title, (g.titles.get(r.job_title) ?? 0) + 1);
    byPoster.set(r.email, g);
  }
  for (const [email, g] of byPoster) {
    const stop = optOutUrls(email);
    const lines = [...g.titles].map(([t, n]) => `${t}: ${n} waiting`);
    await sendLogged(deps.db, deps.sender, {
      template: "recruiter_reminder",
      to: email,
      email: recruiterReminderEmail(g.ids.length, lines, `${appUrl()}/recruiter`, stop.page),
      oneClickUrl: stop.oneClick,
    });
    await deps.db.query("update public.applications set nudged_at = now() where id = any($1::uuid[])", [g.ids]);
  }
  return { posters: byPoster.size, applications: rows.length };
}
