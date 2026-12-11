"use server";
// Recruiter Network actions (D-044). Every rule is enforced in the database
// functions; these actions only collect input, create consent links and
// redirect with a message.
import { createHash, randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireRecruiter } from "@/lib/auth/session";
import { getPool } from "@/lib/db";
import { getEmailSender } from "@/lib/email/sender";
import { sanitizeText } from "@/lib/security/sanitize";
import { NETWORK_CONFIG } from "@/lib/matching/config";
import { consentEmail, consentMessage } from "@/lib/network/consent";

const go = (path: string, key: "ok" | "error", msg: string): never => {
  const [base, hash] = path.split("#");
  return redirect(`${base}${base.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(msg)}${hash ? `#${hash}` : ""}`);
};
const str = (fd: FormData, k: string) => String(fd.get(k) ?? "");
const safeBack = (fd: FormData, fallback: string) => {
  const b = str(fd, "back");
  return b.startsWith("/recruiter/") ? b : fallback;
};
const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");

/** A fresh single-use consent link: the token goes to the person, only its hash is stored. */
function newToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: createHash("sha256").update(token).digest("hex"), url: `${appUrl()}/consent/n/${token}` };
}

export async function saveNetworkSettings(formData: FormData) {
  const { supabase, company } = await requireRecruiter();
  if (!company) go("/recruiter", "error", "Set up your workspace first.");
  const enabled = formData.get("enabled") === "on";
  const accepted = formData.get("accept_terms") === "on";
  const mode = str(formData, "email_mode");
  const { error } = await supabase.rpc("network_set_settings", {
    p_ws: company!.id,
    p_enabled: enabled,
    p_terms_version: accepted ? NETWORK_CONFIG.termsVersion : null,
    p_email_mode: ["instant", "daily", "off"].includes(mode) ? mode : null,
  });
  if (error) go("/recruiter/network/settings", "error", error.message);
  revalidatePath("/recruiter/network");
  go(
    "/recruiter/network/settings",
    "ok",
    enabled ? "Recruiter Network is on. Mark people as “can refer” in your talent pool to share them." : "Saved.",
  );
}

export async function setCanRefer(formData: FormData) {
  const { supabase } = await requireRecruiter();
  const ids = formData.getAll("ids").map(String).filter(Boolean).slice(0, 500);
  const back = safeBack(formData, "/recruiter/talent");
  if (!ids.length) go(back, "error", "Select at least one profile.");
  const value = str(formData, "value") === "true";
  const { data, error } = await supabase.rpc("network_set_can_refer", { p_ids: ids, p_value: value });
  if (error) go(back, "error", error.message);
  revalidatePath("/recruiter/talent");
  const n = Number(data) || 0;
  go(
    back,
    "ok",
    value
      ? `${n} profile${n === 1 ? "" : "s"} can now be referred through the network. People marked do-not-contact are never shared.`
      : `${n} profile${n === 1 ? "" : "s"} no longer shared. Open requests for them were cancelled.`,
  );
}

export async function requestNetworkIntro(formData: FormData) {
  const { supabase } = await requireRecruiter();
  const back = safeBack(formData, "/recruiter/network");
  const { error } = await supabase.rpc("network_request", {
    p_match_id: str(formData, "match_id"),
    p_note: sanitizeText(str(formData, "note"), 1000) || null,
  });
  if (error) go(back, "error", error.message);
  revalidatePath("/recruiter/network");
  go(back, "ok", "Introduction requested. The other recruiter decides first, then the candidate is asked.");
}

export async function withdrawNetworkRequest(formData: FormData) {
  const { supabase } = await requireRecruiter();
  const back = safeBack(formData, "/recruiter/network");
  const { error } = await supabase.rpc("network_withdraw", { p_match_id: str(formData, "match_id") });
  if (error) go(back, "error", error.message);
  go(back, "ok", "Request withdrawn.");
}

export type DecideState = { error?: string; message?: string; link?: string; email?: string | null; matchId?: string };

async function consentFor(matchId: string, link: string) {
  const { supabase, company, user } = await requireRecruiter();
  const { data } = await supabase.rpc("network_matches_for_my_pool", { p_ws: company!.id });
  const row = (
    (data ?? []) as {
      match_id: string;
      candidate_id: string;
      candidate_name: string | null;
      job_title: string;
      job_location: string | null;
      hiring_company: string | null;
      requester: string | null;
    }[]
  ).find((r) => r.match_id === matchId);
  if (!row) return null;
  const { data: person } = await supabase
    .from("pool_candidates")
    .select("contact_email")
    .eq("id", row.candidate_id)
    .maybeSingle();
  return {
    text: consentMessage({
      personName: row.candidate_name,
      recruiterName: user.name,
      workspace: company!.name,
      jobTitle: row.job_title,
      city: row.job_location,
      hiringCompany: row.hiring_company,
      requester: row.requester,
      link,
      days: NETWORK_CONFIG.consentDays,
    }),
    email: (person?.contact_email as string | null) ?? null,
  };
}

