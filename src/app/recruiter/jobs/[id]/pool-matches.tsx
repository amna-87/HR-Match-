import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Network, Users } from "lucide-react";
import { rankPoolForJob, type PoolMatch } from "@/lib/pool/rank";
import { requestNetworkIntro } from "../../network/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { POOL_STATUS_LABELS } from "@/lib/pool/labels";

const NETWORK_STATUS: Record<string, string> = {
  requested: "Requested: waiting for the recruiter",
  waiting_for_candidate: "Accepted: asking the candidate",
  not_available: "Not available",
};

function Score({ score }: { score: number }) {
  return <Badge tone={score >= 70 ? "success" : score >= 50 ? "info" : "muted"}>{Math.round(score)}% fit</Badge>;
}

/**
 * C1: "Top matches from your pool" for one job, plus anonymous cards from pools
 * shared with the Vouch network (introduction only with the person's consent).
 * The own-pool list is selectable for outreach (C2).
 */
export async function PoolMatches({ supabase, jobId }: { supabase: SupabaseClient; jobId: string }) {
  const [{ own }, { data: net }] = await Promise.all([
    rankPoolForJob(supabase, jobId, 30),
    supabase
      .from("network_matches_for_requester")
      .select("id, score, status, anonymous_summary")
      .eq("job_id", jobId)
      .order("score", { ascending: false }),
  ]);
  const network = (net ?? []) as {
    id: string;
    score: number;
    status: keyof typeof NETWORK_STATUS | "available" | "revealed";
    anonymous_summary: {
      title?: string;
      experience?: string;
      city?: string | null;
      education?: string | null;
      skills?: string[];
    };
  }[];
  return (
    <div className="space-y-8">
      <section aria-labelledby="pool-h" className="space-y-3">
        <h2 id="pool-h" className="flex items-center gap-2 text-xl font-semibold tracking-tight lg:text-2xl">
          <Users className="h-5 w-5" aria-hidden /> Top matches from your pool
        </h2>
        {own.length ? (
          <form action={`/recruiter/jobs/${jobId}/outreach`} method="get" className="space-y-3">
            <OwnList own={own} selectable />
            <Button>Send this opportunity to selected</Button>
          </form>
        ) : (
          <p className="text-muted-foreground text-sm">
            No profiles in your talent pool yet.{" "}
            <Link href="/recruiter/talent" className="underline">
              Upload resumes
            </Link>{" "}
            to see matches here.
          </p>
        )}
      </section>

      {network.length > 0 && (
        <section id="network" aria-labelledby="net-h" className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <h2 id="net-h" className="flex items-center gap-2 text-xl font-semibold tracking-tight lg:text-2xl">
              <Network className="h-5 w-5" aria-hidden /> From the Recruiter Network
            </h2>
            <Link href="/recruiter/network" className="text-primary text-sm font-medium hover:underline">
              Network inbox
            </Link>
          </div>
          <p className="text-muted-foreground text-sm">
            Anonymous candidates other recruiters marked “can refer”. Ask for an introduction: the other recruiter
            accepts, then the candidate decides. You see their details only if they say yes.
          </p>
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {network.map((m) => (
              <li key={m.id} className="border-border bg-card space-y-2 rounded-2xl border p-4">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-medium">{m.anonymous_summary.title || "Anonymous candidate"}</p>
                  <Score score={Number(m.score)} />
                </div>
                <p className="text-muted-foreground text-sm">
                  {[m.anonymous_summary.experience, m.anonymous_summary.city, m.anonymous_summary.education]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <p className="text-xs">{(m.anonymous_summary.skills ?? []).join(", ")}</p>
                {m.status === "available" ? (
                  <form action={requestNetworkIntro} className="space-y-2">
                    <input type="hidden" name="match_id" value={m.id} />
                    <input type="hidden" name="back" value={`/recruiter/jobs/${jobId}#network`} />
                    <label className="sr-only" htmlFor={`msg-${m.id}`}>
                      Note to the other recruiter (optional)
                    </label>
                    <textarea
                      id={`msg-${m.id}`}
                      name="note"
                      rows={2}
                      maxLength={1000}
                      placeholder="Optional note, e.g. why this role suits them"
                      className="border-border bg-background w-full rounded-lg border px-3 py-2 text-sm"
                    />
                    <Button size="sm" variant="outline">
                      Request introduction
                    </Button>
                  </form>
                ) : (
                  <p className="text-sm font-medium">
                    {m.status === "revealed" ? (
                      <Link href={`/recruiter/network/${m.id}`} className="text-primary underline">
                        Introduced: view profile
                      </Link>
                    ) : (
                      NETWORK_STATUS[m.status]
                    )}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export function OwnList({ own, selectable = false }: { own: PoolMatch[]; selectable?: boolean }) {
  return (
    <ul className="divide-border border-border bg-card divide-y rounded-2xl border">
      {own.map((m) => (
        <li key={m.candidateId} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-start gap-3">
            {selectable && (
              <input
                type="checkbox"
                name="pool_ids"
                value={m.candidateId}
                disabled={m.doNotContact}
                aria-label={`Select ${m.fullName || "this profile"}`}
                className="mt-1.5"
              />
            )}
            <div className="min-w-0 space-y-1">
              <p className="flex flex-wrap items-center gap-2 font-medium">
                <Link href={`/recruiter/talent/${m.candidateId}`} prefetch={false} className="hover:underline">
                  {m.fullName || "Unnamed profile"}
                </Link>
                {m.status && <Badge>{POOL_STATUS_LABELS[m.status as keyof typeof POOL_STATUS_LABELS]}</Badge>}
                {m.doNotContact && <Badge tone="danger">Do not contact</Badge>}
              </p>
              <p className="text-muted-foreground text-sm">
                {[m.headline, m.location, `${m.experienceYears} yrs`].filter(Boolean).join(" · ")}
              </p>
              <p className="text-sm">{m.reason}</p>
            </div>
          </div>
          <Score score={m.score} />
        </li>
      ))}
    </ul>
  );
}
