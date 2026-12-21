"use server";
import { redirect } from "next/navigation";
import { getPool } from "@/lib/db";
import { verifyToken } from "@/lib/consent/tokens";
import { audit } from "@/lib/server/context";

export async function withdrawSubmission(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  const v = verifyToken(token, ["job_submission"]);
  if (!v.ok) redirect("/jobs");
  const job = (await getPool().query<{ j: string | null }>("select public.withdraw_submission($1) as j", [v.payload.s]))
    .rows[0]?.j;
  await audit(null, "submitter", "submission.withdrawn", "job_submissions", v.payload.s, { job_id: job ?? null });
  redirect(
    `/submit-job/manage/${encodeURIComponent(token)}?ok=${encodeURIComponent("Removed. Thank you for keeping Vouch up to date.")}`,
  );
}
