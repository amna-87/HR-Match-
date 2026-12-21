"use server";
// "Submit a job" (feature pack §5, D-050): public, account optional.
import { after } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getPool } from "@/lib/db";
import { privacyHash } from "@/lib/consent/hash";
import { signToken } from "@/lib/consent/tokens";
import { contactHash } from "@/lib/outreach/message";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { requestMeta } from "@/lib/server/context";
import { deviceId } from "@/lib/server/device";
import { sanitizeLine, sanitizeText } from "@/lib/security/sanitize";
import { AiUnavailableError } from "@/lib/parsing/claude";
import { parseJobText } from "@/lib/parsing/job";
import { basicParseJob } from "@/lib/parsing/basic-job";
import type { ParsedJob } from "@/lib/parsing/schemas";
import { parseSourcedForm } from "@/lib/jobs/sourced";
import { submitCommunityJob, type Duplicate } from "@/lib/jobs/community";
import { COMMUNITY_CONFIG } from "@/lib/matching/config";
import { scheduleJobMatching } from "@/lib/server/background";
import { getEmailSender } from "@/lib/email/sender";
import { jobSubmissionEmail } from "@/lib/email/messages";
import { appUrl, optOutUrls, sendLogged } from "@/lib/email/send";
import { track } from "@/lib/analytics";
import { jobPath } from "@/lib/slug";

export type ReadState = { parsed?: ParsedJob; error?: string; n?: number };
export type SubmitState = {
  error?: string;
  duplicates?: Duplicate[];
  done?: { live: boolean; held: boolean; path: string | null; manageUrl: string };
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Minimum seconds between opening the form and sending it: a simple bot check alongside the honeypot. */
const MIN_FILL_SECONDS = 3;

export async function readPosting(prev: ReadState, formData: FormData): Promise<ReadState> {
  const { ipHash } = await requestMeta();
  if (!(await checkRateLimit(getPool(), "submit_parse", ipHash ?? "unknown")))
    return { error: "Too many reads today. Fill in the form by hand instead." };
  const text = sanitizeText(String(formData.get("raw") ?? ""), COMMUNITY_CONFIG.maxPaste);
  if (text.length < 40) return { error: "Paste the whole job post (at least a few lines)." };
  const n = (prev.n ?? 0) + 1;
  try {
    return { parsed: await parseJobText(text), n };
  } catch (e) {
    if (!(e instanceof AiUnavailableError)) console.warn("[submit-job] AI read failed, using basic reader", e);
    return { parsed: basicParseJob(text), n };
  }
}

export async function submitJob(_prev: SubmitState, formData: FormData): Promise<SubmitState> {
  if (formData.get("website")) return { error: "Something went wrong. Please try again." }; // honeypot
  const started = Number(formData.get("started") ?? 0);
  if (!started || Date.now() - started < MIN_FILL_SECONDS * 1000)
    return { error: "That was very fast. Please check the details and send again." };
  if (formData.get("right_to_share") !== "on")
    return { error: "Please confirm you have the right to share this job and its contact details." };
  const relationship = String(formData.get("relationship") ?? "");
  if (relationship !== "employer" && relationship !== "sharing")
    return { error: "Tell us whether you're the employer or sharing a job you saw." };
  const contact = sanitizeLine(String(formData.get("submitter_contact") ?? ""), 320) || null;
  if (contact && !EMAIL_RE.test(contact) && contact.replace(/\D/g, "").length < 7)
    return { error: "Your contact should be an email address or a phone number, or leave it empty." };

  const parsed = parseSourcedForm(formData);
  if (!parsed.ok) return { error: parsed.state.error };

  const { user } = await getSession();
  const { ipHash } = await requestMeta();
  const device = await deviceId();
  const submitterHash = user
    ? privacyHash(`user:${user.id}`)!
    : contact
      ? contactHash(contact)!
      : privacyHash(`device:${device}`)!;
  const network = ipHash ?? privacyHash("unknown")!;
  const db = getPool();
  if (
    !(await checkRateLimit(db, "submit_job", `s:${submitterHash}`)) ||
    !(await checkRateLimit(db, "submit_job", `n:${network}`))
  )
    return { error: "You've shared a lot of jobs today. Please try again tomorrow." };

  const result = await submitCommunityJob(db, parsed.job, {
    relationship,
    submitterHash,
    userId: user?.id ?? null,
    contact,
    ipHash: network,
    notDuplicate: formData.get("not_duplicate") === "on",
  });
  if (result.kind === "duplicate") return { duplicates: result.duplicates };

  await track("job_submitted");
  const live = result.kind === "published" && !result.held;
  if (live) scheduleJobMatching(result.jobId);
  const token = signToken("job_submission", result.submissionId, "", new Date(Date.now() + 180 * 86400_000));
  const manageUrl = `${appUrl()}/submit-job/manage/${encodeURIComponent(token)}`;
  const { rows } = await db.query<{ title: string; location: string | null; public_number: number }>(
    "select title, location, public_number from public.jobs where id = $1",
    [result.jobId],
  );
  const path = live && rows[0] ? jobPath({ id: result.jobId, ...rows[0] }) : null;
  // the submitter gave this address so we can confirm and they can change or remove the job
  if (contact && EMAIL_RE.test(contact)) {
    const stop = optOutUrls(contact);
    after(() =>
      sendLogged(getPool(), getEmailSender(), {
        template: live ? "submission_approved" : "submission_received",
        to: contact,
        email: jobSubmissionEmail(
          live ? "approved" : "received",
          parsed.job.title,
          live ? `${appUrl()}${path}` : manageUrl,
          stop.page,
        ),
        oneClickUrl: stop.oneClick,
      })
        .then(() => undefined)
        .catch((e) => console.error("[submit-job] email failed", e)),
    );
  }
  return { done: { live, held: result.held, path, manageUrl } };
}
