# Feature Pack: Trust, Candidate Help and Growth (post-launch improvements)

> For Claude Code. Read `CLAUDE.md`, `docs/requirements.md`, `docs/requirements-v1.0-addendum.md` and `docs/feature-recruiter-network.md` first. The app is live, so extend it and do not rebuild. Audit the current code first, list gaps in `docs/decisions.md`, show the list to the owner, then build in the order in section 12 on a branch.

## 0. Goals

1. Fix the biggest job-seeker complaint: never hearing back.
2. Make Vouch the portal people trust: fewer fake or stale jobs.
3. Make it easy for anyone to submit jobs, including jobs seen on WhatsApp or elsewhere.
4. Help candidates improve their resume for free, and offer paid personal career consultation.
5. Send clear, useful emails.
6. Learn from real users (feedback and simple analytics).

**Principles that still apply:** consent first, no scraping, no protected characteristics in matching or advice, private contacts stay behind reveal buttons, everything important is logged, mobile-first UI.

---

## 1. Application status tracking

**What:** candidates see what happened to each application. Recruiters are nudged to update it.

**Statuses:** `received`, `viewed`, `shortlisted`, `interview`, `closed` (with optional reason: `position_filled`, `not_a_fit`, `no_response`).

**Rules:**
- Applies to applications made through Vouch. For jobs that send the candidate to an external apply page, Vouch cannot know the outcome. Show "Applied externally" and let the candidate mark their own status privately.
- `viewed` is set automatically when a recruiter opens the application.
- A recruiter changing the status writes to `application_stage_history` (reuse existing) with a timestamp.
- Candidates see a simple timeline per application in their dashboard ("My applications").
- **Nudges:** if an application stays at `received` for 7 days, notify the recruiter (in-app and email digest). After 21 days with no update, show the candidate "No update yet" and offer "Mark as closed" and "Find similar jobs".
- Closed reasons are shown to candidates in neutral wording. Private recruiter notes are never shown.
- **Responsiveness badge:** compute a recruiter's reply rate (share of applications moved past `received` within 14 days). Show "Responds to most applicants" on jobs and company pages only above a threshold and only with at least 10 applications.

**Done when:** a candidate can follow an application from received to closed, and an unattended application triggers the recruiter nudge.

## 2. Job trust labels and reporting

