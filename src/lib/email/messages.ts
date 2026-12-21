// Plain, short, mobile-friendly emails (feature pack §9, D-046). Every email names the sender
// ("Vouch"), says why it was sent, and (unless essential) links to switch these emails off.
// Each builder returns { subject, html, text }; edit wording here.
import { escapeHtml } from "@/lib/email/templates";

const BRAND = "#6D28D9";
const appName = () => process.env.APP_NAME ?? "Vouch";

export type Email = { subject: string; html: string; text: string };
export type Button = { label: string; href: string };

export interface ComposeInput {
  subject: string;
  heading: string;
  greeting?: string | null;
  paragraphs: string[];
  list?: string[];
  buttons?: Button[];
  /** why this person gets this email, e.g. "you posted this job on Vouch" */
  reason: string;
  /** stop link for non-essential emails (omit for essential account/security emails) */
  optOutUrl?: string;
}

export function composeEmail(e: ComposeInput): Email {
  const name = escapeHtml(appName());
  const p = (t: string) => `<p style="margin:0 0 12px;line-height:1.55">${escapeHtml(t)}</p>`;
  const list = e.list?.length
    ? `<ul style="margin:0 0 12px;padding-left:20px;line-height:1.55">${e.list.map((i) => `<li style="margin:0 0 6px">${escapeHtml(i)}</li>`).join("")}</ul>`
    : "";
  const buttons = (e.buttons ?? [])
    .map(
      (b, i) =>
        `<a href="${escapeHtml(b.href)}" style="display:inline-block;margin:4px 8px 4px 0;padding:11px 18px;border-radius:10px;text-decoration:none;font-weight:600;${
          i === 0 ? `background:${BRAND};color:#fff` : "background:#efe9fb;color:#3b1d78"
        }">${escapeHtml(b.label)}</a>`,
    )
    .join("");
  const footer = `You're getting this because ${escapeHtml(e.reason)}.${
    e.optOutUrl ? ` <a href="${escapeHtml(e.optOutUrl)}" style="color:#6b6478">Stop these emails</a>.` : ""
  } Sent by ${name}.`;
  const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#f8f6fc;font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#15101f">
<div style="max-width:560px;margin:0 auto;padding:24px 16px">
<p style="font-weight:700;font-size:18px;margin:0 0 16px;color:${BRAND}">${name}</p>
<div style="background:#fff;border-radius:16px;padding:24px;border:1px solid #e5daf7">
<h1 style="font-size:20px;line-height:1.3;margin:0 0 14px">${escapeHtml(e.heading)}</h1>
${e.greeting ? p(e.greeting) : ""}${e.paragraphs.map(p).join("")}${list}${buttons ? `<p style="margin:16px 0 4px">${buttons}</p>` : ""}
</div>
<p style="font-size:12px;color:#6b6478;margin:16px 4px 0;line-height:1.5">${footer}</p>
</div></body></html>`;
  const text = [
    e.heading,
    "",
    ...(e.greeting ? [e.greeting, ""] : []),
    ...e.paragraphs.flatMap((t) => [t, ""]),
    ...(e.list?.length ? [...e.list.map((i) => `- ${i}`), ""] : []),
    ...(e.buttons ?? []).map((b) => `${b.label}: ${b.href}`),
    "",
    `You're getting this because ${e.reason}.${e.optOutUrl ? ` Stop these emails: ${e.optOutUrl}` : ""}`,
    `Sent by ${appName()}.`,
  ].join("\n");
  return { subject: e.subject, html, text };
}

const hi = (name?: string | null) => `Hi${name ? ` ${name.split(/\s+/)[0]}` : ""},`;