/** Accept (creates the consent link and message) or decline a request. */
export async function decideNetworkRequest(_prev: DecideState, formData: FormData): Promise<DecideState> {
  const { supabase } = await requireRecruiter();
  const matchId = str(formData, "match_id");
  const accept = str(formData, "decision") === "accept";
  const note = sanitizeText(str(formData, "note"), 1000) || null;
  const t = accept ? newToken() : null;
  const { error } = await supabase.rpc("network_decide", {
    p_match_id: matchId,
    p_accept: accept,
    p_note: note,
    p_token_hash: t?.hash ?? null,
  });
  if (error) return { error: error.message };
  revalidatePath("/recruiter/network");
  if (!accept || !t)
    go(
      safeBack(formData, "/recruiter/network?tab=candidates"),
      "ok",
      "Declined. The other recruiter only sees “not available”.",
    );
  const msg = await consentFor(matchId, t!.url);
  return { message: msg?.text, link: t!.url, email: msg?.email ?? null, matchId };
}

/** A new link (the old one stops working), e.g. if the first message was lost. */
export async function renewConsentLink(_prev: DecideState, formData: FormData): Promise<DecideState> {
  const { supabase } = await requireRecruiter();
  const matchId = str(formData, "match_id");
  const t = newToken();
  const { error } = await supabase.rpc("network_new_consent_link", { p_match_id: matchId, p_token_hash: t.hash });
  if (error) return { error: error.message };
  const msg = await consentFor(matchId, t.url);
  return { message: msg?.text, link: t.url, email: msg?.email ?? null, matchId };
}

export async function markConsentSent(matchId: string) {
  const { supabase } = await requireRecruiter();
  await supabase.rpc("network_mark_consent_sent", { p_match_id: matchId, p_channel: "copy" });
  revalidatePath("/recruiter/network");
}

/**
 * Email the consent message to the person's own address (only when outreach email
 * is enabled and the address is not on the suppression list).
 */
export async function emailConsent(matchId: string, message: string): Promise<{ ok: boolean; error?: string }> {
  const { supabase, user, company } = await requireRecruiter();
  if (process.env.OUTREACH_EMAIL_ENABLED !== "true")
    return { ok: false, error: "Email sending is not set up yet. Copy the message instead." };
  const { data } = await supabase.rpc("network_matches_for_my_pool", { p_ws: company!.id });
  const row = ((data ?? []) as { match_id: string; candidate_id: string; status: string; job_title: string }[]).find(
    (r) => r.match_id === matchId,
  );
  if (!row || row.status !== "candidate_pending")
    return { ok: false, error: "This request is no longer waiting for the candidate." };
  const r = await getPool().query<{ email: string | null; suppressed: boolean }>(
    `select p.contact_email as email,
            exists (select 1 from public.suppression_list s where s.contact_hash = public.contact_hash(p.contact_email)) as suppressed
     from public.pool_candidates p where p.id = $1 and p.workspace_id = $2 and not p.do_not_contact`,
    [row.candidate_id, company!.id],
  );
  const to = r.rows[0];
  if (!to?.email || to.suppressed)
    return { ok: false, error: "No email address on file, or the person opted out. Use another channel." };
  try {
    await getEmailSender().send(consentEmail(to.email, sanitizeText(message, 3000), company!.name, user.name));
  } catch {
    return { ok: false, error: "The email could not be sent. Copy the message instead." };
  }
  await supabase.rpc("network_mark_consent_sent", { p_match_id: matchId, p_channel: "email" });
  revalidatePath("/recruiter/network");
  return { ok: true };
}

export async function thankRecruiter(formData: FormData) {
  const { supabase } = await requireRecruiter();
  const back = safeBack(formData, "/recruiter/network");
  const { error } = await supabase.rpc("network_thank", { p_match_id: str(formData, "match_id") });
  if (error) go(back, "error", error.message);
  go(back, "ok", "Thank-you sent.");
}

export async function setNetworkOutcome(formData: FormData) {
  const { supabase } = await requireRecruiter();
  const back = safeBack(formData, "/recruiter/network");
  const outcome = str(formData, "outcome");
  if (!["interviewing", "hired", "not_hired"].includes(outcome)) go(back, "error", "Choose an outcome.");
  const { error } = await supabase.rpc("network_set_outcome", {
    p_match_id: str(formData, "match_id"),
    p_outcome: outcome,
  });
  if (error) go(back, "error", error.message);
  go(back, "ok", "Saved.");
}

export async function reportNetworkMatch(formData: FormData) {
  const { supabase } = await requireRecruiter();
  const back = safeBack(formData, "/recruiter/network");
  const reason = sanitizeText(str(formData, "reason"), 1000);
  if (reason.length < 3) go(back, "error", "Tell us briefly what went wrong.");
  const { error } = await supabase.rpc("network_report", { p_match_id: str(formData, "match_id"), p_reason: reason });
  if (error) go(back, "error", error.message);
  go(back, "ok", "Thanks. A Vouch admin will review this report.");
}
