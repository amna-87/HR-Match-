import Link from "next/link";
import { redirect } from "next/navigation";
import { Bell, Inbox, Network, Settings, Users } from "lucide-react";
import { requireRecruiter } from "@/lib/auth/session";
import { requestNetworkIntro, withdrawNetworkRequest } from "./actions";
import { PageHeader } from "@/components/page-header";
import { Flash } from "@/components/flash";
import { EmptyState } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { NetworkDecide, NetworkRenewLink } from "@/components/network-decide";
import { networkNoticeText } from "@/lib/network/email";
import { cn, formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Recruiter Network" };

type Summary = {
  title?: string;
  experience?: string;
  skills?: string[];
  education?: string | null;
  city?: string | null;
  languages?: string[];
  reason?: string;
};
type ForJob = {
  id: string;
  job_id: string;
  job_title: string;
  score: number;
  anonymous_summary: Summary;
  status: "available" | "requested" | "waiting_for_candidate" | "revealed" | "not_available";
  outcome: string | null;
  requested_at: string | null;
  revealed_at: string | null;
  created_at: string;
  thanked: boolean;
};
type ForPool = {
  match_id: string;
  status: string;
  score: number;
  created_at: string;
  candidate_id: string;
  candidate_name: string | null;
  job_title: string;
  job_location: string | null;
  job_work_mode: string | null;
  job_summary: string | null;
  hiring_company: string | null;
  requester: string | null;
  request_note: string | null;
  requested_at: string | null;
  decision_due_at: string | null;
  consent_sent_at: string | null;
  consent_expires_at: string | null;
  thanked: boolean;
};

const REQUESTER_LABEL: Record<ForJob["status"], [string, "info" | "warning" | "success" | "muted"]> = {
  available: ["Can be requested", "info"],
  requested: ["Requested: waiting for the recruiter", "warning"],
  waiting_for_candidate: ["Accepted: asking the candidate", "warning"],
  revealed: ["Introduced", "success"],
  not_available: ["Not available", "muted"],
};
const POOL_LABEL: Record<string, [string, "info" | "warning" | "success" | "muted" | "danger"]> = {
  notified: ["Matched, no request yet", "info"],
  suggested: ["Matched, no request yet", "info"],
  requested: ["Request waiting for you", "warning"],
  candidate_pending: ["Waiting for the candidate", "warning"],
  revealed: ["Candidate agreed: introduced", "success"],
  candidate_agreed: ["Candidate agreed", "success"],
  candidate_declined: ["Candidate said no", "muted"],
  declined: ["You declined", "muted"],
  expired: ["Expired", "muted"],
  cancelled: ["Cancelled", "muted"],
};

function SummaryCard({ s, score }: { s: Summary; score: number }) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-semibold">{s.title || "Anonymous candidate"}</p>
        <Badge tone={score >= 80 ? "success" : "info"}>{Math.round(score)}% match</Badge>
      </div>
      <p className="text-muted-foreground text-sm">
        {[s.experience, s.city, s.education, s.languages?.length ? s.languages.join(", ") : null]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {!!s.skills?.length && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Top skills">
          {s.skills.map((k) => (
            <li key={k} className="bg-muted rounded-full px-2.5 py-0.5 text-xs">
              {k}
            </li>
          ))}
        </ul>
      )}
      {s.reason && <p className="text-sm">{s.reason}</p>}
    </div>
  );
}

