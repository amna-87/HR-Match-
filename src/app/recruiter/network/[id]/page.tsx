import { Breadcrumbs } from "@/components/breadcrumbs";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CheckCircle2, Circle, Download, Flag, Heart } from "lucide-react";
import { requireRecruiter } from "@/lib/auth/session";
import { reportNetworkMatch, setNetworkOutcome, thankRecruiter } from "../actions";
import { Flash } from "@/components/flash";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { Select } from "@/components/ui/form";
import { NetworkDecide, NetworkRenewLink } from "@/components/network-decide";
import { formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Network match" };

type Summary = {
  title?: string;
  experience?: string;
  skills?: string[];
  education?: string | null;
  city?: string | null;
  languages?: string[];
  reason?: string;
};

function Timeline({ steps }: { steps: { label: string; at: string | null; done: boolean }[] }) {
  return (
    <ol className="space-y-3">
      {steps.map((s) => (
        <li key={s.label} className="flex items-start gap-3 text-sm">
          {s.done ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-label="Done" />
          ) : (
            <Circle className="text-muted-foreground mt-0.5 h-4 w-4 shrink-0" aria-label="Not yet" />
          )}
          <span className={s.done ? "" : "text-muted-foreground"}>
            {s.label}
            {s.at && <span className="text-muted-foreground"> · {formatDate(s.at)}</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

function ReportForm({ matchId, back }: { matchId: string; back: string }) {
  return (
    <details className="text-sm">
      <summary className="text-muted-foreground flex cursor-pointer items-center gap-1.5">
        <Flag className="h-3.5 w-3.5" aria-hidden /> Report misuse or spam
      </summary>
      <form action={reportNetworkMatch} className="mt-2 flex flex-col gap-2 sm:flex-row">
        <input type="hidden" name="match_id" value={matchId} />
        <input type="hidden" name="back" value={back} />
        <label htmlFor="reason" className="sr-only">
          What went wrong
        </label>
        <input
          id="reason"
          name="reason"
          required
          minLength={3}
          maxLength={1000}
          placeholder="What went wrong?"
          className="border-border bg-background h-10 min-w-0 flex-1 rounded-lg border px-3"
        />
        <Button size="sm" variant="outline">
          Send report
        </Button>
      </form>
    </details>
  );
}

export default async function NetworkMatch({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string>>;
}) {
  const { id } = await params;
  const { supabase, company } = await requireRecruiter();
  if (!company) redirect("/recruiter");
  const back = `/recruiter/network/${id}`;
  const { data: asRequester } = await supabase
    .from("network_matches_for_requester")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (asRequester) {
    const m = asRequester as {
      id: string;
      job_id: string;
      job_title: string;
      score: number;
      anonymous_summary: Summary;
      status: string;
      outcome: string | null;
      requested_at: string | null;
      request_note: string | null;
      revealed_at: string | null;
      created_at: string;
      thanked: boolean;
    };
    const { data: prof } = await supabase.rpc("network_revealed_profile", { p_match_id: id });
    const p = (prof ?? [])[0] as
      | {
          full_name: string | null;
          contact_email: string | null;
          contact_phone: string | null;
          headline: string | null;
          location: string | null;
          experience_years: number;
          skills: string[];
          languages: string[];
          has_resume: boolean;
        }
      | undefined;
    const s = m.anonymous_summary;
    const closed = m.status === "not_available";
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <Flash searchParams={await searchParams} />
        <Breadcrumbs
          items={[
            { label: "Dashboard", href: "/recruiter" },
            { label: "Recruiter Network", href: "/recruiter/network" },
            { label: m.job_title },
          ]}
        />
        <div className="space-y-1">
          <p className="text-primary text-sm font-semibold">Network match for your job</p>
          <h1 className="text-[1.875rem] font-bold tracking-tight lg:text-[2.5rem]">{m.job_title}</h1>
        </div>
        <section className="border-border bg-card space-y-4 rounded-2xl border p-5 shadow-(--shadow-card)">
          {p ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-semibold">{p.full_name || "Candidate"}</h2>
                <Badge tone="success">Introduced {m.revealed_at ? formatDate(m.revealed_at) : ""}</Badge>
              </div>
              <p className="text-muted-foreground">
                {[p.headline, p.location, `${Number(p.experience_years) || 0} yrs`].filter(Boolean).join(" · ")}
              </p>
              <dl className="grid gap-2 text-sm sm:grid-cols-[120px_1fr]">
                <dt className="text-muted-foreground">Email</dt>
                <dd>
                  {p.contact_email ? (
                    <a href={`mailto:${p.contact_email}`} className="text-primary underline">
                      {p.contact_email}
                    </a>
                  ) : (
                    "—"
                  )}
                </dd>
                <dt className="text-muted-foreground">Phone</dt>
                <dd>{p.contact_phone ?? "—"}</dd>
                <dt className="text-muted-foreground">Skills</dt>
                <dd>{p.skills.join(", ") || "—"}</dd>
              </dl>
              {p.has_resume && (
                <a href={`/api/recruiter/network-resume/${m.id}`} className={buttonClasses("outline")}>
                  <Download className="h-4 w-4" aria-hidden /> Download resume
                </a>
              )}
              <p className="text-muted-foreground text-sm">
                The candidate agreed to this introduction. Contact them directly.
              </p>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xl font-semibold">{closed ? "Not available" : s.title || "Anonymous candidate"}</h2>
                <Badge tone="info">{Math.round(Number(m.score))}% match</Badge>
              </div>
              {!closed && (
                <>
                  <p className="text-muted-foreground">
                    {[s.experience, s.city, s.education].filter(Boolean).join(" · ")}
                  </p>
                  {!!s.skills?.length && <p className="text-sm">{s.skills.join(", ")}</p>}
                  {s.reason && <p className="text-sm">{s.reason}</p>}
                  <p className="text-muted-foreground text-xs">
                    Anonymous until the candidate agrees. Name, contacts and resume are hidden.
                  </p>
                </>
              )}
            </>
          )}
        </section>
        <section className="border-border bg-card rounded-2xl border p-5 shadow-(--shadow-card)">
          <h2 className="mb-3 font-semibold">Progress</h2>
          <Timeline
            steps={[
              { label: "Matched to your job", at: m.created_at, done: true },
              { label: "You asked for an introduction", at: m.requested_at, done: !!m.requested_at },
              {
                label: "The other recruiter accepted and asked the candidate",
                at: null,
                done: ["waiting_for_candidate", "revealed"].includes(m.status),
              },
              { label: "The candidate agreed", at: m.revealed_at, done: m.status === "revealed" },
            ]}
          />
          {m.request_note && (
            <p className="text-muted-foreground mt-3 text-sm italic">Your note: &ldquo;{m.request_note}&rdquo;</p>
          )}
        </section>
        {m.status === "revealed" && (
          <section className="border-border bg-card flex flex-wrap items-end gap-4 rounded-2xl border p-5 shadow-(--shadow-card)">
            {m.thanked ? (
              <p className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-300">
                <Heart className="h-4 w-4" aria-hidden /> You thanked the other recruiter.
              </p>
            ) : (
              <form action={thankRecruiter}>
                <input type="hidden" name="match_id" value={m.id} />
                <input type="hidden" name="back" value={back} />
                <Button variant="outline">
                  <Heart className="h-4 w-4" aria-hidden /> Say thank you
                </Button>
              </form>
            )}
            <form action={setNetworkOutcome} className="flex items-end gap-2">
              <input type="hidden" name="match_id" value={m.id} />
              <input type="hidden" name="back" value={back} />
              <label className="space-y-1.5 text-sm">
                <span className="block font-medium">Outcome (optional)</span>
                <Select name="outcome" defaultValue={m.outcome ?? ""} className="h-10 w-48">
                  <option value="" disabled>
                    Choose…
                  </option>
                  <option value="interviewing">Interviewing</option>
                  <option value="hired">Hired</option>
                  <option value="not_hired">Not hired</option>
                </Select>
              </label>
              <Button variant="ghost" size="sm">
                Save
              </Button>
            </form>
          </section>
        )}
        <ReportForm matchId={m.id} back={back} />
      </div>
    );
  }

  // The sharing side: one of our people
  const { data: mine } = await supabase.rpc("network_matches_for_my_pool", { p_ws: company.id });
  const r = ((mine ?? []) as Record<string, string | number | boolean | null>[]).find((x) => x.match_id === id);
  if (!r) notFound();
  const st = String(r.status);
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Flash searchParams={await searchParams} />
      <Breadcrumbs
        items={[
          { label: "Dashboard", href: "/recruiter" },
          { label: "Recruiter Network", href: "/recruiter/network?tab=candidates" },
          { label: String(r.job_title) },
        ]}
      />
      <div className="space-y-1">
        <p className="text-primary text-sm font-semibold">A job that matches your candidate</p>
        <h1 className="text-[1.875rem] font-bold tracking-tight lg:text-[2.5rem]">{String(r.job_title)}</h1>
        <p className="text-muted-foreground">
          {[r.hiring_company, r.job_location, r.job_work_mode, `${Math.round(Number(r.score))}% match`]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </div>
      <section className="border-border bg-card space-y-3 rounded-2xl border p-5 shadow-(--shadow-card)">
        <p className="text-sm">
          Your candidate:{" "}
          <Link
            href={`/recruiter/talent/${r.candidate_id}`}
            prefetch={false}
            className="text-primary font-medium underline"
          >
            {String(r.candidate_name ?? "Unnamed profile")}
          </Link>
        </p>
        {r.job_summary && <p className="text-sm">{String(r.job_summary)}</p>}
        {r.requester && (
          <p className="text-sm">
            <strong>{String(r.requester)}</strong> asked for an introduction
            {r.requested_at ? ` on ${formatDate(String(r.requested_at))}` : ""}.
            {r.request_note && (
              <span className="text-muted-foreground italic"> &ldquo;{String(r.request_note)}&rdquo;</span>
            )}
          </p>
        )}
        {st === "requested" && <NetworkDecide matchId={id} back={back} />}
        {st === "candidate_pending" && <NetworkRenewLink matchId={id} />}
        {st === "revealed" && (
          <p className="text-sm text-emerald-700 dark:text-emerald-300">
            The candidate agreed; the other recruiter now has their details.
          </p>
        )}
        {r.decision_note && (
          <p className="text-muted-foreground text-xs">Your private note: {String(r.decision_note)}</p>
        )}
      </section>
      <section className="border-border bg-card rounded-2xl border p-5 shadow-(--shadow-card)">
        <h2 className="mb-3 font-semibold">Progress</h2>
        <Timeline
          steps={[
            { label: "Matched", at: String(r.created_at), done: true },
            { label: "Introduction requested", at: (r.requested_at as string) ?? null, done: !!r.requested_at },
            {
              label: "You accepted and asked the candidate",
              at: (r.consent_sent_at as string) ?? null,
              done: ["candidate_pending", "revealed", "candidate_declined", "candidate_agreed"].includes(st),
            },
            {
              label: st === "candidate_declined" ? "The candidate said no" : "The candidate agreed",
              at: null,
              done: ["revealed", "candidate_declined", "candidate_agreed"].includes(st),
            },
          ]}
        />
      </section>
      <ReportForm matchId={id} back={back} />
    </div>
  );
}
