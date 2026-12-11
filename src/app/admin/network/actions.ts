"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/session";
import { sanitizeText } from "@/lib/security/sanitize";

const back = (k: "ok" | "error", m: string): never => redirect(`/admin/network?${k}=${encodeURIComponent(m)}`);

export async function setNetworkSuspension(formData: FormData) {
  const { supabase } = await requireRole("admin");
  const suspend = formData.get("suspend") === "true";
  const { error } = await supabase.rpc("admin_network_suspend", {
    p_ws: String(formData.get("workspace_id") ?? ""),
    p_suspend: suspend,
    p_reason: sanitizeText(String(formData.get("reason") ?? ""), 300) || null,
  });
  if (error) back("error", error.message);
  revalidatePath("/admin/network");
  back(
    "ok",
    suspend ? "Network access suspended; open matches cancelled." : "Network access restored and any pause lifted.",
  );
}

export async function resolveNetworkReport(formData: FormData) {
  const { supabase } = await requireRole("admin");
  const { error } = await supabase.rpc("admin_network_resolve_report", { p_id: String(formData.get("id") ?? "") });
  if (error) back("error", error.message);
  back("ok", "Report resolved.");
}
