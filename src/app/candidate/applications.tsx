import Link from "next/link";
import { CheckCircle2, Circle, ExternalLink, Send } from "lucide-react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { EmptyState } from "@/components/empty-state";
import { formatDate, timeAgo } from "@/lib/utils";
import { jobPath } from "@/lib/slug";
import {
  CANDIDATE_STEPS,
  NO_UPDATE_DAYS,
  candidateStatus,
  closedReasonText,
  isClosedStage,
} from "@/lib/applications/status";
import { markApplicationClosed, trackExternalApplication } from "./actions";

type App = {
  id: string;
  stage: string;
  applied_at: string;
  status_updated_at: string;
  closed_reason: string | null;
  job: { id: string; title: string; apply_instructions: string | null; company: { name: string } | null } | null;
};
type External = {
  job_id: string;
  status: string;
  updated_at: string;
  job: { title: string; location: string | null; public_number: number; source_company_name: string | null } | null;
};

const EXTERNAL_LABEL: Record<string, string> = {
  applied: "Applied externally",
  interview: "Interview",
  offer: "Offer",
  hired: "Hired",
  closed: "Closed",
  no_response: "No response",
};

/** "My applications" (§1, D-048): a simple timeline per application; private self-tracking. */
export async function MyApplications({ supabase }: { supabase: SupabaseClient }) {
  const [{ data: apps }, { data: timeline }, { data: marks }, { data: external }] = await Promise.all([
    supabase
      .from("applications")
      .select(
        "id, stage, applied_at, status_updated_at, closed_reason, job:jobs(id, title, apply_instructions, company:companies!jobs_company_id_fkey(name))",
      )
      .order("applied_at", { ascending: false }),
    supabase.rpc("my_application_timeline"),
    supabase.from("application_candidate_marks").select("application_id, closed_at"),
    supabase
      .from("external_applications")
      .select("job_id, status, updated_at, job:jobs(title, location, public_number, source_company_name)")
      .order("updated_at", { ascending: false }),
  ]);
  const list = (apps ?? []) as unknown as App[];
  const ext = (external ?? []) as unknown as External[];
  const marked = new Map((marks ?? []).map((m) => [m.application_id as string, m.closed_at as string]));
  const steps = new Map<string, { stage: string; changed_at: string }[]>();
  for (const t of (timeline ?? []) as { application_id: string; stage: string; changed_at: string }[])
    steps.set(t.application_id, [...(steps.get(t.application_id) ?? []), t]);

  return (
    <section id="applications" aria-labelledby="apps-h" className="scroll-mt-24 space-y-3">
      <h2 id="apps-h" className="text-xl font-semibold tracking-tight lg:text-2xl">
        Your applications
      </h2>
      {!list.length && !ext.length && (
        <EmptyState icon={Send} title="No applications yet">
          When you approve a match or apply with your Vouch profile, you can follow its progress here.
        </EmptyState>
      )}
      {list.length > 0 && (
        <ul className="grid gap-3">
          {list.map((a) => {
            const status = candidateStatus(a.stage);
            const closed = isClosedStage(a.stage);
            const reached = (label: string) =>
              (steps.get(a.id) ?? []).some((h) => candidateStatus(h.stage) === label) || status === label;
            const when = (label: string) =>
              (steps.get(a.id) ?? []).find((h) => candidateStatus(h.stage) === label)?.changed_at;
            const quiet =
              !closed &&
              !["Offer", "Hired"].includes(status) &&
              Date.now() - new Date(a.status_updated_at).getTime() > NO_UPDATE_DAYS * 86400_000;
            const myClosed = marked.get(a.id);
            return (
              <li key={a.id} className="border-border bg-card space-y-4 rounded-2xl border p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold">{a.job?.title}</p>
                    <p className="text-muted-foreground text-sm">
                      {a.job?.company?.name ?? "Employer"} · applied {formatDate(a.applied_at)}
                    </p>
                  </div>
                  <Badge
                    tone={closed || myClosed ? "muted" : status === "Hired" || status === "Offer" ? "success" : "info"}
                  >
                    {myClosed ? "Closed (by you)" : status}
                  </Badge>
                </div>
                {!closed ? (
                  <ol className="grid grid-cols-3 gap-2 sm:grid-cols-6" aria-label="Progress">
                    {CANDIDATE_STEPS.map((label) => {
                      const done = reached(label);
                      const at = when(label);
                      return (
                        <li key={label} className="flex items-start gap-1.5 text-xs">
                          {done ? (
                            <CheckCircle2 className="text-primary mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                          ) : (
                            <Circle className="text-muted-foreground/50 mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                          )}
                          <span>
                            <span className={done ? "font-medium" : "text-muted-foreground"}>{label}</span>
                            {done && at && <span className="text-muted-foreground block">{formatDate(at)}</span>}
                            <span className="sr-only">{done ? " (done)" : " (not yet)"}</span>
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                ) : (
                  <p className="bg-muted rounded-xl px-3 py-2 text-sm">
                    Closed {formatDate(a.status_updated_at)}. {closedReasonText(a.closed_reason)}
                  </p>
                )}
                {a.job?.apply_instructions && !closed && (
                  <p className="text-muted-foreground text-xs whitespace-pre-line">
                    Next steps from the employer: {a.job.apply_instructions}
                  </p>
                )}
                {myClosed ? (
                  <form action={markApplicationClosed} className="flex items-center gap-3 text-sm">
                    <input type="hidden" name="application_id" value={a.id} />
                    <input type="hidden" name="closed" value="false" />
                    <span className="text-muted-foreground">
                      You marked this closed on {formatDate(myClosed)}. Only you see this.
                    </span>
                    <Button size="sm" variant="ghost">
                      Undo
                    </Button>
                  </form>
                ) : quiet ? (
                  <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm dark:border-amber-800 dark:bg-amber-950/40">
                    <span className="mr-auto">
                      <strong>No update yet</strong> (last change {timeAgo(a.status_updated_at)}).
                    </span>
                    <form action={markApplicationClosed}>
                      <input type="hidden" name="application_id" value={a.id} />
                      <Button size="sm" variant="outline">
                        Mark as closed
                      </Button>
                    </form>
                    <Link
                      href={`/jobs?q=${encodeURIComponent(a.job?.title ?? "")}`}
                      className={buttonClasses("outline", "sm")}
                    >
                      Find similar jobs
                    </Link>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {ext.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-muted-foreground text-sm font-semibold">Applied on other sites (tracked by you)</h3>
          <ul className="divide-border border-border bg-card divide-y rounded-2xl border">
            {ext.map((e) => (
              <li key={e.job_id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  {e.job ? (
                    <Link href={jobPath({ ...e.job, title: e.job.title })} className="font-medium hover:underline">
                      {e.job.title}
                    </Link>
                  ) : (
                    <span className="font-medium">A job that is no longer listed</span>
                  )}
                  <p className="text-muted-foreground flex items-center gap-1 text-xs">
                    <ExternalLink className="h-3 w-3" aria-hidden /> {EXTERNAL_LABEL[e.status]} · updated{" "}
                    {timeAgo(e.updated_at)}
                  </p>
                </div>
                <form action={trackExternalApplication} className="flex items-center gap-2">
                  <input type="hidden" name="job_id" value={e.job_id} />
                  <label htmlFor={`ext-${e.job_id}`} className="sr-only">
                    Status
                  </label>
                  <select
                    id={`ext-${e.job_id}`}
                    name="status"
                    defaultValue={e.status}
                    className="border-border bg-background h-9 rounded-lg border px-2 text-sm"
                  >
                    {Object.entries(EXTERNAL_LABEL).map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                  <Button size="sm" variant="outline">
                    Save
                  </Button>
                </form>
              </li>
            ))}
          </ul>
          <p className="text-muted-foreground text-xs">
            Vouch can&apos;t see what happens on other sites, so you keep these up to date yourself. Nobody else sees
            them.
          </p>
        </div>
      )}
    </section>
  );
}
