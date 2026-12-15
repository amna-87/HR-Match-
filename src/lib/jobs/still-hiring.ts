import "server-only";
// §2: 21 days after posting (or the last confirmation), ask the poster once whether the job is still open.
import type { Queryable } from "@/lib/db";
import type { EmailSender } from "@/lib/email/sender";
import { signToken } from "@/lib/consent/tokens";
import { stillHiringEmail } from "@/lib/email/messages";
import { appUrl, optOutUrls, sendLogged } from "@/lib/email/send";

export async function runStillHiring(deps: { db: Queryable; sender: EmailSender }, limit = 50) {
  const due = await deps.db.query<{ job_id: string; title: string; email: string; user_id: string }>(
    "select job_id, title, email, user_id from public.still_hiring_due($1)",
    [limit],
  );
  let asked = 0;
  for (const j of due.rows) {
    const token = signToken("job_still_hiring", j.job_id, j.user_id, new Date(Date.now() + 14 * 86400_000));
    const stop = optOutUrls(j.email);
    // in-app the dashboard shows "Still hiring?" too, so mark as asked even if the email is suppressed
    await sendLogged(deps.db, deps.sender, {
      template: "still_hiring",
      to: j.email,
      email: stillHiringEmail(j.title, `${appUrl()}/still-hiring/${encodeURIComponent(token)}`, stop.page),
      oneClickUrl: stop.oneClick,
    });
    await deps.db.query("update public.jobs set still_hiring_asked_at = now() where id = $1", [j.job_id]);
    asked++;
  }
  return { asked };
}
