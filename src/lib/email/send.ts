import "server-only";
// One way to send feature-pack emails (§9): respects the global suppression list (except
// essential account/security emails), adds one-click unsubscribe headers, and logs the template,
// a hash of the recipient and the outcome (never the body).
import type { Queryable } from "@/lib/db";
import type { EmailSender } from "@/lib/email/sender";
import type { Email } from "@/lib/email/messages";
import { contactHash } from "@/lib/outreach/message";
import { signToken } from "@/lib/consent/tokens";

export type SendOutcome = "sent" | "skipped" | "suppressed" | "failed";

export const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");

/** Signed "stop these emails" links for an address (page + RFC 8058 one-click). */
export function optOutUrls(email: string, now = new Date()) {
  const hash = contactHash(email)!;
  const token = signToken("email_opt_out", hash, "", new Date(now.getTime() + 365 * 86400_000));
  return {
    page: `${appUrl()}/unsubscribe/email/${encodeURIComponent(token)}`,
    oneClick: `${appUrl()}/api/unsubscribe?token=${encodeURIComponent(token)}`,
  };
}

export async function sendLogged(
  db: Queryable,
  sender: EmailSender,
  opts: { template: string; to: string; email: Email; essential?: boolean; oneClickUrl?: string },
): Promise<SendOutcome> {
  const hash = contactHash(opts.to);
  if (!hash) return "failed";
  let outcome: SendOutcome;
  let error: string | null = null;
  if (!opts.essential) {
    const s = await db.query("select 1 from public.suppression_list where contact_hash = $1", [hash]);
    if (s.rows.length) outcome = "suppressed";
  }
  outcome ??= await (async () => {
    try {
      const r = await sender.send({
        to: opts.to,
        ...opts.email,
        headers: opts.oneClickUrl
          ? { "List-Unsubscribe": `<${opts.oneClickUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }
          : undefined,
      });
      return r.skipped ? "skipped" : "sent";
    } catch (e) {
      error = (e as Error).message.slice(0, 300);
      return "failed";
    }
  })();
  await db.query("insert into public.email_log(template, to_hash, status, error) values ($1, $2, $3, $4)", [
    opts.template,
    hash,
    outcome,
    error,
  ]);
  return outcome;
}
