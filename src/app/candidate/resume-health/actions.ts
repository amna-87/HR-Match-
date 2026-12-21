"use server";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/session";
import { getPool } from "@/lib/db";
import { createServiceClient } from "@/lib/supabase/server";
import { sanitizeLine } from "@/lib/security/sanitize";
import { RESUME_REPORT_CONFIG } from "@/lib/matching/config";
import { buildReport, loadResumeFacts } from "@/lib/resume-health/report";
import { getEmailSender } from "@/lib/email/sender";
import { resumeReportReadyEmail } from "@/lib/email/messages";
import { appUrl, optOutUrls, sendLogged } from "@/lib/email/send";
import { track } from "@/lib/analytics";

const back = (key: "error" | "ok", msg: string): never =>
  redirect(`/candidate/resume-health?${key}=${encodeURIComponent(msg)}`);

export async function generateResumeReport(formData: FormData) {
  const { user } = await requireRole("candidate");
  const role = sanitizeLine(String(formData.get("target_role") ?? ""), 200) || null;
  const jobIdRaw = String(formData.get("job_id") ?? "");
  const jobId = /^[0-9a-f-]{36}$/i.test(jobIdRaw) ? jobIdRaw : null;
  const db = getPool();
  const used = (
    await db.query<{ n: number }>(
      `select count(*)::int as n from public.resume_reports
        where user_id = $1 and created_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc'`,
      [user.id],
    )
  ).rows[0].n;
  if (used >= RESUME_REPORT_CONFIG.perMonth)
    back("error", `You've used your ${RESUME_REPORT_CONFIG.perMonth} free reports this month. More next month.`);

  const loaded = await loadResumeFacts(db, user.id, { role, jobId }, async (path) => {
    const { data, error } = await createServiceClient().storage.from("resumes").download(path);
    if (error || !data) throw new Error(error?.message ?? "missing file");
    return new Uint8Array(await data.arrayBuffer());
  });
  if (!loaded) back("error", "Upload your resume first, then check its health.");
  const report = await buildReport(loaded!.facts);
  let id: string;
  try {
    id = (
      await db.query<{ id: string }>("select public.save_resume_report($1, $2, $3, $4, $5, $6::jsonb, $7, $8) as id", [
        user.id,
        loaded!.candidateId,
        role ?? loaded!.facts.target?.label ?? null,
        jobId,
        report.score,
        JSON.stringify(report.tips),
        report.aiUsed,
        RESUME_REPORT_CONFIG.perMonth,
      ])
    ).rows[0].id;
  } catch {
    return back("error", "You've used your free reports this month.");
  }
  await track("resume_report");
  // the candidate's own account email (never an address from the resume: rule 2)
  if (user.email) {
    const email = user.email;
    const stop = optOutUrls(email);
    after(() =>
      sendLogged(getPool(), getEmailSender(), {
        template: "resume_report_ready",
        to: email,
        email: resumeReportReadyEmail(
          report.score,
          report.tips.slice(0, 3).map((t) => t.tip),
          `${appUrl()}/candidate/resume-health/${id}`,
          stop.page,
        ),
        oneClickUrl: stop.oneClick,
      })
        .then(() => undefined)
        .catch((e) => console.error("[resume-health] email failed", e)),
    );
  }
  redirect(`/candidate/resume-health/${id}`);
}

export async function deleteResumeReport(formData: FormData) {
  const { supabase } = await requireRole("candidate");
  await supabase
    .from("resume_reports")
    .delete()
    .eq("id", String(formData.get("id") ?? ""));
  back("ok", "Report deleted.");
}
