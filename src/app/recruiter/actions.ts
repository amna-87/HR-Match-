"use server";
import { redirect } from "next/navigation";
import { CLOSED_REASONS, STAGE_VALUES, isClosedStage } from "@/lib/applications/status";
import { revalidatePath } from "next/cache";
import { requireRecruiter } from "@/lib/auth/session";
import { getPool } from "@/lib/db";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { scheduleApplicationEmails, scheduleEmailDelivery, scheduleJobMatching } from "@/lib/server/background";
import { getEmailSender } from "@/lib/email/sender";
import { recruiterInvitationEmail } from "@/lib/email/templates";
import { parseJobText } from "@/lib/parsing/job";
import { basicParseJob } from "@/lib/parsing/basic-job";
import { AiUnavailableError } from "@/lib/parsing/claude";
import type { ParsedJob } from "@/lib/parsing/schemas";
import { JobFormSchema, detailInputs, detailRow } from "@/lib/job-schema";
import { findSimilarJobs, imageFields, insertSourcedJob, parseSourcedForm, sourcedRow } from "@/lib/jobs/sourced";
import { audit } from "@/lib/server/context";
import type { SaveState } from "@/lib/job-values";
import { safeHttpUrl, sanitizeLine, sanitizeList, sanitizeText } from "@/lib/security/sanitize";
import { listFromForm, numOrNull } from "@/lib/utils";

const go = (path: string, key: "ok" | "error", msg: string): never =>
  redirect(`${path}${path.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(msg)}`);

export async function createCompany(formData: FormData) {
  const { supabase, profile, user } = await requireRecruiter();
  const kind = formData.get("kind") === "personal" ? "personal" : "company";
  const fallback = `${user.name || profile.email.split("@")[0]}'s workspace`;
  const name = sanitizeLine(String(formData.get("name") ?? ""), 200) || (kind === "personal" ? fallback : "");
  if (!name) go("/recruiter", "error", "Company name is required.");
  const { error } = await supabase.rpc("create_workspace", {
    p_kind: kind,
    p_name: name,
    p_website: safeHttpUrl(String(formData.get("website") ?? "")),
    p_description: sanitizeText(String(formData.get("description") ?? ""), 3000) || null,
    p_size: sanitizeLine(String(formData.get("size") ?? ""), 50) || null,
    p_location: sanitizeLine(String(formData.get("location") ?? ""), 200) || null,
  });
  if (error) go("/recruiter", "error", error.message);
  go("/recruiter", "ok", "Workspace created. You can now post jobs and build your talent pool.");
}

export async function updateCompany(formData: FormData) {
  const { supabase, company, isCompanyAdmin } = await requireRecruiter();
  if (!company || !isCompanyAdmin) go("/recruiter/company", "error", "Only workspace admins can edit the workspace.");
  const { error } = await supabase
    .from("companies")
    .update({
      name: sanitizeLine(String(formData.get("name") ?? ""), 200),
      website: safeHttpUrl(String(formData.get("website") ?? "")),
      description: sanitizeText(String(formData.get("description") ?? ""), 3000) || null,
      size: sanitizeLine(String(formData.get("size") ?? ""), 50) || null,
      location: sanitizeLine(String(formData.get("location") ?? ""), 200) || null,
      show_name_on_vetted_badge: formData.get("show_name_on_vetted_badge") === "on",
      kind: formData.get("kind") === "personal" ? "personal" : "company",
    })
    .eq("id", company!.id);
  if (error) go("/recruiter/company", "error", error.message);
  go("/recruiter/company", "ok", "Workspace updated.");
}

