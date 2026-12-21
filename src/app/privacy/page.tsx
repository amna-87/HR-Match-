import { ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/page-header";
export const metadata = { title: "Privacy Policy" };

const appName = process.env.APP_NAME ?? "Vouch";

export default function PrivacyPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        crumbs={[{ label: "Home", href: "/" }, { label: "Privacy Policy" }]}
        jsonLd
        icon={ShieldCheck}
        title="Privacy Policy"
        description="What we collect, why, who can see it and the choices you have."
      />
      <p className="mx-auto max-w-3xl rounded-xl border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100">
        DRAFT — not yet reviewed by a qualified legal professional. Must be reviewed before launch.
      </p>
      <article className="legal border-border bg-card mx-auto max-w-3xl space-y-4 rounded-2xl border p-5 leading-relaxed shadow-(--shadow-card) sm:p-8">
        <p>We apply a GDPR-style baseline to everyone, wherever you live.</p>
        <h2 className="text-xl font-semibold tracking-tight lg:text-2xl">What we collect</h2>
        <ul className="list-disc pl-6">
          <li>Account details (email, name) and the resume you upload (stored privately; never public).</li>
          <li>Your structured profile: skills, experience, education, certifications, preferences.</li>
          <li>Consent records: when you approve or decline a match (with hashed, not raw, IP and browser details).</li>
          <li>Jobs you save and introduction requests you answer.</li>
        </ul>
        <h2 className="text-xl font-semibold tracking-tight lg:text-2xl">Resumes uploaded by recruiters</h2>
        <p>
          A recruiter may add resumes they received (for example, people who applied to them) to their private talent
          pool on {appName}, after confirming they may do so. A pool is visible only to that recruiter&apos;s workspace
          and is never listed or searchable by anyone else.
        </p>
        <p>
          If you sign up with the same email address, your dashboard shows which recruiter holds your resume. You can
          add it to your own profile or delete it from their pool. Deleting your account deletes these profiles too. You
          can also ask us to remove one at {process.env.SUPPORT_EMAIL ?? "support@example.com"}.
        </p>
        <h2 className="text-xl font-semibold tracking-tight lg:text-2xl">Recruiter Network introductions</h2>
        <p>
          Recruiters who join the {appName} Recruiter Network can mark people in their pool as &ldquo;can refer&rdquo;.
          If another recruiter&apos;s job matches you, that recruiter sees only an <strong>anonymous summary</strong>: a
          job-title category, a range of years of experience, up to eight skills, education level, city or region and
          languages. Never your name, contact details, employers, schools, address, photo or resume. We never use age,
          gender, religion, ethnicity, nationality or marital status for matching.
        </p>
        <p>
          If they ask for an introduction and the recruiter who holds your resume agrees, you receive a message with a
          secure link. Your resume and contact details go to the asking recruiter <strong>only if you say yes</strong>{" "}
          on that page. Saying no has no consequences; the asking recruiter is told only that you are not available. On
          the same page you can ask to be removed from the network everywhere. We keep a record of your answer and of
          every step (who asked, when, and the outcome) to protect you and to stop misuse.
        </p>
        <h2 className="text-xl font-semibold tracking-tight lg:text-2xl">Messages from recruiters</h2>
        <p>
          A recruiter who holds your resume may send you a job opportunity through {appName}. Every such message says
          who sent it and why and has a one-click link to stop all recruiter messages through {appName}. When you use
          it, we keep only a one-way fingerprint (hash) of your email or phone number so that no recruiter can contact
          you through us again. {appName} itself never sends you marketing because a recruiter uploaded your resume.
        </p>
        <h2 className="text-xl font-semibold tracking-tight lg:text-2xl">Job listings</h2>
        <p>
          Jobs can come from employers on {appName}, from recruiters, from spreadsheets or from companies&apos; official
          job-board feeds. Jobs from elsewhere are labeled with their source. Phone and WhatsApp numbers and personal
          email addresses published as a job&apos;s apply contact are hidden from anonymous visitors and shown only to
          signed-in users or after a quick human check. Anyone can ask us to remove a listing at /takedown.
        </p>
        <h2 className="text-xl font-semibold tracking-tight lg:text-2xl">Shared jobs and reports</h2>
        <p>
          When you share a job, the contact you give us (optional) is seen only by the {appName} team and used to
          confirm the job and let you change or remove it. When you report a job, we keep only scrambled codes of your
          device and network (not your IP address) so one person can&apos;t hide a job alone, and limit how often you
          can report.
        </p>
        <h2 className="text-xl font-semibold tracking-tight lg:text-2xl">Resume reports and career advice</h2>
        <p>
          A resume health report reads your resume file to make the tips and then forgets the text: we keep only the
          tips, and only you can see or delete them. If an AI service is used for extra tips, it receives the resume
          text for that one report. If you ask for career advice, your request (and your resume, if you choose to share
          it) is seen only by you and the {appName} person who advises you. Recruiters are never told, and neither
          reports nor advice change your job matches.
        </p>
        <h2 className="text-xl font-semibold tracking-tight lg:text-2xl">Usage counts and feedback</h2>
        <p>
          We count how often things happen on {appName} (sign-ups, searches, job views, applications and so on) as plain
          daily totals in our own database, with no names, accounts, IP addresses or tracking cookies, and we never sell
          data. To count return visits, your browser keeps only the date of your last visit on your own device. Messages
          sent through &ldquo;Feedback&rdquo; are read by the {appName} team; your email is optional and used only to
          reply.
        </p>
        <h2 className="text-xl font-semibold tracking-tight lg:text-2xl">What we never do</h2>
        <ul className="list-disc pl-6">
          <li>Share your profile with an employer before you approve.</li>
          <li>Use age, gender, religion, ethnicity, marital status, nationality or photos for matching.</li>
          <li>Send marketing email to addresses found in resumes.</li>
          <li>Show recruiters&apos; private interview notes to anyone outside their company.</li>
        </ul>
        <h2 className="text-xl font-semibold tracking-tight lg:text-2xl">Processors</h2>
        <p>
          Hosting (Vercel, Supabase), email delivery (Resend) and AI processing for resume parsing and matching
          explanations (Anthropic; an embeddings provider). [List to be finalised with legal review.]
        </p>
        <h2 className="text-xl font-semibold tracking-tight lg:text-2xl">Your rights</h2>
        <p>
          From your Privacy page you can download all your data as JSON, delete your account (this removes your profile,
          resume files, embeddings and consents), and unsubscribe from emails at any time. Contact:{" "}
          {process.env.SUPPORT_EMAIL ?? "support@example.com"}.
        </p>
        <p className="text-muted-foreground text-sm">{appName} · Draft version 0.2</p>
      </article>
    </div>
  );
}