// ---- Account -------------------------------------------------------------
export function welcomeCandidateEmail(name: string | null, appUrl: string, optOutUrl: string): Email {
  return composeEmail({
    subject: `Welcome to ${appName()}`,
    heading: "Welcome. Here's how to get started",
    greeting: hi(name),
    paragraphs: [
      `${appName()} matches you to jobs by skills and experience. Nothing about you goes to an employer until you say yes.`,
      "Three next steps:",
    ],
    list: [
      "Upload your resume, so we can match you.",
      "Check your resume health for free tips.",
      "Browse open jobs. No account needed to look.",
    ],
    buttons: [
      { label: "Upload my resume", href: `${appUrl}/candidate/profile` },
      { label: "Browse jobs", href: `${appUrl}/jobs` },
    ],
    reason: `you created a ${appName()} account`,
    optOutUrl,
  });
}

export function welcomeRecruiterEmail(name: string | null, appUrl: string, optOutUrl: string): Email {
  return composeEmail({
    subject: `Welcome to ${appName()} for recruiters`,
    heading: "Your workspace is ready",
    greeting: hi(name),
    paragraphs: ["A quick tour of what you can do:"],
    list: [
      "Upload resumes to your private talent pool (one by one or a ZIP).",
      "Post a job, or paste one from anywhere, and see the best matches from your pool.",
      "Candidates only reach you after they approve. Your pool and notes stay private to your workspace.",
    ],
    buttons: [
      { label: "Post a job", href: `${appUrl}/recruiter/jobs/new` },
      { label: "Upload resumes", href: `${appUrl}/recruiter/talent` },
    ],
    reason: `you created a recruiter workspace on ${appName()}`,
    optOutUrl,
  });
}

// ---- Jobs and applications ------------------------------------------------
export function applicationReceivedEmail(job: string, company: string, statusUrl: string, optOutUrl: string): Email {
  return composeEmail({
    subject: `Application sent: ${job}`,
    heading: "Your application was sent",
    paragraphs: [
      `We sent your profile to ${company} for ${job}, as you approved.`,
      "You can follow what happens next on your dashboard. We'll email you when the status changes.",
    ],
    buttons: [{ label: "See my applications", href: statusUrl }],
    reason: `you applied for this job on ${appName()}`,
    optOutUrl,
  });
}

export function applicationStatusEmail(
  job: string,
  company: string,
  status: string,
  note: string | null,
  statusUrl: string,
  optOutUrl: string,
): Email {
  return composeEmail({
    subject: `Update: ${job} — ${status}`,
    heading: `Your application is now: ${status}`,
    paragraphs: [`${company} updated your application for ${job}.`, ...(note ? [note] : [])],
    buttons: [{ label: "See details", href: statusUrl }],
    reason: `you applied for this job on ${appName()}`,
    optOutUrl,
  });
}

export function recruiterReminderEmail(
  waiting: number,
  oldest: string[],
  dashboardUrl: string,
  optOutUrl: string,
): Email {
  return composeEmail({
    subject: `${waiting} application${waiting === 1 ? "" : "s"} waiting for an update`,
    heading: `You have ${waiting} application${waiting === 1 ? "" : "s"} waiting`,
    paragraphs: [
      "These candidates applied a week or more ago and haven't had an update. Candidates see your updates, and a quick 'viewed' or 'closed' helps them a lot.",
    ],
    list: oldest.slice(0, 5),
    buttons: [{ label: "Review applications", href: dashboardUrl }],
    reason: `you post jobs on ${appName()}`,
    optOutUrl,
  });
}

/** New applications for a poster: counts per job, never candidate details (§9 content rules). */
export function newApplicationsEmail(
  total: number,
  perJob: string[],
  dashboardUrl: string,
  settingsUrl: string,
  optOutUrl: string,
  daily: boolean,
): Email {
  const s = total === 1 ? "" : "s";
  return composeEmail({
    subject: daily ? `Daily summary: ${total} new application${s}` : `${total} new application${s} on Vouch`,
    heading: `You have ${total} new application${s}`,
    paragraphs: [
      "Candidates see your updates, so a quick 'viewed', 'shortlisted' or 'closed' helps them a lot.",
      `Prefer ${daily ? "an email for each application, or none" : "one daily summary, or none"}? Change it in your email settings: ${settingsUrl}`,
    ],
    list: perJob.slice(0, 10),
    buttons: [{ label: "Review applications", href: dashboardUrl }],
    reason: `you post jobs on ${appName()}`,
    optOutUrl,
  });
}

