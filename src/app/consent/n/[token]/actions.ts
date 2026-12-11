"use server";
// The person's answer to a Recruiter Network introduction (D-044). No login:
// the link's token is the key; only its SHA-256 hash is ever stored or sent.
import { createHash } from "node:crypto";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requestMeta } from "@/lib/server/context";

export async function answerNetworkConsent(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) redirect("/");
  const agree = formData.get("decision") === "yes";
  const removeMe = !agree && formData.get("remove_me") === "on";
  const hash = createHash("sha256").update(token).digest("hex");
  const meta = await requestMeta();
  const supabase = await createClient();
  const { error } = await supabase.rpc("network_consent_answer", {
    p_token_hash: hash,
    p_agree: agree,
    p_remove_me: removeMe,
    p_ip_hash: meta.ipHash,
    p_ua_hash: meta.uaHash,
  });
  const base = `/consent/n/${token}`;
  if (error) redirect(`${base}?error=${encodeURIComponent(error.message)}`);
  redirect(`${base}?done=${agree ? "yes" : removeMe ? "removed" : "no"}`);
}
