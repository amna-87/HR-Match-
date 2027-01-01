"use server";
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireCandidate } from "@/lib/auth/session";
import { getPool } from "@/lib/db";
import { createServiceClient } from "@/lib/supabase/server";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { requestMeta } from "@/lib/server/context";
import { track } from "@/lib/analytics";
import { scheduleApplicationEmails, scheduleCandidateMatching } from "@/lib/server/background";
import { extractResumeText, MAX_SERVER_RESUME_BYTES, validateResumeFile } from "@/lib/parsing/extract-text";
import { computeExperienceYears, parseResumeText } from "@/lib/parsing/resume";
import { AiUnavailableError } from "@/lib/parsing/claude";
import { ProfileSchema } from "@/lib/profile-schema";
import { listFromForm, numOrNull } from "@/lib/utils";
import { sanitizeLine, sanitizeList } from "@/lib/security/sanitize";

const go = (path: string, key: "ok" | "error", msg: string): never =>
  redirect(`${path}?${key}=${encodeURIComponent(msg)}`);
const isRedirect = (e: unknown) =>
  !!e &&
  typeof e === "object" &&
  "digest" in e &&
  String((e as { digest: unknown }).digest).startsWith("NEXT_REDIRECT");

// ---------------------------------------------------------------------------
// Resume upload + AI parsing (M3). Parse failure falls back to manual entry.
// ---------------------------------------------------------------------------
export async function uploadResume(formData: FormData) {
  const { supabase, user, candidate } = await requireCandidate();
  if (!(await checkRateLimit(getPool(), "upload", user.id)))
    go("/candidate/profile", "error", "Too many uploads. Try again later.");
  const file = formData.get("resume");
  if (!(file instanceof File)) go("/candidate/profile", "error", "Choose a file to upload.");
  const bytes = new Uint8Array(await (file as File).arrayBuffer());
  const v = validateResumeFile((file as File).name, bytes, MAX_SERVER_RESUME_BYTES);
  if (!v.ok) go("/candidate/profile", "error", v.error);
  if (!v.ok) return;

  const path = `${user.id}/${randomUUID()}.${v.ext}`;
  const up = await supabase.storage.from("resumes").upload(path, bytes, { contentType: v.mime, upsert: false });
  if (up.error) {
    // Log the storage reason (no file name or contents) so a failure in production can be traced,
    // and show the person a short code they can pass on to support.
    const status = "statusCode" in up.error ? String((up.error as { statusCode?: unknown }).statusCode) : "";
    console.error("[resume-upload] storage error", { status, message: up.error.message });
    go("/candidate/profile", "error", uploadErrorMessage(status, up.error.message));
  }

  await supabase.from("resumes").update({ is_current: false }).eq("candidate_id", candidate.id);
  const { data: resume, error } = await supabase
    .from("resumes")
    .insert({
      candidate_id: candidate.id,
      storage_path: path,
      original_filename: sanitizeLine((file as File).name, 200),
      mime_type: v.mime,
      size_bytes: bytes.byteLength,
      parse_status: "processing",
    })
    .select("id")
    .single();
  if (error || !resume) go("/candidate/profile", "error", "Could not save the resume.");
  await track("resume_upload");

  try {
    const text = await extractResumeText(v.kind, bytes);
    if (text.trim().length < 50) throw new Error("We couldn't read text from this file (is it a scanned image?).");
    const parsed = await parseResumeText(text);
    await supabase
      .from("resumes")
      .update({ parsed_json: parsed, parse_status: "succeeded", parse_error: null })
      .eq("id", resume!.id);
    redirect(`/candidate/profile?review=${resume!.id}`);
  } catch (e) {
    if (isRedirect(e)) throw e;
    const msg =
      e instanceof AiUnavailableError
        ? "Automatic parsing is unavailable right now."
        : e instanceof Error
          ? e.message
          : "Parsing failed.";
    await supabase
      .from("resumes")
      .update({ parse_status: "failed", parse_error: msg.slice(0, 500) })
      .eq("id", resume!.id);
    go("/candidate/profile", "error", `${msg} Your file is saved — please fill in your profile below.`);
  }
}

