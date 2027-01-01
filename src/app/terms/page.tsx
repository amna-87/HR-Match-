import { ScrollText } from "lucide-react";
import { PageHeader } from "@/components/page-header";
export const metadata = { title: "Terms of Service" };

const appName = process.env.APP_NAME ?? "Vouch";

export default function TermsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        crumbs={[{ label: "Home", href: "/" }, { label: "Terms of Service" }]}
        jsonLd
        icon={ScrollText}
        title="Terms of Service"
        description="The rules for using Vouch, for job seekers and recruiters."
      />
      <p className="mx-auto max-w-3xl rounded-xl border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100">
        DRAFT — not yet reviewed by a qualified legal professional. Must be reviewed before launch.
      </p>
      <article className="legal border-border bg-card mx-auto max-w-3xl space-y-4 rounded-2xl border p-5 leading-relaxed shadow-(--shadow-card) sm:p-8">
        <h2 className="text-xl font-semibold tracking-tight lg:text-2xl">1. What {appName} does</h2>
        <p>
          {appName} matches candidate profiles to job openings. We never submit an application, or show your profile to
          an employer, without your explicit approval.
        </p>
        <h2 className="text-xl font-semibold tracking-tight lg:text-2xl">2. Accounts</h2>
        <p>
          You must provide accurate information and keep your password secure. Recruiters may only post jobs for
          companies they represent.
        </p>
        <p>
          A job seeker can also turn on hiring for the same account. The recruiter rules in these Terms then apply to
          everything done while hiring. {appName} never matches an account to jobs at a company it hires for, and never
          shows that company the account&apos;s job-seeker profile.
        </p>
        <h2 className="text-xl font-semibold tracking-tight lg:text-2xl">3. Sourced listings</h2>
        <p>
          Some listings are sourced from external sites and are clearly labeled. For those, you apply via the original
          listing; the employer has not necessarily joined {appName}. Owners can request removal at /takedown.
        </p>
        <p>
          Anyone can share a job through &ldquo;Share a job&rdquo;. You may only share a job you have the right to
          share, with contact details that were published for applying. Shared jobs are labeled &ldquo;Submitted by
          community&rdquo;; a submitter&apos;s first jobs are checked by a person, and any job may be removed after
          reports, a review or a takedown request. Never post a job that asks applicants to pay.
        </p>
        <h2 className="text-xl font-semibold tracking-tight lg:text-2xl">4. Acceptable use</h2>
        <p>
          No scraping, spam, discriminatory job requirements, or misuse of candidate data. We may suspend accounts that
          break these rules.
        </p>
        <h2 className="text-xl font-semibold tracking-tight lg:text-2xl">5. Recruiter workspaces</h2>
        <p>
          Recruiters may upload only resumes they are allowed to use for recruiting (for example, received from the
          person for job opportunities) and must confirm this on every upload. Recruiters may contact people only when
          they have a lawful basis, must honour opt-outs and must not use contact details shown after an introduction
          for any other purpose. Laws on contacting people from collected resumes differ by country; recruiters are
          responsible for following the law where they and the people they contact are. We may pause outreach or suspend
          workspaces that receive complaints or break these rules. Jobs added from other sources must be shared with you
          or published for reuse; no scraping.
        </p>
        <h2 className="text-xl font-semibold tracking-tight lg:text-2xl">6. Recruiter Network</h2>
        <p>
          The Recruiter Network is optional and off by default. A workspace that turns it on accepts the network terms
          shown in its settings: share only people who gave you their resume for job opportunities and whom you mark
          &ldquo;can refer&rdquo;; use the anonymous summary only to decide whether to ask for an introduction and never
          try to identify the person; ask only for real roles; never record a candidate&apos;s consent on their behalf;
          and use details received after an introduction only for that opportunity. There are no referral fees. We may
          limit, pause or suspend network access after misuse or complaints, and we log every step.
        </p>
        <h2 className="text-xl font-semibold tracking-tight lg:text-2xl">7. Fees and plans</h2>
        <p>
          {appName} is currently free, with usage limits on the free plan (talent pool size, messages per day, connected
          job sources). We will give notice before introducing any recruiter fees. Candidates never pay to be matched,
          to apply or to be seen by employers. Optional paid career consultation is described, with its own terms, on
          the Career advice page; buying it or not never affects your matches.
        </p>
        <h2 className="text-xl font-semibold tracking-tight lg:text-2xl">8. Liability</h2>
        <p>
          We provide the service as-is and do not guarantee employment outcomes. [To be completed with legal review.]
        </p>
      </article>
    </div>
  );
}