export default async function NetworkInbox({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const { supabase, company, user } = await requireRecruiter();
  if (!company) redirect("/recruiter");
  const tab = sp.tab === "candidates" ? "candidates" : "jobs";
  const [{ data: settings }, { data: forJobs }, { data: forPool }, { data: notes }] = await Promise.all([
    supabase.from("network_settings").select("enabled, suspended_at").eq("workspace_id", company.id).maybeSingle(),
    supabase.from("network_matches_for_requester").select("*").order("created_at", { ascending: false }).limit(200),
    supabase.rpc("network_matches_for_my_pool", { p_ws: company.id }),
    supabase
      .from("notifications")
      .select("id, type, payload, created_at, read_at")
      .eq("user_id", user.id)
      .eq("channel", "in_app")
      .like("type", "network_%")
      .order("created_at", { ascending: false })
      .limit(8),
  ]);
  // seen: mark this person's network notices read
  if ((notes ?? []).some((n) => !n.read_at))
    await supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("user_id", user.id)
      .like("type", "network_%")
      .is("read_at", null);

  const enabled = !!settings?.enabled && !settings?.suspended_at;
  const jobs = (forJobs ?? []) as ForJob[];
  const pool = (forPool ?? []) as ForPool[];
  const waiting = pool.filter((p) => p.status === "requested").length;
  const byJob = new Map<string, ForJob[]>();
  for (const m of jobs) byJob.set(m.job_id, [...(byJob.get(m.job_id) ?? []), m]);
  const back = (t: string) => `/recruiter/network?tab=${t}`;

  return (
    <div className="space-y-6">
      <Flash searchParams={sp} />
      <PageHeader
        crumbs={[{ label: "Dashboard", href: "/recruiter" }, { label: "Recruiter Network" }]}
        icon={Network}
        title="Network inbox"
        description="Recruiters on Vouch help each other. When another recruiter's job matches someone you marked “can refer”, or your job matches theirs, you both hear about it. The candidate always decides."
        actions={
          <Link href="/recruiter/network/settings" className={buttonClasses("outline")}>
            <Settings className="h-4 w-4" aria-hidden /> Settings
          </Link>
        }
      />
      {!enabled && (
        <div className="border-primary/30 bg-primary-soft/50 flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 text-sm">
          <p>
            <strong>The Recruiter Network is off for {company.name}.</strong> Turn it on to receive matches for your
            jobs and to share people you mark “can refer”.
          </p>
          <Link href="/recruiter/network/settings" className={buttonClasses("default", "sm")}>
            Turn it on
          </Link>
        </div>
      )}

      <nav aria-label="Network inbox" className="bg-muted inline-flex rounded-xl p-1">
        {(
          [
            ["jobs", "Matches for my jobs", jobs.filter((j) => j.status === "available").length],
            ["candidates", "Requests about my candidates", waiting],
          ] as const
        ).map(([t, label, n]) => (
          <Link
            key={t}
            href={back(t)}
            aria-current={tab === t ? "page" : undefined}
            className={cn(
              "flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
              tab === t ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
            {n > 0 && <span className="bg-primary text-primary-foreground rounded-full px-2 text-xs">{n}</span>}
          </Link>
        ))}
      </nav>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_280px]">
        <div className="min-w-0 space-y-6">
          {tab === "jobs" ? (
            byJob.size ? (
              [...byJob.values()].map((list) => (
                <section key={list[0].job_id} className="space-y-3">
                  <h2 className="text-lg font-semibold tracking-tight">
                    <Link href={`/recruiter/jobs/${list[0].job_id}`} prefetch={false} className="hover:underline">
                      {list[0].job_title}
                    </Link>
                  </h2>
                  <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {list.map((m) => (
                      <li
                        key={m.id}
                        className="border-border bg-card space-y-3 rounded-2xl border p-4 shadow-(--shadow-card)"
                      >
                        <div className="flex justify-end">
                          <Badge tone={REQUESTER_LABEL[m.status][1]}>{REQUESTER_LABEL[m.status][0]}</Badge>
                        </div>
                        <SummaryCard s={m.anonymous_summary} score={Number(m.score)} />
                        {m.status === "available" && enabled && (
                          <form action={requestNetworkIntro} className="space-y-2">
                            <input type="hidden" name="match_id" value={m.id} />
                            <input type="hidden" name="back" value={back("jobs")} />
                            <label htmlFor={`note-${m.id}`} className="sr-only">
                              Note to the other recruiter (optional)
                            </label>
                            <textarea
                              id={`note-${m.id}`}
                              name="note"
                              rows={2}
                              maxLength={1000}
                              placeholder="Optional note, e.g. why this role suits them"
                              className="border-border bg-background w-full rounded-lg border px-3 py-2 text-sm"
                            />
                            <Button size="sm">Request introduction</Button>
                          </form>
                        )}
                        {(m.status === "requested" || m.status === "waiting_for_candidate") && (
                          <form action={withdrawNetworkRequest}>
                            <input type="hidden" name="match_id" value={m.id} />
                            <input type="hidden" name="back" value={back("jobs")} />
                            <Button size="sm" variant="ghost">
                              Withdraw request
                            </Button>
                          </form>
                        )}
                        <Link
                          href={`/recruiter/network/${m.id}`}
                          prefetch={false}
                          className="text-primary text-sm font-medium hover:underline"
                        >
                          {m.status === "revealed" ? "View profile and resume" : "Details"}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              ))
            ) : (
              <EmptyState icon={Network} title="No network matches yet">
                When you publish a job, Vouch checks other recruiters&apos; shareable candidates and shows anonymous
                matches here.
              </EmptyState>
            )
          ) : pool.length ? (
            <ul className="space-y-3">
              {pool.map((p) => (
                <li
                  key={p.match_id}
                  className="border-border bg-card space-y-3 rounded-2xl border p-4 shadow-(--shadow-card)"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold">
                        <Link href={`/recruiter/talent/${p.candidate_id}`} prefetch={false} className="hover:underline">
                          {p.candidate_name || "Unnamed profile"}
                        </Link>{" "}
                        <span className="text-muted-foreground font-normal">matches</span>{" "}
                        <Link href={`/recruiter/network/${p.match_id}`} prefetch={false} className="hover:underline">
                          {p.job_title}
                        </Link>
                      </p>
                      <p className="text-muted-foreground text-sm">
                        {[p.hiring_company, p.job_location, p.job_work_mode, `${Math.round(Number(p.score))}% match`]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                    <Badge tone={(POOL_LABEL[p.status] ?? ["", "muted"])[1]}>
                      {(POOL_LABEL[p.status] ?? [p.status])[0]}
                    </Badge>
                  </div>
                  {p.requester && (
                    <p className="text-sm">
                      <strong>{p.requester}</strong> asked for an introduction
                      {p.requested_at ? ` on ${formatDate(p.requested_at)}` : ""}.
                      {p.request_note && (
                        <span className="text-muted-foreground italic"> &ldquo;{p.request_note}&rdquo;</span>
                      )}
                    </p>
                  )}
                  {p.status === "requested" && (
                    <>
                      {p.decision_due_at && (
                        <p className="text-muted-foreground text-xs">
                          Please answer by {formatDate(p.decision_due_at)}.
                        </p>
                      )}
                      <NetworkDecide matchId={p.match_id} back={back("candidates")} />
                    </>
                  )}
                  {p.status === "candidate_pending" && (
                    <div className="space-y-2 text-sm">
                      <p className="text-muted-foreground">
                        {p.consent_sent_at
                          ? `Message sent ${formatDate(p.consent_sent_at)}. `
                          : "Message not marked as sent yet. "}
                        Link valid until {p.consent_expires_at ? formatDate(p.consent_expires_at) : "—"}.
                      </p>
                      <NetworkRenewLink matchId={p.match_id} />
                    </div>
                  )}
                  {p.thanked && (
                    <p className="text-sm text-emerald-700 dark:text-emerald-300">
                      The other recruiter said thank you.
                    </p>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={Users}
              title="No requests about your candidates"
              action={
                <Link href="/recruiter/talent" className={buttonClasses("outline", "sm")}>
                  Open my talent pool
                </Link>
              }
            >
              Mark people as “can refer” in your talent pool. When another recruiter&apos;s job matches them,
              you&apos;ll see it here.
            </EmptyState>
          )}
        </div>

        <aside className="space-y-4">
          <section className="border-border bg-card rounded-2xl border p-4 shadow-(--shadow-card)">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <Bell className="text-primary h-4 w-4" aria-hidden /> Recent activity
            </h2>
            {(notes ?? []).length ? (
              <ul className="mt-3 space-y-2 text-sm">
                {notes!.map((n) => (
                  <li key={n.id} className={cn("flex gap-2", n.read_at && "text-muted-foreground")}>
                    {!n.read_at && (
                      <>
                        <span className="bg-primary mt-1.5 h-2 w-2 shrink-0 rounded-full" aria-hidden />
                        <span className="sr-only">New: </span>
                      </>
                    )}
                    <span>
                      {networkNoticeText(n.type, n.payload as Record<string, never>)}{" "}
                      <span className="text-muted-foreground text-xs">{formatDate(n.created_at)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground mt-2 text-sm">Nothing yet.</p>
            )}
          </section>
          <section className="border-border bg-card space-y-2 rounded-2xl border p-4 text-sm shadow-(--shadow-card)">
            <h2 className="flex items-center gap-2 font-semibold">
              <Inbox className="text-primary h-4 w-4" aria-hidden /> How it works
            </h2>
            <ol className="text-muted-foreground list-decimal space-y-1 pl-5">
              <li>You see an anonymous profile that matches your job.</li>
              <li>You ask for an introduction.</li>
              <li>The other recruiter accepts and asks the candidate.</li>
              <li>Only if the candidate says yes, you get their resume and contact details.</li>
            </ol>
            <p className="text-muted-foreground">No fees and no browsing of other pools. This is a goodwill network.</p>
          </section>
        </aside>
      </div>
    </div>
  );
}
