import { JobList, PUBLIC_JOB_COLUMNS, type PublicJob } from "@/components/job-list";
import Link from "next/link";
import { requireCandidate } from "@/lib/auth/session";
import {
  respondToMatch,
  setRedistribution,
  markNotificationsRead,
  claimUploadedProfile,
  deleteUploadedProfile,
  answerIntroduction,
} from "./actions";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { Flash } from "@/components/flash";
import { SourcedNotice, applyHref } from "@/components/job-source";
import { formatDate } from "@/lib/utils";
import { Award, Bell, Send, Sparkles } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { LogoMark } from "@/components/logo";

export const dynamic = "force-dynamic";
export const metadata = { title: "Dashboard" };

const stageTone = {
  new: "info",
  reviewed: "info",
  interview: "warning",
  offer: "success",
  hired: "success",
  rejected: "muted",
  redirected: "vetted",
} as const;

export default async function CandidateDashboard({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const { supabase, candidate, user } = await requireCandidate();
  const [{ data: matches }, { data: applications }, { data: offers }, { data: notes }, { data: uploaded }] =
    await Promise.all([
      supabase
        .from("matches")
        .select(
          "id, status, score, explanation, expires_at, notified_at, job:jobs(id, title, source_type, source_name, source_url, apply_method, apply_target, source_company_name, location, work_mode, company:companies!jobs_company_id_fkey(name))",
        )
        .in("status", ["notified", "viewed"])
        .order("score", { ascending: false }),
      supabase
        .from("applications")
        .select(
          "id, stage, applied_at, job:jobs(id, title, apply_instructions, company:companies!jobs_company_id_fkey(name))",
        )
        .order("applied_at", { ascending: false }),
      supabase.from("redistribution_consent").select("*").order("created_at", { ascending: false }),
      supabase
        .from("notifications")
        .select("id, type, payload, created_at, read_at")
        .order("created_at", { ascending: false })
        .limit(10),
      // profiles a recruiter uploaded for this (verified) email address — D-022
      supabase.rpc("my_uploaded_profiles"),
    ]);
  const { data: introData } = await supabase.rpc("my_introduction_requests");
  const { data: savedRows } = await supabase
    .from("saved_jobs")
    .select(`job:jobs(${PUBLIC_JOB_COLUMNS})`)
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(50);
  const savedJobs = ((savedRows ?? []) as unknown as { job: PublicJob | null }[])
    .map((r) => r.job)
    .filter((j): j is PublicJob => !!j);
  const introRequests = (
    (introData ?? []) as {
      id: string;
      status: string;
      message: string | null;
      job_id: string;
      job_title: string;
      company: string;
      location: string | null;
      job_summary: string;
      job_public: boolean;
    }[]
  ).filter((r) => r.status === "waiting_person");
  const uploadedProfiles = (uploaded ?? []) as {
    id: string;
    company_name: string;
    headline: string | null;
    skills_count: number;
    uploaded_at: string;
    claimed: boolean;
  }[];
  const unread = (notes ?? []).filter((n) => !n.read_at).length;
  // Profile strength: the parts of a profile that matching uses (no protected characteristics).
  const checks: [boolean, string][] = [
    [!!candidate.headline, "add a headline"],
    [(candidate.summary ?? "").length > 40, "write a short summary"],
    [!!candidate.location, "add your location"],
    [(candidate.desired_roles ?? []).length > 0, "choose the roles you want"],
    [candidate.experience_years != null && Number(candidate.experience_years) > 0, "add your experience"],
    [!!candidate.contact_email || !!candidate.contact_phone, "add contact details"],
  ];
  const strength = Math.round((checks.filter(([ok]) => ok).length / checks.length) * 100);
  const nextStep = checks.find(([ok]) => !ok)?.[1] ?? "";
  type JobRef = {
    id: string;
    title: string;
    source_type: "verified" | "sourced";
    source_name: string | null;
    source_url: string | null;
    apply_method: string;
    apply_target: string | null;
    source_company_name: string | null;
    location: string | null;
    work_mode: string;
    company: { name: string } | null;
  };

  return (
    <div className="space-y-8">
      <Flash searchParams={await searchParams} />
      <section className="bg-brand-gradient relative isolate overflow-hidden rounded-3xl p-6 text-white shadow-(--shadow-lift) sm:p-8">
        <LogoMark className="pointer-events-none absolute -right-10 -bottom-16 -z-10 h-60 w-60 opacity-15 [--logo-accent:#d8e9ec] [--logo-ink:#fff] sm:h-72 sm:w-72" />
        <div className="pointer-events-none absolute -top-24 -left-20 -z-10 h-60 w-60 rounded-full bg-[#969ae3]/40 blur-3xl" />
        <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <div className="space-y-1">
            <h1 className="text-[1.875rem] font-bold tracking-tight lg:text-[2.5rem]">
              Hi{candidate.full_name ? `, ${candidate.full_name.split(" ")[0]}` : ""} 👋
            </h1>
            <p className="max-w-lg text-violet-100">
              Nothing is sent to an employer unless you approve it here or from an email.
            </p>
            <div className="flex flex-wrap gap-2 pt-4">
              <Link
                href="/jobs"
                className={buttonClasses(
                  "outline",
                  "default",
                  "border-transparent bg-white text-violet-700 hover:bg-violet-50",
                )}
              >
                Browse jobs
              </Link>
              <Link
                href="/candidate/profile"
                className={buttonClasses(
                  "outline",
                  "default",
                  "border-white/30 bg-white/10 text-white hover:bg-white/20",
                )}
              >
                Edit profile
              </Link>
            </div>
          </div>
          <Link
            href="/candidate/profile"
            className="flex items-center gap-4 rounded-2xl bg-white/10 p-4 backdrop-blur transition-colors hover:bg-white/15 md:w-72"
          >
            <svg viewBox="0 0 72 72" className="h-16 w-16 shrink-0 -rotate-90" aria-hidden>
              <circle cx="36" cy="36" r="30" fill="none" stroke="rgb(255 255 255 / 0.2)" strokeWidth="7" />
              <circle
                cx="36"
                cy="36"
                r="30"
                fill="none"
                stroke="#fff"
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={`${(strength / 100) * 188.5} 188.5`}
              />
            </svg>
            <span>
              <span className="block text-2xl font-semibold tabular-nums">{strength}%</span>
              <span className="block text-sm font-medium">Profile strength</span>
              <span className="block text-xs text-violet-100">
                {strength < 100 ? `Next: ${nextStep}` : "Complete. Great work!"}
              </span>
            </span>
          </Link>
        </div>
        <dl className="mt-6 grid grid-cols-3 gap-2 border-t border-white/15 pt-5 text-center sm:max-w-md sm:text-left">
          {[
            ["Matches waiting", matches?.length ?? 0],
            ["Applications", applications?.length ?? 0],
            ["Saved jobs", savedJobs.length],
          ].map(([k, v]) => (
            <div key={k as string}>
              <dd className="text-2xl font-semibold tabular-nums">{v}</dd>
              <dt className="text-xs text-violet-100">{k}</dt>
            </div>
          ))}
        </dl>
      </section>
      {(!candidate.open_to_work || candidate.visibility_paused) && (
        <Alert tone="warning">
          Your profile is {candidate.visibility_paused ? "paused" : "not open to opportunities"} — you won&apos;t get
          new matches.{" "}
          <Link href="/candidate/settings" className="underline">
            Change
          </Link>
        </Alert>
      )}

      {introRequests.map((r) => (
        <Card key={r.id} className="border-violet-300">
          <CardHeader>
            <CardTitle>{r.company} would like to talk to you</CardTitle>
            <CardDescription>
              About the <strong>{r.job_title}</strong> role{r.location ? ` (${r.location})` : ""}. If you agree, they
              see your profile, contact details and resume for this opportunity. If not, they never learn who you are.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {r.job_summary && <p className="line-clamp-4 text-sm">{r.job_summary}</p>}
            {r.message && <p className="text-muted-foreground text-sm italic">&ldquo;{r.message}&rdquo;</p>}
            <div className="flex flex-wrap gap-2">
              <form action={answerIntroduction}>
                <input type="hidden" name="id" value={r.id} />
                <input type="hidden" name="decision" value="accept" />
                <Button>Yes, introduce me</Button>
              </form>
              <form action={answerIntroduction}>
                <input type="hidden" name="id" value={r.id} />
                <input type="hidden" name="decision" value="decline" />
                <Button variant="outline">No thanks</Button>
              </form>
              {r.job_public && (
                <Link href={`/jobs/${r.job_id}`} className={buttonClasses("ghost")}>
                  View the job
                </Link>
              )}
            </div>
          </CardContent>
        </Card>
      ))}

      {uploadedProfiles.map((u) => (
        <Card key={u.id} className="border-sky-300">
          <CardHeader>
            <CardTitle>{u.claimed ? "A recruiter has your resume" : "A recruiter added a profile for you"}</CardTitle>
            <CardDescription>
              <strong>{u.company_name}</strong> added your resume to their private talent pool on{" "}
              {formatDate(u.uploaded_at)}
              {u.headline ? ` (${u.headline}, ${u.skills_count} skills)` : ""}. Only that recruiter&apos;s workspace can
              see it.{" "}
              {u.claimed
                ? "You already added it to your profile. You can ask for it to be deleted from their pool at any time."
                : "Add it to your profile to get matched to jobs right away, or delete it from their pool."}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {!u.claimed && (
              <form action={claimUploadedProfile}>
                <input type="hidden" name="id" value={u.id} />
                <Button>Add to my profile</Button>
              </form>
            )}
            <form action={deleteUploadedProfile}>
              <input type="hidden" name="id" value={u.id} />
              <Button variant="outline">Delete it from their pool</Button>
            </form>
          </CardContent>
        </Card>
      ))}

      {!candidate.headline && !uploadedProfiles.length && (
        <Alert>
          Start by{" "}
          <Link href="/candidate/profile" className="underline">
            uploading your resume
          </Link>{" "}
          so we can match you.
        </Alert>
      )}

      <section aria-labelledby="matches-h" className="space-y-3">
        <h2 id="matches-h" className="text-xl font-semibold tracking-tight lg:text-2xl">
          Matches waiting for you
        </h2>
        {!matches?.length && (
          <EmptyState
            icon={Sparkles}
            title="No matches waiting"
            action={
              <Link href="/jobs" className={buttonClasses("outline", "sm")}>
                Browse open roles
              </Link>
            }
          >
            We check new jobs against your profile every day and email you when one fits.
          </EmptyState>
        )}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {(matches ?? []).map((m) => {
            const job = m.job as unknown as JobRef;
            const company = job.company?.name ?? job.source_company_name ?? "Hiring directly";
            return (
              <Card key={m.id}>
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle>
                      <Link href={`/jobs/${job.id}`} className="hover:underline">
                        {job.title}
                      </Link>
                    </CardTitle>
                    <Badge tone="info">{Math.round(Number(m.score))}% match</Badge>
                  </div>
                  <CardDescription>
                    {company}
                    {job.location ? ` · ${job.location}` : ""}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <p className="text-sm">{m.explanation}</p>
                  {job.source_type === "sourced" ? (
                    <>
                      <SourcedNotice job={job} />
                      {applyHref(job.apply_method, job.apply_target) && (
                        <a
                          className="text-sm underline"
                          href={applyHref(job.apply_method, job.apply_target)!}
                          rel="noopener noreferrer nofollow"
                          target="_blank"
                        >
                          Apply via original listing
                        </a>
                      )}
                      {m.status === "notified" && (
                        <form action={respondToMatch}>
                          <input type="hidden" name="match_id" value={m.id} />
                          <input type="hidden" name="decision" value="view" />
                          <Button size="sm" variant="ghost">
                            Mark as seen
                          </Button>
                        </form>
                      )}
                    </>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <form action={respondToMatch}>
                        <input type="hidden" name="match_id" value={m.id} />
                        <input type="hidden" name="decision" value="approve" />
                        <Button size="sm">Approve &amp; apply</Button>
                      </form>
                      <form action={respondToMatch}>
                        <input type="hidden" name="match_id" value={m.id} />
                        <input type="hidden" name="decision" value="decline" />
                        <Button size="sm" variant="outline">
                          Decline
                        </Button>
                      </form>
                    </div>
                  )}
                  <p className="text-muted-foreground text-xs">Expires {formatDate(m.expires_at)}</p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>

      <section id="visibility" aria-labelledby="vis-h" className="space-y-3">
        <h2 id="vis-h" className="text-xl font-semibold tracking-tight lg:text-2xl">
          Recruiter recommendations
        </h2>
        {!offers?.length && (
          <EmptyState icon={Award} title="No recommendations yet">
            When a recruiter recommends you for other roles, you&apos;ll decide here whether to be visible.
          </EmptyState>
        )}
        {(offers ?? []).map((o) => (
          <Card key={o.id}>
            <CardContent className="space-y-2 pt-5">
              <p>
                <strong>{o.source_label === "a previous employer's recruiter" ? "A recruiter" : o.source_label}</strong>{" "}
                flagged you as strong for <strong>{o.domain}</strong>
                {o.strengths.length > 0 && <> (strengths: {o.strengths.join(", ")})</>}.
              </p>
              <p className="text-muted-foreground text-sm">
                If you opt in, recruiters hiring in this area can see an &ldquo;Interview-vetted&rdquo; card with these
                strengths (not your name or contact details) and you may get more matches. You can withdraw at any time.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={o.status === "opted_in" ? "success" : o.status === "pending" ? "warning" : "muted"}>
                  {o.status.replace("_", " ")}
                </Badge>
                {o.status === "pending" && (
                  <>
                    <form action={setRedistribution}>
                      <input type="hidden" name="id" value={o.id} />
                      <input type="hidden" name="status" value="opted_in" />
                      <Button size="sm">Yes, make me visible for {o.domain}</Button>
                    </form>
                    <form action={setRedistribution}>
                      <input type="hidden" name="id" value={o.id} />
                      <input type="hidden" name="status" value="declined" />
                      <Button size="sm" variant="outline">
                        No thanks
                      </Button>
                    </form>
                  </>
                )}
                {o.status === "opted_in" && (
                  <form action={setRedistribution}>
                    <input type="hidden" name="id" value={o.id} />
                    <input type="hidden" name="status" value="withdrawn" />
                    <Button size="sm" variant="outline">
                      Withdraw
                    </Button>
                  </form>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
      </section>

      <section aria-labelledby="apps-h" className="space-y-3">
        <h2 id="apps-h" className="text-xl font-semibold tracking-tight lg:text-2xl">
          Your applications
        </h2>
        {!applications?.length && (
          <EmptyState icon={Send} title="No applications yet">
            When you approve a match or apply with your Vouch profile, you can follow its progress here.
          </EmptyState>
        )}
        <ul
          className={
            applications?.length ? "divide-border border-border bg-card divide-y rounded-2xl border" : "hidden"
          }
        >
          {(applications ?? []).map((a) => {
            const job = a.job as unknown as {
              id: string;
              title: string;
              apply_instructions: string | null;
              company: { name: string } | null;
            };
            return (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <span className="min-w-0">
                  {job.title} · <span className="text-muted-foreground">{job.company?.name}</span>
                  {job.apply_instructions && (
                    <span className="text-muted-foreground block text-xs whitespace-pre-line">
                      Next steps: {job.apply_instructions}
                    </span>
                  )}
                </span>
                <span className="flex items-center gap-3 text-sm">
                  <Badge tone={stageTone[a.stage as keyof typeof stageTone]}>{a.stage}</Badge>
                  <span className="text-muted-foreground">{formatDate(a.applied_at)}</span>
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      {savedJobs.length > 0 && (
        <section aria-labelledby="saved-h" className="space-y-3">
          <h2 id="saved-h" className="text-xl font-semibold tracking-tight lg:text-2xl">
            Saved jobs
          </h2>
          <JobList jobs={savedJobs} />
        </section>
      )}

      <section aria-labelledby="notes-h" className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 id="notes-h" className="text-xl font-semibold tracking-tight lg:text-2xl">
            Notifications
          </h2>
          {unread > 0 && (
            <form action={markNotificationsRead}>
              <Button size="sm" variant="ghost">
                Mark {unread} as read
              </Button>
            </form>
          )}
        </div>
        {!notes?.length ? (
          <EmptyState icon={Bell} title="You're all caught up">
            New matches and messages about your profile appear here.
          </EmptyState>
        ) : (
          <ul className="divide-border border-border bg-card divide-y rounded-2xl border text-sm">
            {notes.map((n) => (
              <li key={n.id} className="flex items-start gap-3 px-4 py-3">
                <span
                  className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.read_at ? "bg-border" : "bg-primary"}`}
                  aria-hidden
                />
                <span className={`min-w-0 flex-1 ${n.read_at ? "text-muted-foreground" : ""}`}>
                  {n.type === "match"
                    ? `New match: ${(n.payload as { job_title?: string }).job_title ?? "a job"}`
                    : n.type === "redistribution_offer"
                      ? "A recruiter recommended you for other roles"
                      : n.type.replace(/_/g, " ")}
                  {!n.read_at && <span className="sr-only"> (unread)</span>}
                </span>
                <span className="text-muted-foreground shrink-0 text-xs">{formatDate(n.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
