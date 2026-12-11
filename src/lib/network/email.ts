// Recruiter Network emails (spec section 9): who sent it and why, a link to
// change email settings, and nothing that identifies a person before consent.
import type { Queryable } from "@/lib/db";
import type { EmailSender, OutgoingEmail } from "@/lib/email/sender";
import { escapeHtml } from "@/lib/email/templates";

export const NETWORK_TYPES = [
  "network_match_for_your_job",
  "network_match_for_your_candidate",
  "network_request",
  "network_accepted",
  "network_not_available",
  "network_revealed",
  "network_candidate_agreed",
  "network_candidate_declined",
  "network_thanks",
] as const;
export type NetworkType = (typeof NETWORK_TYPES)[number];

type Payload = { job_title?: string; city?: string | null; count?: number };

/** One plain sentence per notice; also used for the in-app notification list. */
export function networkNoticeText(type: string, p: Payload): string {
  const job = p.job_title ? `“${p.job_title}”` : "a role";
  const n = p.count ?? 1;
  switch (type) {
    case "network_match_for_your_job":
      return `${n === 1 ? "A recruiter on Vouch has a candidate" : `Recruiters on Vouch have ${n} candidates`} who match your ${job} role.`;
    case "network_match_for_your_candidate":
      return `A ${job} role${p.city ? ` in ${p.city}` : ""} matches ${n === 1 ? "1 of your candidates" : `${n} of your candidates`}.`;
    case "network_request":
      return `A recruiter asked for an introduction to one of your candidates for ${job}.`;
    case "network_accepted":
      return `Your introduction request for ${job} was accepted. The candidate is being asked for permission.`;
    case "network_not_available":
      return `The candidate for ${job} is not available.`;
    case "network_revealed":
      return `The candidate agreed. Their resume and contact details for ${job} are ready.`;
    case "network_candidate_agreed":
      return `Your candidate agreed to be introduced for ${job}.`;
    case "network_candidate_declined":
      return `Your candidate said no to the introduction for ${job}.`;
    case "network_thanks":
      return `A recruiter thanked you for an introduction for ${job}.`;
    default:
      return "There is news in your Recruiter Network inbox.";
  }
}

export function networkEmail(to: string, lines: string[], base: string): OutgoingEmail {
  const inbox = `${base}/recruiter/network`;
  const settings = `${base}/recruiter/network/settings`;
  const subject =
    lines.length === 1 ? lines[0].replace(/\.$/, "") : `${lines.length} updates from the Vouch Recruiter Network`;
  const html = `<!doctype html><html><body style="margin:0;background:#f8f6fc;font-family:Inter,system-ui,sans-serif;color:#23343b">
<div style="max-width:560px;margin:0 auto;padding:24px">
<p style="font-weight:700;font-size:18px;margin:0 0 16px">Vouch</p>
<div style="background:#fff;border-radius:12px;padding:24px">
<h1 style="font-size:20px;margin:0 0 12px">Recruiter Network</h1>
<ul style="padding-left:18px;line-height:1.6">${lines.map((l) => `<li>${escapeHtml(l)}</li>`).join("")}</ul>
<p><a href="${escapeHtml(inbox)}" style="display:inline-block;padding:10px 16px;border-radius:8px;background:#6d28d9;color:#fff;text-decoration:none;font-weight:600">Open your network inbox</a></p>
</div>
<p style="font-size:12px;color:#65646f;margin-top:16px;line-height:1.5">
Sent by Vouch because your workspace uses the Vouch Recruiter Network. Candidate details are shared only after the candidate agrees.<br>
<a href="${escapeHtml(settings)}" style="color:#65646f">Change or turn off these emails</a>
</p></div></body></html>`;
  const text = `Vouch Recruiter Network\n\n${lines.map((l) => `- ${l}`).join("\n")}\n\nOpen your network inbox: ${inbox}\n\nSent by Vouch because your workspace uses the Recruiter Network. Change or turn off these emails: ${settings}`;
  return { to, subject, html, text, headers: { "List-Unsubscribe": `<${settings}>` } };
}

type Row = { id: string; user_id: string; type: string; payload: Payload; email: string | null; suppressed: boolean };

/**
 * Sends network email notices. Instant ones one by one; daily-digest ones (from
 * before today) combined into one email per person.
 */
export async function deliverNetworkEmails(
  deps: { db: Queryable; sender: EmailSender; appUrl?: string },
  opts: { digest: boolean },
): Promise<{ sent: number; skipped: number }> {
  const base = (deps.appUrl ?? process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  const rows = await deps.db.query<Row>(
    `select n.id, n.user_id, n.type, n.payload, u.email,
            exists (select 1 from public.suppression_list s where s.contact_hash = public.contact_hash(u.email)) as suppressed
     from public.notifications n join public.users u on u.id = n.user_id and u.status = 'active'
     where n.channel = 'email' and n.delivery_status = 'pending' and n.type = any($1)
       and coalesce((n.payload->>'digest')::boolean, false) = $2
       -- the daily digest collects yesterday's notices; any run after midnight sends them once
       and (not $2 or n.created_at < date_trunc('day', now()))
     order by n.created_at limit 500`,
    [NETWORK_TYPES as unknown as string[], opts.digest],
  );
  const byUser = new Map<string, Row[]>();
  for (const r of rows.rows) {
    if (!r.email || r.suppressed) {
      await deps.db.query(
        "update public.notifications set delivery_status = 'skipped', last_error = 'no address or opted out' where id = $1",
        [r.id],
      );
      continue;
    }
    const key = opts.digest ? r.user_id : r.id;
    byUser.set(key, [...(byUser.get(key) ?? []), r]);
  }
  let sent = 0;
  let skipped = 0;
  for (const group of byUser.values()) {
    const email = networkEmail(
      group[0].email!,
      group.map((r) => networkNoticeText(r.type, r.payload)),
      base,
    );
    try {
      const res = await deps.sender.send(email);
      await deps.db.query(
        "update public.notifications set delivery_status = $2, sent_at = now(), attempts = attempts + 1, provider_message_id = $3 where id = any($1)",
        [group.map((r) => r.id), res.skipped ? "skipped" : "sent", res.id],
      );
      if (res.skipped) skipped += group.length;
      else sent += group.length;
    } catch (e) {
      await deps.db.query(
        "update public.notifications set delivery_status = 'failed', attempts = attempts + 1, last_error = $2 where id = any($1)",
        [group.map((r) => r.id), String((e as Error)?.message ?? e).slice(0, 500)],
      );
    }
  }
  return { sent, skipped };
}