/** A plain-language message for a storage failure, with a short code for support. */
function uploadErrorMessage(status: string, message: string): string {
  const m = message.toLowerCase();
  const code = `(code ${status || "?"}${m.includes("row-level security") ? "-RLS" : ""})`;
  if (m.includes("too large") || m.includes("exceeded") || status === "413")
    return `The file is too large. Please upload a PDF or DOCX under 4 MB. ${code}`;
  if (m.includes("mime") || m.includes("type") || status === "415")
    return `This file type isn't accepted. Please upload a PDF or DOCX. ${code}`;
  if (m.includes("jwt") || m.includes("expired") || m.includes("unauthorized") || status === "401")
    return `Your sign-in has expired. Please log in again and retry. ${code}`;
  return `We couldn't save your resume. Please try again in a minute; if it keeps happening, use the Feedback button and mention ${code}.`;
}

// ---------------------------------------------------------------------------
// Profile review/edit
// ---------------------------------------------------------------------------
export async function saveProfile(formData: FormData) {
  const { supabase, candidate } = await requireCandidate();
  let json: unknown;
  try {
    json = JSON.parse(String(formData.get("payload") ?? "{}"));
  } catch {
    go("/candidate/profile", "error", "Invalid form data.");
  }
  const parsed = ProfileSchema.safeParse(json);
  if (!parsed.success) go("/candidate/profile", "error", parsed.error.issues[0]?.message ?? "Please check the form.");
  const p = parsed.data!;
  const experience_years = computeExperienceYears(p.experiences);
  const { error } = await supabase.rpc("save_candidate_profile", { p: { ...p, experience_years } });
  if (error) go("/candidate/profile", "error", "Could not save your profile.");
  scheduleCandidateMatching(candidate.id);
  revalidatePath("/candidate");
  go("/candidate/profile", "ok", "Profile saved. We'll look for matching jobs.");
}

// ---------------------------------------------------------------------------
// Preferences, visibility, notifications
// ---------------------------------------------------------------------------
export async function savePreferences(formData: FormData) {
  const { supabase, candidate } = await requireCandidate();
  const modes = ["remote", "hybrid", "onsite"].filter((m) => formData.get(`mode_${m}`) === "on");
  const currency = String(formData.get("salary_currency") ?? "")
    .toUpperCase()
    .trim();
  const salaryMin = numOrNull(formData.get("salary_min"));
  const salaryMax = numOrNull(formData.get("salary_max"));
  if (salaryMin != null && salaryMax != null && salaryMin > salaryMax)
    go("/candidate/settings", "error", "Minimum salary is above maximum.");
  const { error } = await supabase
    .from("candidates")
    .update({
      desired_roles: sanitizeList(listFromForm(formData.get("desired_roles")), 15),
      industries: sanitizeList(listFromForm(formData.get("industries")), 15),
      preferred_locations: sanitizeList(listFromForm(formData.get("preferred_locations")), 15),
      work_mode_pref: modes,
      salary_min: salaryMin,
      salary_max: salaryMax,
      salary_currency: /^[A-Z]{3}$/.test(currency) ? currency : null,
      availability: sanitizeLine(String(formData.get("availability") ?? ""), 200) || null,
      open_to_work: formData.get("open_to_work") === "on",
      visibility_paused: formData.get("visibility_paused") === "on",
      match_emails_enabled: formData.get("match_emails_enabled") === "on",
      match_email_frequency: ["instant", "daily", "weekly"].includes(String(formData.get("match_email_frequency")))
        ? String(formData.get("match_email_frequency"))
        : "instant",
    })
    .eq("id", candidate.id);
  if (error) go("/candidate/settings", "error", "Could not save preferences.");
  scheduleCandidateMatching(candidate.id);
  go("/candidate/settings", "ok", "Preferences saved.");
}

