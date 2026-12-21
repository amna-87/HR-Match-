"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/session";

export async function markSiteFeedbackRead(formData: FormData) {
  const { supabase } = await requireRole("admin");
  await supabase
    .from("site_feedback")
    .update({ status: "read" })
    .eq("id", String(formData.get("id") ?? ""));
  revalidatePath("/admin/insights");
}
