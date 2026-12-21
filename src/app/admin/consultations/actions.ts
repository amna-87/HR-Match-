"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/session";
import { getPool } from "@/lib/db";
import { audit } from "@/lib/server/context";
import { sanitizeLine, sanitizeText } from "@/lib/security/sanitize";
import { STATUSES } from "@/lib/consultation/terms";
import { getEmailSender } from "@/lib/email/sender";
import { consultationConfirmedEmail } from "@/lib/email/messages";
import { appUrl, sendLogged } from "@/lib/email/send";

const go = (key: "ok" | "error", msg: string): never =>
  redirect(`/admin/consultations?${key}=${encodeURIComponent(msg)}`);

export async function updateConsultation(formData: FormData) {
  const { user } = await requireRole("admin");
  const id = String(formData.get("id") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!(STATUSES as readonly string[]).includes(status)) go("error", "Choose a status.");
  const when = String(formData.get("scheduled_for") ?? "");
  const scheduled = when ? new Date(when) : null;
  if (scheduled && Number.isNaN(scheduled.getTime())) go("error", "That date doesn't look right.");
  const notes = sanitizeText(String(formData.get("admin_notes") ?? ""), 5000) || null;
  const r = await getPool().query<{ email: string }>(
    `update public.consultation_requests c set status = $2, scheduled_for = $3, admin_notes = $4
       from public.users u where c.id = $1 and u.id = c.user_id returning u.email`,
    [id, status, scheduled, notes],
  );
  if (!r.rows[0]) go("error", "Request not found.");
  await audit(user.id, "admin", "consultation.updated", "consultation_requests", id, { status });
  const payment = sanitizeLine(String(formData.get("payment") ?? ""), 300);
  if (formData.get("send_confirmation") === "on") {
    if (!scheduled || !payment) go("error", "Saved. To send the confirmation, add the time and payment details.");
    await sendLogged(getPool(), getEmailSender(), {
      template: "consultation_confirmed",
      to: r.rows[0].email, // the account's own address
      email: consultationConfirmedEmail(
        scheduled!.toLocaleString("en-GB", { dateStyle: "full", timeStyle: "short", timeZone: "UTC" }) + " (UTC)",
        payment,
        `${appUrl()}/career-advice`,
      ),
      essential: true,
    });
    go("ok", "Saved and confirmation sent.");
  }
  revalidatePath("/admin/consultations");
  go("ok", "Saved.");
}

export async function savePrice(formData: FormData) {
  const { supabase } = await requireRole("admin");
  const id = String(formData.get("id") ?? "");
  const row = {
    name: sanitizeLine(String(formData.get("name") ?? ""), 120),
    description: sanitizeText(String(formData.get("description") ?? ""), 600) || null,
    price_text: sanitizeLine(String(formData.get("price_text") ?? ""), 80) || "Price on request",
    sort: Number(formData.get("sort") ?? 0) || 0,
    active: formData.get("active") === "on",
  };
  if (!row.name) go("error", "Give the service a name.");
  const { error } = id
    ? await supabase.from("consultation_prices").update(row).eq("id", id)
    : await supabase.from("consultation_prices").insert(row);
  if (error) go("error", error.message);
  revalidatePath("/career-advice");
  go("ok", "Price list saved.");
}
