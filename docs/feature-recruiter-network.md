# Feature Spec: Recruiter Network (Candidate Referrals Between Recruiters)

> For Claude Code. Read `CLAUDE.md`, `docs/requirements.md` and `docs/requirements-v1.0-addendum.md` first. This feature extends the existing recruiter workspaces and Talent Pool. Do not rebuild what exists. Audit the current schema and code first, note gaps in `docs/decisions.md`, then build in the order in section 11. This feature is part of the post-launch version (v1.1).

## 1. What this feature is

Recruiters on Vouch help each other the way they already do verbally: "I have a good candidate who doesn't fit my role. Do you need someone for sales?"

When recruiter HR2 posts a job, Vouch checks the Talent Pools of other recruiters who opted in. If a candidate in HR1's pool matches, **both recruiters are told**:
- HR1 learns that a job matching one of her candidates exists.
- HR2 learns that a recruiter on Vouch has a matching candidate.

HR2 can **request an introduction**. HR1 can accept or decline. If HR1 accepts, **the candidate is asked for permission**. Only after the candidate says yes does HR2 receive the resume and contact details, and then HR2 contacts the candidate directly.

There is **no payment and no incentive system.** This is a goodwill network. Recruiters help each other.

## 2. Principles (non-negotiable)

1. **The candidate's consent comes first.** Resumes in a pool were given to that recruiter, not to the network. No name, contact detail, resume file or identifying detail reaches another recruiter until the candidate agrees to this specific introduction.
2. **Opt-in at every level.** The network is OFF by default. A recruiter turns it on for the workspace. A candidate is shareable only if the recruiter marks them "can refer".
3. **Anonymous until consent.** Before consent, show only an anonymous summary (section 5).
4. **No protected characteristics** in matching or in the anonymous summary: age, gender, religion, ethnicity, nationality, marital status, photo, exact address.
5. **Everything is audited.** Every notice, request, approval, candidate response and reveal is logged.
6. **Pools stay private.** A recruiter can never browse, search or list another recruiter's pool. The only way another recruiter learns of a candidate is through a match against their own job.
7. **No scraping or bulk export** of network data.

## 3. User roles in this feature

- **Sharing recruiter (HR1):** owns the pool and the candidate relationship. Marks candidates as "can refer", receives match notices, approves or declines requests, contacts the candidate for consent.
- **Requesting recruiter (HR2):** posts a job, receives anonymous match notices, requests introductions, receives the resume after consent.
- **Candidate:** is asked for permission, replies yes or no. Does not need a Vouch account to answer (a secure link is enough).
- **Platform admin:** can see the audit log and suspend misuse.

## 4. End-to-end flow

1. **Opt in.** In Settings, a recruiter turns on "Recruiter Network" and accepts the network terms. Without this, the recruiter's pool is never matched against other recruiters' jobs, and their own jobs never receive network matches.
2. **Mark candidates "can refer".** In the Talent Pool, a recruiter marks candidates (single or bulk) as "can refer". Only these candidates take part. Candidates marked `do_not_contact` can never be marked. A recruiter can unmark at any time, which cancels any open requests for that candidate.
3. **Match.** When a published job in workspace B is created or edited, run the existing matching pipeline against the "can refer" candidates of **other** workspaces that have the network turned on. Create a `network_match` for each result above the threshold (default 70, configurable). Matching is idempotent, so no duplicate notices.
4. **Notify both sides** (in-app and email, respecting throttles):
   - To HR1: "A [job title] role in [city] matches 1 of your candidates. [View]". Show the candidate (she owns it) and the job summary, without revealing who posted it beyond the job's own public details.
   - To HR2: "A recruiter on Vouch has a candidate who matches your [job title] role. [View anonymous profile]". Show the anonymous summary (section 5).
5. **HR2 requests an introduction** from the anonymous profile, with an optional short note.
6. **HR1 decides.** She sees the request and can accept or decline (with an optional reason). If she declines, the match closes. If she takes no action for 7 days, it expires (configurable).
7. **Candidate consent.** When HR1 accepts, the system produces a ready-to-send **consent message** for HR1 to send to the candidate through her own channel (copy message, or send by email if the outreach safeguards from the v1.0 addendum are in place). The message names the job title, location and the hiring company if known, and includes a secure, signed, expiring link where the candidate answers **Yes, share my resume** or **No**. The candidate may also answer verbally to HR1, and HR1 records it as "candidate agreed" only through the same link flow (or an explicit confirmation by the candidate), never by the recruiter's claim alone.
8. **Reveal.** Only on the candidate's "Yes": HR2 receives the resume file, name and contact details. A `consent_event` is stored. HR2 is notified.
9. **Close the loop.** HR2 contacts the candidate directly. HR2 can press "Thank you" to HR1. Match status can later become `interviewing`, `hired`, `not_hired` (optional, self-reported).
10. **If the candidate says No,** the match closes, HR2 is told only "The candidate is not available" (no reason), and that candidate cannot be requested again for that job.

## 5. Anonymous summary (what HR2 sees before consent)

Show only:
- Match score and a short reason ("5 years sales experience, FMCG, strong in field sales").
- Role/title category (for example "Sales executive"), years of experience (as a range), top skills (up to 8), industry background, education level, **city/region only**, languages, availability and expected salary range if the candidate provided one.

Never show: name, email, phone, social links, photo, employer names, university names, exact address, resume file, or any text that identifies the person (strip names and employers from free text and parsed descriptions before display).

## 6. Data model (new tables; all with RLS)

