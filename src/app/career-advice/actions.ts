"use server";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/session";
import { getPool } from "@/lib/db";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { sanitizeLine, sanitizeText } from "@/lib/security/sanitize";
import { HELP_LABEL, HELP_OPTIONS, consultationInbox, type HelpOption } from "@/lib/consultation/terms";
import { getEmailSender } from "@/lib/email/sender";
import { consultationOwnerEmail, consultationReceivedEmail } from "@/lib/email/messages";
import { appUrl, sendLogged } from "@/lib/email/send";
import { track } from "@/lib/analytics";

const back = (key: "error" | "ok", msg: string): never =>
  redirect(`/career-advice?${key}=${encodeURIComponent(msg)}#request`);

export async function requestConsultation(formData: FormData) {
  const { user } = await requireRole("candidate");
  const name = sanitizeLine(String(formData.get("name") ?? ""), 200);
  const contact = sanitizeLine(String(formData.get("contact") ?? ""), 320);
  const targetRole = sanitizeLine(String(formData.get("target_role") ?? ""), 200) || null;
  const details = sanitizeText(String(formData.get("details") ?? ""), 3000) || null;
  const preferred = sanitizeLine(String(formData.get("preferred_time") ?? ""), 300) || null;
  const help = formData
    .getAll("help_with")
    .map(String)
    .filter((h): h is HelpOption => HELP_OPTIONS.some(([v]) => v === h));
  if (!name) back("error", "Please add your name.");
  if (contact.length < 3) back("error", "Please add an email or WhatsApp number so we can reply.");
  if (!help.length && !details) back("error", "Tell us what you'd like help with.");
  const db = getPool();
  if (!(await checkRateLimit(db, "consultation", user.id)))
    back("error", "You've sent several requests today. We'll be in touch.");
  const cand = (await db.query<{ id: string }>("select id from public.candidates where user_id = $1", [user.id]))
    .rows[0];
  await db.query(
    `insert into public.consultation_requests(user_id, candidate_id, name, contact, target_role, help_with, details,
       share_resume, preferred_time) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      user.id,
      cand?.id ?? null,
      name,
      contact,
      targetRole,
      help,
      details,
      formData.get("share_resume") === "on",
      preferred,
    ],
  );
  await track("consultation_request");
  const helpText = help.map((h) => HELP_LABEL[h]).join("; ") || "see details";
  const sender = getEmailSender();
  after(async () => {
    try {
      if (user.email)
        await sendLogged(getPool(), sender, {
          template: "consultation_received",
          to: user.email,
          email: consultationReceivedEmail(name, helpText, `${appUrl()}/career-advice`),
          essential: true, // a reply to their own request
        });
      const inbox = consultationInbox();
      if (inbox)
        await sendLogged(getPool(), sender, {
          template: "consultation_owner",
          to: inbox,
          // no resume content in the email: the owner opens it in admin
          email: consultationOwnerEmail(
            [
              `Name: ${name}`,
              `Target role: ${targetRole ?? "not given"}`,
              `Help with: ${helpText}`,
              `Preferred time: ${preferred ?? "any"}`,
            ],
            `${appUrl()}/admin/consultations`,
          ),
          essential: true,
        });
    } catch (e) {
      console.error("[consultation] emails failed", e);
    }
  });
  back("ok", "Thanks! We've received your request and will reply within two working days.");
}
