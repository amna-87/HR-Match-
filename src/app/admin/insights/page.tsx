import { LineChart } from "lucide-react";
import { requireRole } from "@/lib/auth/session";
import { PageHeader } from "@/components/page-header";
import { Flash } from "@/components/flash";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { UsageTrends, last30Days } from "@/components/admin/usage-trends";
import { formatDate } from "@/lib/utils";
import { markSiteFeedbackRead } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Usage & feedback" };

export default async function Insights({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const { supabase } = await requireRole("admin");
  const days = last30Days();
  const [{ data: rows }, { data: feedback }] = await Promise.all([
    supabase.from("analytics_daily").select("day, event, n").gte("day", days[0]),
    supabase
      .from("site_feedback")
      .select("id, message, email, page, status, created_at")
      .order("created_at", { ascending: false })
      .limit(100),
  ]);
  const counts = new Map<string, Map<string, number>>();
  for (const r of rows ?? []) {
    const m = counts.get(r.event) ?? new Map<string, number>();
    m.set(String(r.day).slice(0, 10), r.n);
    counts.set(r.event, m);
  }
  const unread = (feedback ?? []).filter((f) => f.status === "new").length;
  return (
    <div className="space-y-8">
      <Flash searchParams={sp} />
      <PageHeader
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Usage & feedback" }]}
        icon={LineChart}
        title="Usage & feedback"
        description="Anonymous daily counts kept in Vouch's own database: no names, accounts, IP addresses or cookies. Days are UTC."
      />
      <section aria-labelledby="usage-h" className="space-y-3">
        <h2 id="usage-h" className="text-xl font-semibold">
          Last 30 days
        </h2>
        <UsageTrends days={days} counts={counts} />
      </section>
      <section aria-labelledby="fb-h" className="space-y-3">
        <h2 id="fb-h" className="text-xl font-semibold">
          &ldquo;How can we improve Vouch?&rdquo; {unread > 0 && <Badge tone="warning">{unread} new</Badge>}
        </h2>
        {(feedback ?? []).length === 0 ? (
          <p className="text-muted-foreground text-sm">No messages yet.</p>
        ) : (
          <ul className="divide-border border-border bg-card divide-y rounded-2xl border">
            {(feedback ?? []).map((f) => (
              <li key={f.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <p className={f.status === "new" ? "font-medium" : ""}>{f.message}</p>
                  <p className="text-muted-foreground text-xs">
                    {formatDate(f.created_at)}
                    {f.page ? ` · on ${f.page}` : ""}
                    {f.email ? ` · reply to ${f.email}` : ""}
                  </p>
                </div>
                {f.status === "new" && (
                  <form action={markSiteFeedbackRead}>
                    <input type="hidden" name="id" value={f.id} />
                    <Button size="sm" variant="outline">
                      Mark read
                    </Button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