export async function inviteRecruiter(formData: FormData) {
  const { supabase, user, company, isCompanyAdmin } = await requireRecruiter();
  if (!company || !isCompanyAdmin) go("/recruiter/company", "error", "Only company admins can invite recruiters.");
  if (!(await checkRateLimit(getPool(), "invite", user.id)))
    go("/recruiter/company", "error", "Too many invitations. Try again later.");
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  const role = formData.get("role") === "admin" ? "admin" : "recruiter";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) go("/recruiter/company", "error", "Enter a valid email address.");
  const { error } = await supabase.rpc("invite_recruiter", { p_company_id: company!.id, p_email: email, p_role: role });
  if (error) go("/recruiter/company", "error", error.message);
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  const mail = recruiterInvitationEmail(
    company!.name,
    role,
    `${base}/signup?role=recruiter&email=${encodeURIComponent(email)}`,
    `${base}/login?next=/recruiter`,
  );
  try {
    const sent = await getEmailSender().send({ to: email, ...mail });
    if (sent.skipped) {
      go(
        "/recruiter/company",
        "ok",
        `Invitation created. Email sending isn't set up yet, so tell ${email} to sign up as a recruiter with this address.`,
      );
    }
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e) throw e;
    go(
      "/recruiter/company",
      "ok",
      `Invitation created, but the email couldn't be sent. Ask ${email} to sign up as a recruiter with this address.`,
    );
  }
  go("/recruiter/company", "ok", `Invitation sent to ${email}.`);
}

export async function revokeInvitation(formData: FormData) {
  const { supabase } = await requireRecruiter();
  const { error } = await supabase.rpc("revoke_invitation", { p_invitation_id: String(formData.get("id") ?? "") });
  if (error) go("/recruiter/company", "error", error.message);
  go("/recruiter/company", "ok", "Invitation revoked.");
}

export async function acceptInvitation(formData: FormData) {
  const { supabase } = await requireRecruiter();
  const { error } = await supabase.rpc("accept_invitation", { p_invitation_id: String(formData.get("id") ?? "") });
  if (error) go("/recruiter", "error", error.message);
  revalidatePath("/recruiter");
  go("/recruiter", "ok", "You've joined the company.");
}

export async function removeMember(formData: FormData) {
  const { supabase, company } = await requireRecruiter();
  await supabase
    .from("company_members")
    .delete()
    .eq("id", String(formData.get("id") ?? ""))
    .eq("company_id", company?.id ?? "");
  go("/recruiter/company", "ok", "Recruiter removed.");
}

// ---------------------------------------------------------------------------
// Paste-to-structure: returns extracted fields to pre-fill the form. Nothing is published here.
// ---------------------------------------------------------------------------
export type ExtractState = { parsed?: ParsedJob; error?: string };

export async function extractJob(_prev: ExtractState, formData: FormData): Promise<ExtractState> {
  const { user } = await requireRecruiter();
  if (!(await checkRateLimit(getPool(), "parse", user.id))) return { error: "Too many extractions. Try again later." };
  const text = sanitizeText(String(formData.get("raw") ?? ""), 30000);
  if (text.length < 40) return { error: "Paste the full job posting text." };
  try {
    return { parsed: await parseJobText(text) };
  } catch (e) {
    // AI off or failing: fall back to the offline reader (the user reviews every field).
    if (!(e instanceof AiUnavailableError)) console.warn("[jobs] AI extraction failed, using basic reader", e);
    return { parsed: basicParseJob(text) };
  }
}

function jobFromForm(formData: FormData) {
  return JobFormSchema.safeParse({
    title: String(formData.get("title") ?? ""),
    description_summary: String(formData.get("description_summary") ?? ""),
    required_skills: listFromForm(formData.get("required_skills")),
    nice_skills: listFromForm(formData.get("nice_skills")),
    required_certifications: listFromForm(formData.get("required_certifications")),
    domains: listFromForm(formData.get("domains")),
    min_exp: numOrNull(formData.get("min_exp")),
    max_exp: numOrNull(formData.get("max_exp")),
    location: String(formData.get("location") ?? ""),
    work_mode: String(formData.get("work_mode") ?? "onsite"),
    employment_type: String(formData.get("employment_type") ?? "full_time"),
    salary_min: numOrNull(formData.get("salary_min")),
    salary_max: numOrNull(formData.get("salary_max")),
    salary_currency: String(formData.get("salary_currency") ?? ""),
    ...detailInputs(formData),
    expires_at: String(formData.get("expires_at") ?? ""),
    source_name: String(formData.get("source_name") ?? ""),
    source_url: String(formData.get("source_url") ?? ""),
    source_company_name: String(formData.get("source_company_name") ?? ""),
    apply_method: String(formData.get("apply_method") || "platform"),
    apply_target: String(formData.get("apply_target") ?? ""),
    apply_instructions: String(formData.get("apply_instructions") ?? ""),
  });
}