export function stillHiringEmail(job: string, answerUrl: string, optOutUrl: string): Email {
  return composeEmail({
    subject: `Is "${job}" still open?`,
    heading: "Are you still hiring?",
    paragraphs: [
      `Your job "${job}" has been up for three weeks. Job seekers trust listings that are kept up to date.`,
      "One tap tells us: still open (it stays up for 30 more days) or closed (we take it down).",
    ],
    buttons: [{ label: "Answer now", href: answerUrl }],
    reason: `you posted this job on ${appName()}`,
    optOutUrl,
  });
}

export function jobSubmissionEmail(
  kind: "received" | "approved" | "removed",
  job: string,
  url: string,
  optOutUrl: string,
): Email {
  const t = {
    received: {
      subject: `We got your job: ${job}`,
      heading: "Thanks for sharing a job",
      body: "We'll check it shortly. Most jobs go live within a day. You can ask us to edit or remove it at any time.",
      label: "Remove or change it",
    },
    approved: {
      subject: `Your job is live: ${job}`,
      heading: "Your job is live",
      body: "It's now on the Vouch job board with a 'Submitted by community' label.",
      label: "View the job",
    },
    removed: {
      subject: `Your job was taken down: ${job}`,
      heading: "Your job was taken down",
      body: "It was removed after a request or a review. If you think this is a mistake, reply to this email.",
      label: "Vouch job board",
    },
  }[kind];
  return composeEmail({
    subject: t.subject,
    heading: t.heading,
    paragraphs: [`Job: ${job}`, t.body],
    buttons: [{ label: t.label, href: url }],
    reason: `you shared a job on ${appName()}`,
    optOutUrl,
  });
}

export function takedownAckEmail(listing: string): Email {
  return composeEmail({
    subject: "We received your removal request",
    heading: "We received your request",
    paragraphs: [
      `Listing: ${listing}`,
      "We review removal requests promptly and will take the listing down if it should not be on Vouch.",
    ],
    reason: `you asked ${appName()} to remove a listing`,
  });
}

// ---- Candidate help --------------------------------------------------------
export function resumeReportReadyEmail(score: number, topTips: string[], url: string, optOutUrl: string): Email {
  return composeEmail({
    subject: `Your resume health report: ${score}/100`,
    heading: "Your resume health report is ready",
    paragraphs: [`Score: ${score}/100. Your top tips:`],
    list: topTips.slice(0, 3),
    buttons: [{ label: "See the full report", href: url }],
    reason: `you asked for a resume report on ${appName()}`,
    optOutUrl,
  });
}

export function consultationReceivedEmail(name: string | null, help: string, pageUrl: string): Email {
  return composeEmail({
    subject: "We received your consultation request",
    heading: "Thanks, we got your request",
    greeting: hi(name),
    paragraphs: [
      `You asked for help with: ${help}`,
      "We'll reply within two working days with the price, payment details and a time that suits you. You don't pay anything until you've agreed.",
      "Consultation is optional and does not affect your job matches.",
    ],
    buttons: [{ label: "About consultations", href: pageUrl }],
    reason: `you asked for a career consultation on ${appName()}`,
  });
}

export function consultationOwnerEmail(summary: string[], adminUrl: string): Email {
  return composeEmail({
    subject: "New consultation request",
    heading: "New consultation request",
    paragraphs: ["A candidate asked for a consultation:"],
    list: summary,
    buttons: [{ label: "Open in admin", href: adminUrl }],
    reason: `you manage consultations on ${appName()}`,
  });
}

export function consultationConfirmedEmail(when: string, payment: string, pageUrl: string): Email {
  return composeEmail({
    subject: "Your consultation is booked",
    heading: "Your consultation is booked",
    paragraphs: [`When: ${when}`, `Payment: ${payment}`, "Reply to this email if you need to change anything."],
    buttons: [{ label: "Details", href: pageUrl }],
    reason: `you booked a career consultation on ${appName()}`,
  });
}