export async function blockCompany(formData: FormData) {
  const { supabase, candidate } = await requireCandidate();
  const companyId = String(formData.get("company_id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(companyId)) go("/candidate/settings", "error", "Choose a company.");
  await supabase
    .from("blocked_companies")
    .upsert({ candidate_id: candidate.id, company_id: companyId }, { onConflict: "candidate_id,company_id" });
  // pending suggestions for that company are dropped on the next matching run
  await supabase.from("candidates").update({ needs_matching: true }).eq("id", candidate.id);
  scheduleCandidateMatching(candidate.id);
  go("/candidate/settings", "ok", "Company blocked. They will never see your profile.");
}

export async function unblockCompany(formData: FormData) {
  const { supabase, candidate } = await requireCandidate();
  await supabase
    .from("blocked_companies")
    .delete()
    .eq("candidate_id", candidate.id)
    .eq("id", String(formData.get("id") ?? ""));
  go("/candidate/settings", "ok", "Company unblocked.");
}

// ---------------------------------------------------------------------------
// Consent: approve / decline matches, redistribution opt-in
// ---------------------------------------------------------------------------
export async function respondToMatch(formData: FormData) {
  const { supabase } = await requireCandidate();
  const matchId = String(formData.get("match_id") ?? "");
  const decision = String(formData.get("decision") ?? "");
  if (!["approve", "decline", "view"].includes(decision)) go("/candidate", "error", "Invalid choice.");
  const { ipHash, uaHash } = await requestMeta();
  const { data, error } = await supabase.rpc("respond_to_match", {
    p_match_id: matchId,
    p_decision: decision,
    p_ip_hash: ipHash,
    p_ua_hash: uaHash,
  });
  if (error) go("/candidate", "error", error.message);
  const status = (data as { status: string })?.status;
  if (status === "applied") {
    scheduleApplicationEmails((data as { application_id?: string })?.application_id);
    await track("application");
  }
  revalidatePath("/candidate");
  go(
    "/candidate",
    "ok",
    status === "applied"
      ? "Application sent."
      : status === "declined"
        ? "Match declined."
        : status === "expired"
          ? "That match had expired."
          : "Updated.",
  );
}

export async function setRedistribution(formData: FormData) {
  const { supabase, candidate } = await requireCandidate();
  const { ipHash, uaHash } = await requestMeta();
  const { error } = await supabase.rpc("set_redistribution_consent", {
    p_id: String(formData.get("id") ?? ""),
    p_status: String(formData.get("status") ?? ""),
    p_ip_hash: ipHash,
    p_ua_hash: uaHash,
  });
  if (error) go("/candidate", "error", error.message);
  scheduleCandidateMatching(candidate.id);
  go("/candidate", "ok", "Visibility updated.");
}

export async function markNotificationsRead() {
  const { supabase, user } = await requireCandidate();
  await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("user_id", user.id)
    .is("read_at", null);
  revalidatePath("/candidate");
}

// ---------------------------------------------------------------------------
// Profiles a recruiter uploaded for this person (D-022): claim (merge) or delete
// ---------------------------------------------------------------------------
export async function claimUploadedProfile(formData: FormData) {
  const { supabase, candidate } = await requireCandidate();
  const { error } = await supabase.rpc("claim_uploaded_profile", { p_candidate_id: String(formData.get("id") ?? "") });
  if (error) go("/candidate", "error", error.message);
  scheduleCandidateMatching(candidate.id);
  revalidatePath("/candidate");
  go("/candidate/profile", "ok", "Added to your profile. Check it over — we're now looking for matching jobs.");
}

export async function deleteUploadedProfile(formData: FormData) {
  const { supabase } = await requireCandidate();
  const { data: paths, error } = await supabase.rpc("delete_uploaded_profile", {
    p_candidate_id: String(formData.get("id") ?? ""),
  });
  if (error) go("/candidate", "error", error.message);
  if ((paths as string[] | null)?.length)
    await createServiceClient()
      .storage.from("resumes")
      .remove(paths as string[]);
  revalidatePath("/candidate");
  go("/candidate", "ok", "Deleted. The recruiter's copy of your resume is gone.");
}

// ---------------------------------------------------------------------------
// Privacy: account deletion (export is /api/candidate/export)
// ---------------------------------------------------------------------------
export async function deleteAccount(formData: FormData) {
  const { supabase, user } = await requireCandidate();
  if (String(formData.get("confirm") ?? "") !== "DELETE")
    go("/candidate/privacy", "error", 'Type "DELETE" to confirm.');
  const service = createServiceClient();
  await getPool().query("select public.erase_invitations_for_email($1)", [user.email ?? ""]);
  // profiles recruiters uploaded for this verified email (D-022)
  // full user record from Auth (the session only carries token claims)
  const {
    data: { user: authUser },
  } = await supabase.auth.getUser();
  if (authUser?.email_confirmed_at && user.email) {
    const up = await getPool().query<{ paths: string[] }>(
      "select public.erase_uploaded_profiles_for_email($1) as paths",
      [user.email],
    );
    const upPaths = up.rows[0]?.paths ?? [];
    if (upPaths.length) await service.storage.from("resumes").remove(upPaths);
  }
  const { rows } = await getPool().query<{ paths: string[] }>("select public.erase_user($1) as paths", [user.id]);
  const paths = rows[0]?.paths ?? [];
  if (paths.length) await service.storage.from("resumes").remove(paths);
  await service.auth.admin.deleteUser(user.id);
  await supabase.auth.signOut();
  redirect("/?ok=" + encodeURIComponent("Your account and data have been deleted."));
}

// ---------------------------------------------------------------------------
// Introductions: a recruiter asked to be introduced to you for a job (D-030)
// ---------------------------------------------------------------------------
export async function answerIntroduction(formData: FormData) {
  const { supabase } = await requireCandidate();
  const accept = formData.get("decision") === "accept";
  const { error } = await supabase.rpc("answer_introduction_as_person", {
    p_id: String(formData.get("id") ?? ""),
    p_accept: accept,
  });
  if (error) go("/candidate", "error", error.message);
  revalidatePath("/candidate");
  go(
    "/candidate",
    "ok",
    accept ? "Done. The recruiter can now see your profile and contact you." : "Declined. They won't see your details.",
  );
}

// ---------------------------------------------------------------------------
// §1 (D-048): the candidate's own, private application tracking
// ---------------------------------------------------------------------------
export async function markApplicationClosed(formData: FormData) {
  const { supabase, candidate } = await requireCandidate();
  const id = String(formData.get("application_id") ?? "");
  const closed = formData.get("closed") !== "false";
  const { error } = closed
    ? await supabase
        .from("application_candidate_marks")
        .upsert({ application_id: id, candidate_id: candidate.id }, { onConflict: "application_id" })
    : await supabase.from("application_candidate_marks").delete().eq("application_id", id);
  if (error) go("/candidate#applications", "error", "Could not update that application.");
  revalidatePath("/candidate");
  go("/candidate#applications", "ok", closed ? "Marked as closed. Only you see this." : "Re-opened.");
}

const EXTERNAL_STATUSES = ["applied", "interview", "offer", "hired", "closed", "no_response"];

/** "I applied" on a job that sends people to an external apply page (Vouch can't see the outcome). */
export async function trackExternalApplication(formData: FormData) {
  const { supabase, candidate } = await requireCandidate();
  const jobId = String(formData.get("job_id") ?? "");
  const status = String(formData.get("status") ?? "applied");
  const back = String(formData.get("back") ?? "/candidate#applications");
  if (!EXTERNAL_STATUSES.includes(status)) go(back, "error", "Invalid status.");
  if (formData.get("remove") === "true") {
    await supabase.from("external_applications").delete().eq("job_id", jobId).eq("candidate_id", candidate.id);
  } else {
    const { error } = await supabase
      .from("external_applications")
      .upsert({ candidate_id: candidate.id, job_id: jobId, status }, { onConflict: "candidate_id,job_id" });
    if (error) go(back, "error", "Could not save that.");
  }
  revalidatePath("/candidate");
  go(back, "ok", "Saved to your applications. Only you see this.");
}
