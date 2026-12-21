import "server-only";
// §9 account emails: welcome (candidate / recruiter) and new-application emails for posters
// (each one, daily summary, or off). All go to the account's own address; none carry
// candidate details. Sent right after the triggering action, with the daily cron catching up.
import type { Queryable } from "@/lib/db";
import type { EmailSender } from "@/lib/email/sender";
import { newApplicationsEmail, welcomeCandidateEmail, welcomeRecruiterEmail } from "@/lib/email/messages";
import { appUrl, optOutUrls, sendLogged } from "@/lib/email/send";

export async function runWelcomeEmails(deps: { db: Queryable; sender: EmailSender }, limit = 100) {
  const { rows } = await deps.db.query<{ user_id: string; email: string; role: string; full_name: string | null }>(
    "select user_id, email, role, full_name from public.welcome_due($1)",
    [limit],
  );
  for (const r of rows) {
    // mark first so a slow or failing provider never causes a second welcome
    await deps.db.query("select public.mark_welcomed($1)", [r.user_id]);
    const stop = optOutUrls(r.email);
    await sendLogged(deps.db, deps.sender, {
      template: r.role === "recruiter" ? "welcome_recruiter" : "welcome_candidate",
      to: r.email,
      email:
        r.role === "recruiter"
          ? welcomeRecruiterEmail(r.full_name, appUrl(), stop.page)
          : welcomeCandidateEmail(r.full_name, appUrl(), stop.page),
      oneClickUrl: stop.oneClick,
    });
  }
  return { welcomed: rows.length };
}

/** "instant" runs after each application; "daily" runs from the daily cron. "off" posters are marked without email. */
export async function runPosterApplicationEmails(
  deps: { db: Queryable; sender: EmailSender },
  mode: "instant" | "daily",
) {
  const off = await deps.db.query<{ application_id: string }>(
    "select application_id from public.new_applications_for_posters('off', 1000)",
  );
  if (off.rows.length)
    await deps.db.query("update public.applications set poster_notified_at = now() where id = any($1::uuid[])", [
      off.rows.map((r) => r.application_id),
    ]);
  const { rows } = await deps.db.query<{ application_id: string; poster_id: string; email: string; job_title: string }>(
    "select application_id, poster_id, email, job_title from public.new_applications_for_posters($1, 1000)",
    [mode],
  );
  const byPoster = new Map<string, { email: string; ids: string[]; jobs: Map<string, number> }>();
  for (const r of rows) {
    const g = byPoster.get(r.poster_id) ?? { email: r.email, ids: [] as string[], jobs: new Map<string, number>() };
    g.ids.push(r.application_id);
    g.jobs.set(r.job_title, (g.jobs.get(r.job_title) ?? 0) + 1);
    byPoster.set(r.poster_id, g);
  }
  for (const g of byPoster.values()) {
    await deps.db.query("update public.applications set poster_notified_at = now() where id = any($1::uuid[])", [
      g.ids,
    ]);
    const stop = optOutUrls(g.email);
    await sendLogged(deps.db, deps.sender, {
      template: mode === "daily" ? "recruiter_digest" : "recruiter_new_application",
      to: g.email,
      email: newApplicationsEmail(
        g.ids.length,
        [...g.jobs].map(([t, n]) => `${t}: ${n} new`),
        `${appUrl()}/recruiter`,
        `${appUrl()}/recruiter/email-settings`,
        stop.page,
        mode === "daily",
      ),
      oneClickUrl: stop.oneClick,
    });
  }
  return { posters: byPoster.size, applications: rows.length, off: off.rows.length };
}