export async function saveJob(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const { supabase, company } = await requireRecruiter();
  if (!company) return { error: "Create your company first." };
  const id = String(formData.get("id") ?? "");
  const publish = formData.get("intent") === "publish";
  const parsed = jobFromForm(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Please check the form." };
  const j = parsed.data;
  const row = {
    title: j.title,
    description_summary: j.description_summary,
    required_skills: j.required_skills,
    nice_skills: j.nice_skills,
    required_certifications: j.required_certifications,
    domains: j.domains,
    min_exp: j.min_exp,
    max_exp: j.max_exp,
    location: j.location,
    work_mode: j.work_mode,
    employment_type: j.employment_type,
    salary_min: j.salary_min,
    salary_max: j.salary_max,
    salary_currency: j.salary_currency,
    ...detailRow(j),
    expires_at: j.expires_at,
    apply_method: "platform" as const,
    apply_instructions: j.apply_instructions,
    ...imageFields(formData, company!.id),
    ...(publish ? { status: "published" as const } : {}),
  };
  const res = id
    ? await supabase.from("jobs").update(row).eq("id", id).select("id, status").single()
    : await supabase
        .from("jobs")
        .insert({ ...row, company_id: company!.id, source_type: "verified", status: publish ? "published" : "draft" })
        .select("id, status")
        .single();
  if (res.error || !res.data) return { error: res.error?.message ?? "Could not save the job." };
  if (res.data!.status === "published") scheduleJobMatching(res.data!.id);
  revalidatePath("/recruiter");
  return go(`/recruiter/jobs/${res.data!.id}`, "ok", publish ? "Job published. Matching has started." : "Job saved.");
}

export async function setJobStatus(formData: FormData) {
  const { supabase } = await requireRecruiter();
  const id = String(formData.get("id") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!["draft", "published", "paused", "closed"].includes(status))
    go(`/recruiter/jobs/${id}`, "error", "Invalid status.");
  const { error } = await supabase.from("jobs").update({ status }).eq("id", id);
  if (error) go(`/recruiter/jobs/${id}`, "error", error.message);
  if (status === "published") scheduleJobMatching(id);
  go(`/recruiter/jobs/${id}`, "ok", `Job ${status}.`);
}

export async function changeStage(formData: FormData) {
  const { supabase } = await requireRecruiter();
  const id = String(formData.get("application_id") ?? "");
  const stage = String(formData.get("stage") ?? "");
  const back = String(formData.get("back") ?? `/recruiter/applications/${id}`);
  if (!STAGE_VALUES.includes(stage)) go(back, "error", "Invalid stage.");
  const reason = String(formData.get("closed_reason") ?? "");
  const closed_reason = isClosedStage(stage) && CLOSED_REASONS.some(([r]) => r === reason) ? reason : null;
  const { error } = await supabase.from("applications").update({ stage, closed_reason }).eq("id", id);
  if (error) go(back, "error", error.message);
  scheduleApplicationEmails(id);
  go(back.startsWith("/recruiter/") ? back : `/recruiter/applications/${id}`, "ok", "Stage updated.");
}

export async function submitFeedback(formData: FormData) {
  const { supabase } = await requireRecruiter();
  const applicationId = String(formData.get("application_id") ?? "");
  const back = `/recruiter/applications/${applicationId}`;
  const outcome = String(formData.get("outcome") ?? "");
  if (!["not_a_fit", "good_fit_different_role"].includes(outcome)) go(back, "error", "Choose an outcome.");
  const domains = sanitizeList(listFromForm(formData.get("suggested_domains")), 5, 60).map((d) => d.toLowerCase());
  if (outcome === "good_fit_different_role" && !domains.length)
    go(back, "error", "Add at least one suggested role or domain.");
  const rating = numOrNull(formData.get("rating"));
  const { error } = await supabase.from("interview_feedback").insert({
    application_id: applicationId,
    outcome,
    strengths: sanitizeList(listFromForm(formData.get("strengths")), 10, 80),
    growth_areas: sanitizeList(listFromForm(formData.get("growth_areas")), 10, 120),
    suggested_domains: domains,
    rating: rating && rating >= 1 && rating <= 5 ? Math.round(rating) : null,
    private_note: sanitizeText(String(formData.get("private_note") ?? ""), 5000) || null,
  });
  if (error) go(back, "error", error.message);
  if (outcome === "good_fit_different_role") scheduleEmailDelivery();
  go(
    back,
    "ok",
    outcome === "good_fit_different_role"
      ? "Feedback saved. The candidate will be asked whether to share their strengths."
      : "Feedback saved.",
  );
}

// ---------------------------------------------------------------------------
// Jobs from other sources, kept in the recruiter's own workspace (addendum 4, D-028)
// ---------------------------------------------------------------------------
export async function saveWorkspaceJob(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const { supabase, company, user, profile } = await requireRecruiter();
  const publicBoard = profile.role === "admin" && formData.get("public_board") === "on";
  if (!company) return { error: "Set up your workspace first." };
  const p = parseSourcedForm(formData);
  if (!p.ok) return p.state;
  const j = p.job;
  const id = String(formData.get("id") ?? "");
  const publish = formData.get("intent") === "publish";
  if (formData.get("allow_duplicate") !== "on") {
    const d = await findSimilarJobs(j, company.id, id || undefined);
    if (d?.length) return { error: "This looks like a job that is already listed.", duplicates: d };
  }
  let jobId = id;
  if (id) {
    const { error } = await supabase
      .from("jobs")
      .update({
        ...sourcedRow(j),
        ...imageFields(formData, company.id),
        ...(publish ? { status: "published" as const } : {}),
        ...(publicBoard ? { visibility: "public" as const, public_requested_at: null } : {}),
      })
      .eq("id", id);
    if (error) return { error: error.message };
  } else {
    const r = await insertSourcedJob(supabase, j, {
      ownerWorkspaceId: company.id,
      origin: "pasted",
      publish,
      publicBoard,
      image: imageFields(formData, company.id),
    });
    if (r.error || !r.id) return { error: r.error ?? "Could not save." };
    jobId = r.id;
    await audit(user.id, "recruiter", "workspace.sourced_job_created", "jobs", jobId, { source_name: j.source_name });
  }
  if (publish && publicBoard) scheduleJobMatching(jobId);
  revalidatePath("/recruiter");
  return go(
    `/recruiter/jobs/${jobId}`,
    "ok",
    publish
      ? publicBoard
        ? "Job published on the public board."
        : "Job saved and open in your workspace."
      : "Draft saved.",
  );
}

/** "Still open?" — extends the job by 30 days (re-opens it if it expired). */
export async function confirmJobOpen(formData: FormData) {
  const { supabase } = await requireRecruiter();
  const id = String(formData.get("id") ?? "");
  const back = String(formData.get("back") ?? "/recruiter");
  const { error } = await supabase.rpc("confirm_job_open", { p_job_id: id });
  if (error) go(back, "error", error.message);
  revalidatePath("/recruiter");
  go(back, "ok", "Thanks, the job stays open for another 30 days.");
}

/** Ask Vouch to put a workspace job on the public board (admins review it). */
export async function requestPublicBoard(formData: FormData) {
  const { supabase } = await requireRecruiter();
  const id = String(formData.get("id") ?? "");
  const { error } = await supabase.rpc("request_job_public", { p_job_id: id });
  if (error) go(`/recruiter/jobs/${id}`, "error", error.message);
  go(`/recruiter/jobs/${id}`, "ok", "Requested. A Vouch admin will review it for the public job board.");
}

/** §2: verify the company when the signed-in admin's confirmed email is on its website's domain. */
export async function verifyCompanyByDomain(formData: FormData) {
  const { supabase, company } = await requireRecruiter();
  const id = String(formData.get("company_id") ?? "");
  if (!company || company.id !== id) go("/recruiter/company", "error", "Workspace not found.");
  const { data, error } = await supabase.rpc("verify_company_by_domain", { p_company_id: id });
  if (error) go("/recruiter/company", "error", error.message);
  if (!data)
    go(
      "/recruiter/company",
      "error",
      "Your email isn't on your website's domain yet. Add your company website above, sign in with your work email, or ask Vouch to verify you.",
    );
  revalidatePath("/jobs");
  go("/recruiter/company", "ok", "Verified. Your jobs now show “Employer verified”.");
}
