"use server";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/session";

/** Turn hiring on for the signed-in job seeker's own account (D-056). */
export async function enableHiring(formData: FormData) {
  const { supabase } = await requireRole("candidate");
  if (formData.get("understood") !== "on")
    redirect(`/account/hiring?error=${encodeURIComponent("Please tick the box to confirm.")}`);
  const { error } = await supabase.rpc("enable_hiring");
  if (error) redirect(`/account/hiring?error=${encodeURIComponent(error.message)}`);
  redirect("/recruiter?ok=" + encodeURIComponent("Hiring is on. Set up your workspace to post your first job."));
}
