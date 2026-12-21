"use server";
import { redirect } from "next/navigation";
import { requireRecruiter } from "@/lib/auth/session";

export async function saveApplicationEmailMode(formData: FormData) {
  const { supabase } = await requireRecruiter();
  const mode = String(formData.get("mode") ?? "");
  if (!["instant", "daily", "off"].includes(mode)) redirect("/recruiter/email-settings?error=Choose%20an%20option");
  const { error } = await supabase.rpc("set_application_email_mode", { p_mode: mode });
  if (error) redirect(`/recruiter/email-settings?error=${encodeURIComponent(error.message)}`);
  redirect("/recruiter/email-settings?ok=Saved.");
}
