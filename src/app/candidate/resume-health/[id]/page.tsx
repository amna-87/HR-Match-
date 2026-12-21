import Link from "next/link";
import { notFound } from "next/navigation";
import { HeartPulse, ShieldCheck } from "lucide-react";
import { requireRole } from "@/lib/auth/session";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { CATEGORIES, CATEGORY_LABEL, type Tip } from "@/lib/resume-health/rules";
import { formatDate } from "@/lib/utils";
import { deleteResumeReport } from "../actions";
import { ReportTools } from "./report-tools";

export const dynamic = "force-dynamic";
export const metadata = { title: "Resume health report", robots: { index: false } };

const PRIORITY: Record<Tip["priority"], { label: string; tone: "danger" | "warning" | "muted" }> = {
  high: { label: "Do first", tone: "danger" },
  medium: { label: "Worth doing", tone: "warning" },
  low: { label: "Nice to have", tone: "muted" },
};

export default async function ResumeReport({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await requireRole("candidate");
  const { data: r } = await supabase
    .from("resume_reports")
    .select("id, score, tips, target_role, created_at")
    .eq("id", id)
    .maybeSingle();
  if (!r) notFound();
  const tips = (r.tips ?? []) as Tip[];
  const text = [
    `Resume health report: ${r.score}/100${r.target_role ? ` (for ${r.target_role})` : ""}`,
    ...CATEGORIES.flatMap((c) => {
      const ts = tips.filter((t) => t.category === c);
      return ts.length ? ["", CATEGORY_LABEL[c], ...ts.map((t) => `- ${t.tip}`)] : [];
    }),
    "",
    "These are suggestions, not a guarantee of interviews or jobs.",
  ].join("\n");
  return (
    <div className="space-y-6">
      <PageHeader
        crumbs={[
          { label: "Dashboard", href: "/candidate" },
          { label: "Resume health check", href: "/candidate/resume-health" },
          { label: "Report" },
        ]}
        icon={HeartPulse}
        title={`Resume health: ${r.score}/100`}
        description={`${r.target_role ? `Checked for ${r.target_role}. ` : ""}${formatDate(r.created_at)}. Private to you.`}
      />
      <div className="max-w-3xl space-y-6">
        <ReportTools text={text} />
        {tips.length === 0 && <p>No issues found. Your resume covers the basics well.</p>}
        {CATEGORIES.map((c) => {
          const ts = tips.filter((t) => t.category === c);
          if (!ts.length) return null;
          return (
            <section
              key={c}
              aria-labelledby={`cat-${c}`}
              className="border-border bg-card space-y-3 rounded-2xl border p-5 print:border-0 print:p-0"
            >
              <h2 id={`cat-${c}`} className="flex items-center gap-2 font-semibold">
                {c === "safety" && <ShieldCheck className="h-4 w-4 text-emerald-600" aria-hidden />}
                {CATEGORY_LABEL[c]}
              </h2>
              <ul className="space-y-3">
                {ts.map((t, i) => (
                  <li key={i} className="flex flex-col gap-1 sm:flex-row sm:items-start sm:gap-3">
                    <Badge tone={PRIORITY[t.priority].tone} className="shrink-0 self-start">
                      {PRIORITY[t.priority].label}
                    </Badge>
                    <span className="text-sm">{t.tip}</span>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
        <p className="text-muted-foreground text-sm">
          These are suggestions, not a guarantee of interviews or jobs. The score is a rough guide to how complete and
          clear your resume is, not a judgement of you. Reports never change your job matches.
        </p>
        <div className="space-y-2 rounded-2xl border border-violet-200 bg-violet-50/60 p-5 dark:border-violet-900 dark:bg-violet-950/40 print:hidden">
          <p className="font-semibold">Want a person to look at it with you?</p>
          <p className="text-muted-foreground text-sm">
            An optional paid session covers which skills to build next and how to position yourself for a role.
          </p>
          <Link href="/career-advice" className={buttonClasses("outline", "sm")}>
            About career advice
          </Link>
        </div>
        <form action={deleteResumeReport} className="print:hidden">
          <input type="hidden" name="id" value={r.id} />
          <button className="text-muted-foreground text-sm underline">Delete this report</button>
        </form>
      </div>
    </div>
  );
}
