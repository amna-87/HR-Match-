"use server";
// Report a job as fake / filled / scam / wrong info (feature pack §2, D-047). One tap, no login.
// Only hashes of the device cookie (or account) and network are stored; rate limited on both.
import { getSession } from "@/lib/auth/session";
import { getPool } from "@/lib/db";
import { privacyHash } from "@/lib/consent/hash";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { requestMeta } from "@/lib/server/context";
import { sanitizeText } from "@/lib/security/sanitize";
import { track } from "@/lib/analytics";
import { deviceId } from "@/lib/server/device";

export type ReportState = { ok?: boolean; error?: string };
const REASONS = ["fake", "filled", "scam", "wrong_info"] as const;

export async function reportJob(_prev: ReportState, formData: FormData): Promise<ReportState> {
  const jobId = String(formData.get("job_id") ?? "");
  const reason = String(formData.get("reason") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(jobId)) return { error: "Job not found." };
  if (!(REASONS as readonly string[]).includes(reason)) return { error: "Choose what's wrong." };
  const note = sanitizeText(String(formData.get("note") ?? ""), 500);

  const device = await deviceId();
  const { user } = await getSession();
  const { ipHash } = await requestMeta();
  // a signed-in person counts once however many devices they use
  const reporter = privacyHash(user ? `user:${user.id}` : `device:${device}`)!;
  const network = ipHash ?? privacyHash("unknown")!;
  const db = getPool();
  if (!(await checkRateLimit(db, "report", `r:${reporter}`)) || !(await checkRateLimit(db, "report", `n:${network}`)))
    return { error: "You've sent a lot of reports today. Please try again tomorrow." };
  try {
    await db.query("select public.report_job($1, $2, $3, $4, $5)", [jobId, reason, note || null, reporter, network]);
  } catch {
    return { error: "This job is no longer listed." };
  }
  await track("report");
  return { ok: true };
}
