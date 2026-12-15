import Link from "next/link";
import { Flag, Network } from "lucide-react";
import { requireRole } from "@/lib/auth/session";
import { resolveNetworkReport, setNetworkSuspension } from "./actions";
import { PageHeader } from "@/components/page-header";
import { Flash } from "@/components/flash";
import { EmptyState } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Recruiter Network (admin)" };

export default async function AdminNetwork({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const { supabase } = await requireRole("admin");
  const [{ data: reports }, { data: settings }, { data: matches }] = await Promise.all([
    supabase
      .from("network_reports")
      .select("id, match_id, reason, status, created_at, reporter_workspace_id, reported_workspace_id")
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("network_settings")
      .select(
        "workspace_id, enabled, terms_accepted_at, suspended_at, suspended_reason, requests_paused_at, company:companies(name)",
      ),
    supabase.from("network_matches").select("status, requesting_workspace_id, sharing_workspace_id").limit(5000),
  ]);
  const names = new Map(
    ((settings ?? []) as unknown as { workspace_id: string; company: { name: string } | null }[]).map((s) => [
      s.workspace_id,
      s.company?.name ?? "Workspace",
    ]),
  );
  const count = (ws: string, side: "requesting_workspace_id" | "sharing_workspace_id", statuses?: string[]) =>
    (matches ?? []).filter((m) => m[side] === ws && (!statuses || statuses.includes(m.status as string))).length;
  const open = (reports ?? []).filter((r) => r.status === "open");

  return (
    <div className="space-y-6">
      <Flash searchParams={await searchParams} />
      <PageHeader
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Recruiter Network" }]}
        icon={Network}
        title="Recruiter Network"
        description="Reports of misuse, and which workspaces use the network. Suspending a workspace cancels its open matches; restoring it also lifts an automatic request pause. Every action is in the audit log."
      />
      <section className="space-y-3" aria-labelledby="rep-h">
        <h2 id="rep-h" className="flex items-center gap-2 text-xl font-semibold tracking-tight lg:text-2xl">
          <Flag className="h-5 w-5" aria-hidden /> Open reports ({open.length})
        </h2>
        {open.length ? (
          <ul className="divide-border border-border bg-card divide-y rounded-2xl border">
            {open.map((r) => (
              <li key={r.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 text-sm">
                  <p>
                    <strong>{names.get(r.reporter_workspace_id as string) ?? "A workspace"}</strong> reported{" "}
                    <strong>{names.get(r.reported_workspace_id as string) ?? "a workspace"}</strong>: &ldquo;{r.reason}
                    &rdquo;
                  </p>
                  <p className="text-muted-foreground text-xs">
                    {formatDate(r.created_at as string)} · match {String(r.match_id).slice(0, 8)}
                  </p>
                </div>
                <form action={resolveNetworkReport}>
                  <input type="hidden" name="id" value={r.id as string} />
                  <Button size="sm" variant="outline">
                    Mark resolved
                  </Button>
                </form>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={Flag} title="No open reports">
            Reports from recruiters appear here.
          </EmptyState>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="ws-h">
        <h2 id="ws-h" className="flex items-center gap-2 text-xl font-semibold tracking-tight lg:text-2xl">
          <Network className="h-5 w-5" aria-hidden /> Workspaces
        </h2>
        {(settings ?? []).length ? (
          <ul className="divide-border border-border bg-card divide-y rounded-2xl border">
            {(settings ?? []).map((s) => {
              const ws = s.workspace_id as string;
              return (
                <li key={ws} className="flex flex-col gap-3 px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0 space-y-1 text-sm">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      {names.get(ws)}
                      {s.suspended_at ? (
                        <Badge tone="danger">Suspended</Badge>
                      ) : s.enabled ? (
                        <Badge tone="success">On</Badge>
                      ) : (
                        <Badge tone="muted">Off</Badge>
                      )}
                      {s.requests_paused_at && !s.suspended_at && <Badge tone="warning">Requests paused</Badge>}
                    </p>
                    <p className="text-muted-foreground text-xs">
                      Terms{" "}
                      {s.terms_accepted_at ? `accepted ${formatDate(s.terms_accepted_at as string)}` : "not accepted"} ·{" "}
                      {count(ws, "requesting_workspace_id")} matches for its jobs ·{" "}
                      {count(ws, "requesting_workspace_id", [
                        "requested",
                        "candidate_pending",
                        "revealed",
                        "declined",
                        "candidate_declined",
                      ])}{" "}
                      requests sent · {count(ws, "sharing_workspace_id")} matches about its people
                      {s.suspended_reason ? ` · reason: ${s.suspended_reason}` : ""}
                    </p>
                  </div>
                  <form action={setNetworkSuspension} className="flex flex-col gap-2 sm:flex-row">
                    <input type="hidden" name="workspace_id" value={ws} />
                    <input type="hidden" name="suspend" value={String(!s.suspended_at)} />
                    {!s.suspended_at && (
                      <>
                        <label htmlFor={`r-${ws}`} className="sr-only">
                          Reason
                        </label>
                        <input
                          id={`r-${ws}`}
                          name="reason"
                          placeholder="Reason"
                          className="border-border bg-background h-8 min-w-0 rounded-md border px-2 text-sm lg:w-44"
                        />
                      </>
                    )}
                    <Button size="sm" variant={s.suspended_at || s.requests_paused_at ? "outline" : "destructive"}>
                      {s.suspended_at ? "Restore access" : "Suspend"}
                    </Button>
                  </form>
                  {s.requests_paused_at && !s.suspended_at && (
                    <form action={setNetworkSuspension}>
                      <input type="hidden" name="workspace_id" value={ws} />
                      <input type="hidden" name="suspend" value="false" />
                      <Button size="sm" variant="outline">
                        Lift request pause
                      </Button>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState icon={Network} title="No workspace has joined yet">
            Workspaces appear here once they open the network settings.
          </EmptyState>
        )}
      </section>
      <p className="text-muted-foreground text-sm">
        Every network step is logged in the{" "}
        <Link href="/admin/audit?action=network." className="text-primary underline">
          audit log
        </Link>
        .
      </p>
    </div>
  );
}
