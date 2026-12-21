"use server";
// Feature pack §10 (D-054): site feedback and the anonymous return-visit count.
import { getPool } from "@/lib/db";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { requestMeta } from "@/lib/server/context";
import { sanitizeLine, sanitizeText } from "@/lib/security/sanitize";
import { track } from "@/lib/analytics";

export type FeedbackState = { ok?: boolean; error?: string };

export async function sendSiteFeedback(_prev: FeedbackState, formData: FormData): Promise<FeedbackState> {
  if (formData.get("website")) return { ok: true }; // honeypot
  const message = sanitizeText(String(formData.get("message") ?? ""), 1000);
  if (message.length < 2) return { error: "Please write a few words." };
  const email = sanitizeLine(String(formData.get("email") ?? ""), 320) || null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "That email doesn't look right." };
  const page = sanitizeLine(String(formData.get("page") ?? ""), 200).replace(/[?#].*$/, "") || null; // path only
  const { ipHash } = await requestMeta();
  if (!(await checkRateLimit(getPool(), "site_feedback", ipHash ?? "unknown")))
    return { error: "Thanks, we've had a lot from you today. Please try again tomorrow." };
  await getPool().query("insert into public.site_feedback(message, email, page) values ($1, $2, $3)", [
    message,
    email,
    page,
  ]);
  await track("feedback");
  return { ok: true };
}

/** Counted once a day per browser when the last visit was 1-7 days ago. No id is sent or stored. */
export async function countReturnVisit(): Promise<void> {
  await track("return_visit");
}
