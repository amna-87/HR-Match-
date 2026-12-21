"use server";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { getEmailSender } from "@/lib/email/sender";
import { takedownAckEmail } from "@/lib/email/messages";
import { sendLogged } from "@/lib/email/send";
import { getPool } from "@/lib/db";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { requestMeta } from "@/lib/server/context";
import { sanitizeLine, sanitizeText } from "@/lib/security/sanitize";

export async function submitTakedown(formData: FormData) {
  const { ip } = await requestMeta();
  const back = (q: string) => redirect(`/takedown?${q}`);
  if (formData.get("website")) back("ok=Thanks"); // honeypot
  if (!(await checkRateLimit(getPool(), "takedown", ip)))
    back("error=" + encodeURIComponent("Too many requests. Try again later."));
  const jobId = String(formData.get("job_id") ?? "");
  const contact = sanitizeLine(String(formData.get("contact") ?? ""), 320);
  const reason = sanitizeText(String(formData.get("reason") ?? ""), 5000);
  const reference = sanitizeLine(String(formData.get("reference") ?? ""), 500);
  if (contact.length < 3 || !reason) back("error=" + encodeURIComponent("Please include a contact and a reason."));
  const job = /^[0-9a-f-]{36}$/i.test(jobId)
    ? ((
        await getPool().query<{ id: string; title: string }>("select id, title from public.jobs where id = $1", [jobId])
      ).rows[0] ?? null)
    : null;
  const validJob = job?.id ?? null;
  await getPool().query(
    "insert into public.takedown_requests(job_id, job_reference, requester_contact, reason) values ($1, $2, $3, $4)",
    [validJob, reference || null, contact, reason],
  );
  // §9: acknowledge by email when the contact given is an email address (the requester typed it in for this)
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact)) {
    const listing = job?.title ?? (reference || "the listing you named");
    after(() =>
      sendLogged(getPool(), getEmailSender(), {
        template: "takedown_ack",
        to: contact,
        email: takedownAckEmail(listing),
      })
        .then(() => undefined)
        .catch((e) => console.error("[takedown] ack failed", e)),
    );
  }
  back("ok=" + encodeURIComponent("Thanks — we've received your request and will review it promptly."));
}