**Show on every job card and page:**
- Badge: **Employer verified** (posted by the employer on Vouch), **Company career page** (fetched from the company's own page), **Submitted by community** (sent by a user), or **Source not specified**.
- **Last checked:** date the job was last confirmed open.
- **Posted:** date posted.
- **Still hiring?** link for visitors and a button for the poster.

**Rules:**
- **Report as fake / filled / scam / wrong info:** one tap, no login needed (rate-limited by IP and device). Optional note.
- Auto-hide threshold: when a job gets **3 reports from different users/devices** within 7 days, hide it from search and put it in the admin review queue. Admin can restore or delete. Repeated abuse of reports by one reporter is rate-limited.
- **Still-hiring check:** 21 days after posting, email or notify the poster (if known): "Is this job still open?" with one-click **Yes, still open** (resets the timer) or **Closed**. If no answer within 7 days, mark "Last checked: more than 3 weeks ago". Auto-expire at 30 days (existing rule) unless confirmed.
- Scam screening on submit: flag jobs that ask the applicant to pay a fee, deposit or buy something; hold for admin review. Show a short safety tip on job pages: "Never pay to apply."
- Never show anything that implies a job is verified unless it truly is.

**Done when:** reports hide a job at the threshold, the badge always matches the real source, and the 21-day check works.

## 3. Salary and job-detail fields

- Add optional fields to jobs: salary min/max, currency, period (month/year/hour), job type, work mode, experience level, education, number of openings, application deadline.
- When a field is empty, show **"Not stated"**, never hide the row.
- Search filters: salary range (include "not stated"), job type, work mode, experience level, posted date.
- Salary is shown exactly as given. Do not estimate or invent salaries.

## 4. WhatsApp buttons

- **Share on WhatsApp** on every job page and card: opens `https://wa.me/?text=` with the job title, location and the public job URL. No login needed.
- **Apply via WhatsApp** only for jobs whose apply method is WhatsApp. The number is behind a **Reveal contact** button (free login or a simple human check). The button opens a click-to-chat link with a pre-filled message ("Hello, I saw this job on Vouch: [title]. I'd like to apply.").
- Never place WhatsApp numbers in page text, structured data, the sitemap or social previews.
- Log reveal clicks (count only, no personal data about the viewer beyond what is needed for rate limiting).

## 5. "Submit a job" form

**For anyone, mobile-first, works without an account** (account optional).

**Fields:** job title (required), how to apply (required: link, email, phone or WhatsApp), company (optional), location, short description or paste of the original text, salary (optional), source (optional: "where did you see this?" with link), your relationship: `I am the employer/recruiter`, `I saw this and am sharing it`.

**Rules:**
- Checkbox: "I have the right to share this job and the contact details in it." Required.
- Optional contact for the submitter (email or WhatsApp) so Vouch can confirm and the submitter can edit/remove later.
- **Paste-to-structure** (reuse the existing parser): after pasting, show a review screen with extracted fields before submit.
- **Moderation:** a submitter's first 3 jobs go to an admin review queue; afterwards they publish immediately with a "Submitted by community" badge, subject to reports. Employers who verify via an email on the company's domain, or whom an admin verifies, get "Employer verified".
- **WhatsApp/email intake (phase two of this item):** a dedicated Vouch WhatsApp number or email address where people can forward a job. Treat it like the form: the forwarder must confirm "yes, you may list this", then the job enters the review queue. Do not read or scrape WhatsApp groups. Check WhatsApp Business rules and costs before building the WhatsApp intake; email forwarding can come first.
- Duplicate detection against existing jobs. Spam protection: rate limit and a simple bot check.
- Takedown: the poster, or any company named, can request removal; honored promptly and logged.
- Store a structured summary and the apply method. Do not store or display personal data that was not published as an apply contact.

## 6. Match explanation for candidates

- On each job a logged-in candidate sees: **match score**, **skills you have** (matched), **skills missing**, and a one-line reason.
- Show it as "You match 4 of 6 key skills. Missing: Meta Ads, copywriting."
- Below the missing skills, show two links: **Improve my resume (free)** and **Get career advice (paid)**.
- Wording must not use protected characteristics, and it must say the score is an estimate.

## 7. Free resume improvement tips

**Goal:** give every candidate useful, free suggestions to improve their resume. This also attracts users.

**How it works:**
- Available to any logged-in candidate with a parsed resume. Not required, never blocks anything.
- Produces a **Resume health report** with a score and specific tips, in sections:
  - **Basics:** contact details present and professional, consistent dates, no big gaps unexplained, reasonable length (1 to 2 pages), clean file format.
  - **Content:** strong action verbs, results and numbers instead of duties only, clear job titles, a short summary at the top.
  - **Skills:** skills match the type of jobs the candidate is looking at; skills listed but not backed by experience; common skills for the target role that are missing.
  - **Readability:** headings, bullet points, no walls of text, spelling and grammar issues.
  - **Safety tips:** remove information not needed on a resume (national ID number, full home address, date of birth, marital status, religion). Explain that employers do not need it and removing it protects the candidate.
- Mix of rule-based checks and an AI pass (Claude API) that produces short, specific suggestions. Keep the AI output structured (list of tips with category and priority). Never invent experience or skills for the candidate, and never rewrite the resume without the candidate asking.
- **Target role option:** "Check my resume for: [job title or a specific job]". Show what to add or change for that role.
- Free usage is rate-limited (for example 3 reports per month per account) to control cost. Show remaining count.
- Each report ends with an optional call to action to the paid consultation (section 8), phrased as an option, not pressure.
- Candidates can download the report as a simple PDF or copy the tips.
- Disclaimer: "These are suggestions, not a guarantee of interviews or jobs."

**Done when:** a candidate with a parsed resume can generate a report in under about 30 seconds, see clear tips, and the monthly limit works.

## 8. Paid career consultation (skills, courses, next steps)

**What the candidate gets (the owner provides it personally at first):** advice on which skills to add or highlight on the resume, what skills or courses to take next, how to position for the target role, and decisions about job offers or career direction.

**Free vs paid:**
| Free | Paid |
|---|---|
| Automatic resume health report (section 7) | One-to-one session or written review from the owner |
| Match explanation (missing skills) | Personal skills roadmap: which skills, which courses, in what order |
| General tips | Review of a specific job offer or career decision |

**Phase 1 (build this first, minimal):**
- A **Career consultation page** that explains what is offered, how it works, the price(s) and what the candidate gets. Plain language. No promises about outcomes (no "get hired in 30 days").
- A **"Get consultation" button** shown: after the resume report, after a match explanation with missing skills, and in the candidate dashboard.
- A **request form:** name, contact (email/WhatsApp), target role, what help they want, optional resume (use the existing resume), preferred time. Submitting creates a `consultation_requests` record and emails the owner and the candidate.
- **Payment:** manual first. The owner replies with payment details and a booking time. Check which payment methods are practical for the owner's country (local bank transfer or wallet, or a payment link). Do not build a checkout until the owner confirms the provider; some global payment providers are not available to businesses in every country.
- **Admin screen:** list of requests with status (`new`, `contacted`, `paid`, `scheduled`, `done`, `cancelled`), notes, and the candidate's resume summary.
- Price list is editable in settings (not hard-coded).

**Rules:**
- Consultation must never affect a candidate's matching, ranking or visibility. State this on the page: "Consultation is optional and does not affect your job matches."
- Recruiters never see who bought consultation.
- Keep the candidate's resume and request private; only admin and the candidate can see them.
- Terms for the paid service (refund policy, what is and is not guaranteed) must be on the page. Owner to confirm wording.

**Phase 2 (later, only after real paying customers):** online booking with a calendar, automated payment, session notes and a follow-up email with the skills roadmap, packages.

## 9. Email templates

All emails: plain, short, mobile-friendly, clear sender ("Vouch"), reason for the email, and an **unsubscribe/notification settings link** (except essential account and security emails). Respect the global suppression list. Support English first. Keep wording friendly and simple. Store templates in code or a templates folder so they are easy to edit.

**Account**
1. **Welcome (candidate):** welcome, 3 next steps (upload resume, check your resume health, browse jobs).
2. **Welcome (recruiter):** how to upload resumes, add jobs, see matches; privacy note.
3. **Verify email / reset password.**

**Jobs and applications**
4. **Application received** (candidate): confirms the application and links to the status page.
5. **Status update** (candidate): "Your application for [job] is now [status]."
6. **New application / reminder** (recruiter): "You have N applications waiting. Candidates see your updates."
7. **Match notification** (candidate): "A job matches your profile," with approve/decline where the consent flow applies.
8. **Still hiring?** (poster): one-click Yes / Closed.
9. **Job submitted / approved / removed** (submitter).
10. **Report received** (reporter, optional) and **takedown acknowledgement**.

**Candidate help**
11. **Resume health report ready** with the top 3 tips and a link to the full report.
12. **Skills tips email** (optional, opt-in, at most 2 per month): practical tips, a job match highlight.
13. **Consultation request received** (candidate and owner) and **consultation confirmed** (with time and payment details).

**Recruiter network** (when that feature ships): new network match, introduction request, candidate consent request, outcome.

**Content rules:**
- Be honest and plain. No hype and no guarantees.
- Never include a candidate's private data in emails to others.
- Digest option for recruiters (daily summary instead of every event).
- Throttling: limit marketing-style emails; transactional ones are exempt.
- Provide a plain-text version. Test rendering in common mail apps.

## 10. Feedback and analytics

- A small **"How can we improve Vouch?"** button on every page, opening a one-line form (optional email). Store in a `feedback` table, show in admin.
- **Analytics (privacy-friendly):** sign-ups, resumes uploaded, jobs viewed, searches, applications, reveal clicks, reports, consultation requests, return visits (people who come back within 7 days). Use a simple tool such as Vercel Analytics or a privacy-friendly analytics tool. No selling data. Mention it in the Privacy page.
- **Admin dashboard:** counts and a 30-day trend for the above. No personal data in charts.

## 11. Data model additions (all with RLS)

- `jobs`: add `badge_type`, `last_checked_at`, `posted_at`, `salary_*` fields (if not present), `report_count`, `hidden_reason`.
- `job_reports`: job_id, reporter_hash (device/IP hash), reason, note, created_at.
- `job_submissions`: job_id, submitter_contact (nullable, private), relationship, right_to_share (bool), status (`pending`, `approved`, `rejected`), reviewed_by.
- `applications`: ensure `status`, `status_updated_at`, `closed_reason`. Reuse `application_stage_history`.
- `recruiter_response_stats`: workspace_id, applications_count, responded_within_14d, updated_at.
- `resume_reports`: candidate_id, resume_id, target_role, score, tips (json), created_at. Private to the candidate.
- `consultation_requests`: candidate_id (nullable), contact, target_role, message, status, notes (admin only), created_at.
- `feedback`: page, message, contact (optional), created_at.
- `email_log`: template, to_hash, status, sent_at (no body).
- Update `audit_log` for status changes, report-driven hides, admin restores and consultation status changes.

**RLS tests:** a candidate sees only their own applications, resume reports and consultations; a recruiter cannot see another workspace's application data or any consultation data; reporter hashes and submitter contacts are not publicly readable; private contact data is never in public queries.

## 12. Build order

1. Audit and gap list in `docs/decisions.md`. Show it to the owner.
2. Salary and details fields (section 3). Quick win.
3. WhatsApp share and apply buttons (section 4).
4. Trust badges, last-checked, report button and auto-hide (section 2).
5. Application status tracking and recruiter nudges (section 1).
6. Email templates (section 9) for the features above.
7. "Submit a job" form and moderation queue (section 5, form first; email intake next; WhatsApp intake last).
8. Match explanation (section 6).
9. Free resume health report (section 7).
10. Consultation page, request form and admin screen (section 8, phase 1).
11. Feedback box and analytics (section 10).

Build one item at a time, test on the preview deployment, then merge.

## 13. Tests required

- Status changes are logged and visible to the right candidate only; the 7-day nudge fires once.
- Three distinct reports hide a job; one person cannot hide a job alone; admin can restore.
- A job's badge always equals its real source; empty fields show "Not stated".
- WhatsApp numbers never appear in page HTML for logged-out users; reveal works and is rate-limited.
- Submission: the "right to share" checkbox is required; first 3 jobs from a submitter wait for review; duplicate detection works; scam-pattern jobs are held.
- Resume report: stays private; respects the monthly limit; makes no claims about experience the candidate does not have; advice never refers to protected characteristics except the safety tip to remove unnecessary personal data.
- Consultation: only the candidate and admin can read a request; consultation status has no effect on matching.
- Emails: unsubscribe works; suppression list is respected; no private data in the wrong email.
- End to end: candidate applies, recruiter updates status, candidate sees it and gets an email.

## 14. Out of scope for now

- Automated payments and online booking for consultation.
- The chatbot.
- Scraping or reading WhatsApp groups, LinkedIn, Indeed or similar sites.
- Auto-applying for candidates.
- Paid placement that affects ranking.

## 15. Definition of done

- Each item works on a preview deployment and passes its tests.
- Privacy and Terms pages updated: community-submitted jobs, reports, resume reports, consultation (including refund terms), analytics.
- The owner has confirmed the consultation prices, wording and payment method.
- `docs/decisions.md` records every choice that was not specified here.