- `network_settings`: workspace_id, enabled (bool, default false), terms_accepted_at, terms_version.
- `pool_candidates`: add `can_refer` (bool, default false), `can_refer_updated_at`. Keep existing `do_not_contact`.
- `network_matches`: id, job_id, requesting_workspace_id, candidate_id, sharing_workspace_id, score, score_breakdown (json), anonymous_summary (json), status (`suggested`, `notified`, `requested`, `accepted`, `declined`, `candidate_pending`, `candidate_agreed`, `candidate_declined`, `revealed`, `expired`, `cancelled`), created_at, updated_at. Unique on (job_id, candidate_id).
- `network_requests`: match_id, requested_by, note, requested_at, decided_by, decided_at, decision_note.
- `network_consents` (append-only): match_id, candidate_id, decision (`agreed`/`declined`), token_hash, responded_at, ip/user-agent hash.
- `network_thanks`: match_id, from_user, to_user, created_at.
- `audit_log`: reuse the existing table; log every status transition.

**RLS rules (test them):**
- A workspace can read its own pool only.
- The requesting workspace can read a `network_match` only through the anonymous summary column set (use a view that excludes identifying columns). The identifying data becomes readable to HR2 only when `status = revealed`.
- The sharing workspace can read its own candidate and the request.
- No workspace can list another workspace's candidates, resumes or `network_matches` it is not part of.

## 7. Matching rules

- Reuse the existing pipeline (hard filters, vector similarity, skill overlap, optional LLM explanation).
- Only candidates with `can_refer = true`, `do_not_contact = false`, in workspaces with the network enabled, are eligible.
- A workspace never matches against its own pool via the network.
- Hard filters: location/work-mode compatibility and minimum experience, as in the existing engine.
- Strip protected characteristics before embedding and scoring.
- Cap the number of network matches per job (default 10) and per candidate per week (default 3) to avoid noise and abuse.

## 8. Anti-abuse and limits

- Introduction requests per recruiter: 10 per day (configurable).
- A recruiter whose requests are mostly declined or reported can be rate-limited automatically.
- Report button on every network match ("misuse / spam"). Admin can suspend a recruiter's network access.
- The anonymous summary cannot be copied through the API in bulk. Rate-limit the endpoints.
- If a candidate declines, never re-request them for that job. If a candidate later asks to be removed, remove them from the network everywhere.
- Never send the consent link to anyone but the candidate's own contact.

## 9. Notifications and emails

- In-app notification center entries for: new network match, request received, request accepted/declined, candidate response, thank-you.
- Emails use the existing sending setup. Every email has an unsubscribe link, states who sent it and why, and respects the global suppression list.
- Candidate consent emails/messages: plain language, say clearly who is asking, for what job, that saying No has no consequences, and that nothing is shared unless they say Yes.
- Digest option: a recruiter can choose daily digest instead of instant emails.

## 10. UI

- **Settings → Recruiter Network:** toggle, terms, defaults (digest, expiry).
- **Talent Pool:** "Can refer" toggle per candidate and bulk action; badge on candidates who are shareable.
- **Network inbox** (two tabs): "Matches for my jobs" (HR2 view, anonymous profiles, Request button) and "Requests about my candidates" (HR1 view, Accept/Decline).
- **Match detail:** anonymous summary, score, reason, request note, status timeline.
- **Consent page for the candidate:** mobile-first, no login, clear Yes/No, shows only job title, company if known, city, and who is asking.
- **Thank you** button after reveal.
- Empty states that explain the feature in one sentence.

## 11. Build order

1. Audit existing schema and workspace code. Write gaps to `docs/decisions.md`.
2. Migration: new tables, `can_refer` column, RLS, anonymous-summary view. Write RLS tests first.
3. Settings toggle and terms acceptance.
4. "Can refer" in the Talent Pool.
5. Network matching job (idempotent, capped) and anonymous summary generation.
6. Notifications (in-app first, then email).
7. Request and decision flow.
8. Candidate consent flow (signed tokens, expiry, audit).
9. Reveal step, thank-you, status updates.
10. Abuse limits, reporting, admin tools.
11. End-to-end test and a short in-app help text.

## 12. Tests required

- **RLS/privacy:** a recruiter cannot read another workspace's pool; HR2 cannot read name, contact details or resume before `revealed`; the anonymous view has no identifying columns.
- **Consent:** no reveal without a stored candidate "agreed" event; a "declined" candidate can never be revealed or re-requested for that job; expired tokens fail; tokens are single-use.
- **Opt-in:** a workspace with the network off creates no matches, in either direction; unmarking a candidate cancels open matches.
- **Do-not-contact:** candidates marked `do_not_contact` never appear.
- **Idempotency:** re-running matching creates no duplicate matches or notices.
- **Limits:** daily request cap and per-candidate weekly cap work.
- **Anonymization:** free text in the summary is scrubbed of names, emails, phone numbers and employers.
- **End-to-end:** HR2 posts job, HR1 and HR2 are notified, HR2 requests, HR1 accepts, candidate agrees, HR2 sees the resume.

## 13. Out of scope for now

- Payments, referral fees, credits or rewards.
- Public or cross-workspace candidate search or browsing.
- Automatic sharing without the recruiter marking candidates.
- Chat between recruiters (introductions go through the request flow; the recruiters then talk outside the platform).
- Candidate accounts being required to respond.

## 14. Definition of done

- Two test recruiters with the network enabled can complete the full flow in section 4 on a preview deployment.
- All tests in section 12 pass in CI.
- Terms and Privacy pages are updated to cover recruiter-to-recruiter introductions.
- `docs/decisions.md` records any choice that was not specified here.
