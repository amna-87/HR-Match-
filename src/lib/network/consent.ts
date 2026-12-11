// Consent message for the Recruiter Network (spec sections 4.7 and 9): plain
// language, who is asking, for what job, that saying no has no consequences and
// that nothing is shared unless the person says yes.
import type { OutgoingEmail } from "@/lib/email/sender";
import { escapeHtml } from "@/lib/email/templates";

export function consentMessage(p: {
  personName: string | null;
  recruiterName: string | null;
  workspace: string;
  jobTitle: string;
  city: string | null;
  hiringCompany: string | null;
  requester: string | null;
  link: string;
  days: number;
}): string {
  const first = p.personName?.trim().split(/\s+/)[0];
  const me = p.recruiterName ? `${p.recruiterName} from ${p.workspace}` : p.workspace;
  const city = p.city ? ` in ${p.city.split(",")[0].trim()}` : "";
  const company = p.hiringCompany ? ` at ${p.hiringCompany}` : "";
  const asking = p.requester ? `A recruiter at ${p.requester}` : "Another recruiter on Vouch";
  return [
    `Hi${first ? ` ${first}` : ""}, this is ${me}.`,
    `${asking} is hiring for a ${p.jobTitle} role${company}${city} and thinks you could be a good fit. They would like to see your resume and contact you.`,
    `Nothing is shared unless you say yes, and saying no has no consequences.`,
    `Please answer here (the link works for ${p.days} days): ${p.link}`,
  ].join("\n\n");
}

export function consentEmail(
  to: string,
  message: string,
  workspace: string,
  recruiterName: string | null,
): OutgoingEmail {
  const from = recruiterName ? `${recruiterName} (${workspace})` : workspace;
  const link = message.match(/https?:\/\/\S+/)?.[0] ?? "";
  const html = `<!doctype html><html><body style="margin:0;background:#f8f6fc;font-family:Inter,system-ui,sans-serif;color:#23343b">
<div style="max-width:560px;margin:0 auto;padding:24px">
<div style="background:#fff;border-radius:12px;padding:24px;line-height:1.6">
${message
  .split("\n\n")
  .map(
    (p) => `<p>${escapeHtml(p).replace(escapeHtml(link), `<a href="${escapeHtml(link)}">${escapeHtml(link)}</a>`)}</p>`,
  )
  .join("")}
${link ? `<p><a href="${escapeHtml(link)}" style="display:inline-block;padding:10px 16px;border-radius:8px;background:#6d28d9;color:#fff;text-decoration:none;font-weight:600">Answer: yes or no</a></p>` : ""}
</div>
<p style="font-size:12px;color:#65646f;margin-top:16px">Sent through Vouch on behalf of ${escapeHtml(from)}, who has your resume. You can also ask to be removed from the Vouch network on that page.</p>
</div></body></html>`;
  return {
    to,
    subject: `A job opportunity: can we share your resume?`,
    html,
    text: `${message}\n\nSent through Vouch on behalf of ${from}, who has your resume.`,
  };
}
