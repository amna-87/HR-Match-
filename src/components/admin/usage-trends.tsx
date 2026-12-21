// Admin: anonymous daily counts for the last 30 days (feature pack §10, D-054). Counts only,
// no personal data. One row per event: 30-day total, last 7 days, and a sparkline of daily bars
// (each day has its own hover tooltip). The table itself is the accessible view.
import type { AnalyticsEvent } from "@/lib/analytics";

export const EVENT_LABEL: Record<AnalyticsEvent, string> = {
  signup: "Sign-ups",
  resume_upload: "Resumes uploaded",
  job_view: "Job views",
  search: "Searches",
  application: "Applications",
  reveal: "Contact reveals",
  report: "Job reports",
  job_submitted: "Jobs shared",
  resume_report: "Resume reports",
  consultation_request: "Consultation requests",
  feedback: "Feedback messages",
  return_visit: "Return visits (within 7 days)",
};

const W = 150;
const H = 28;
const DAYS = 30;

export function UsageTrends({ days, counts }: { days: string[]; counts: Map<string, Map<string, number>> }) {
  const slot = W / days.length;
  const barW = slot - 2; // 2px surface gap between bars
  return (
    <div className="border-border overflow-x-auto rounded-2xl border">
      <table className="w-full min-w-[520px] text-sm">
        <thead className="bg-muted/50 text-left">
          <tr>
            <th scope="col" className="px-4 py-2 font-semibold">
              Event
            </th>
            <th scope="col" className="px-4 py-2 text-right font-semibold">
              30 days
            </th>
            <th scope="col" className="px-4 py-2 text-right font-semibold">
              Last 7
            </th>
            <th scope="col" className="px-4 py-2 font-semibold">
              Per day
            </th>
          </tr>
        </thead>
        <tbody className="divide-border divide-y">
          {(Object.keys(EVENT_LABEL) as AnalyticsEvent[]).map((ev) => {
            const byDay = counts.get(ev) ?? new Map<string, number>();
            const series = days.map((d) => byDay.get(d) ?? 0);
            const total = series.reduce((a, b) => a + b, 0);
            const week = series.slice(-7).reduce((a, b) => a + b, 0);
            const max = Math.max(1, ...series);
            return (
              <tr key={ev}>
                <th scope="row" className="px-4 py-2 text-left font-normal">
                  {EVENT_LABEL[ev]}
                </th>
                <td className="px-4 py-2 text-right font-semibold tabular-nums">{total.toLocaleString("en")}</td>
                <td className="text-muted-foreground px-4 py-2 text-right tabular-nums">{week.toLocaleString("en")}</td>
                <td className="px-4 py-2">
                  <svg
                    width={W}
                    height={H}
                    viewBox={`0 0 ${W} ${H}`}
                    role="img"
                    aria-label={`${EVENT_LABEL[ev]} per day over the last 30 days, ${total} in total`}
                    className="text-primary block"
                  >
                    <line x1={0} y1={H - 0.5} x2={W} y2={H - 0.5} stroke="var(--border)" strokeWidth={1} />
                    {series.map((n, i) => {
                      const h = n === 0 ? 0 : Math.max(2, (n / max) * (H - 2));
                      return (
                        <g key={days[i]}>
                          {h > 0 && (
                            <rect x={i * slot + 1} y={H - 1 - h} width={barW} height={h} rx={1} fill="currentColor" />
                          )}
                          {/* hit target: the full column, larger than the bar */}
                          <rect x={i * slot} y={0} width={slot} height={H} fill="transparent">
                            <title>{`${days[i]}: ${n.toLocaleString("en")}`}</title>
                          </rect>
                        </g>
                      );
                    })}
                  </svg>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** The last 30 days as YYYY-MM-DD (UTC), oldest first. */
export function last30Days(now = new Date()): string[] {
  return Array.from({ length: DAYS }, (_, i) =>
    new Date(now.getTime() - (DAYS - 1 - i) * 86400_000).toISOString().slice(0, 10),
  );
}
