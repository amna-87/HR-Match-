"use client";
import { useActionState } from "react";
import { Flag } from "lucide-react";
import { reportJob, type ReportState } from "@/app/jobs/_actions/report";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/form";

const REASONS = [
  ["filled", "The job is filled or closed"],
  ["fake", "It looks fake"],
  ["scam", "It asks for money or looks like a scam"],
  ["wrong_info", "Some details are wrong"],
] as const;

/** One-tap report (§2). Three reports from different people hide a job until an admin checks it. */
export function ReportJob({ jobId, open, initialReason }: { jobId: string; open?: boolean; initialReason?: string }) {
  const [state, action, pending] = useActionState<ReportState, FormData>(reportJob, {});
  return (
    <details id="report" open={open} className="group text-sm">
      <summary className="text-muted-foreground hover:text-foreground inline-flex cursor-pointer list-none items-center gap-1.5 [&::-webkit-details-marker]:hidden">
        <Flag className="h-4 w-4" aria-hidden /> Report this job
      </summary>
      {state.ok ? (
        <p
          role="status"
          className="mt-3 rounded-xl bg-emerald-50 p-3 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100"
        >
          Thank you. We&apos;ll check it. Jobs reported by several people are hidden until we review them.
        </p>
      ) : (
        <form action={action} className="mt-3 space-y-3">
          <input type="hidden" name="job_id" value={jobId} />
          <fieldset className="space-y-2">
            <legend className="mb-1 font-medium">What&apos;s wrong?</legend>
            {REASONS.map(([v, label]) => (
              <label key={v} className="flex items-center gap-2">
                <input type="radio" name="reason" value={v} defaultChecked={v === initialReason} required />
                {label}
              </label>
            ))}
          </fieldset>
          <label className="block space-y-1">
            <span className="text-muted-foreground text-xs">Anything else? (optional)</span>
            <Textarea name="note" maxLength={500} rows={2} />
          </label>
          {state.error && (
            <p role="alert" className="text-sm text-red-700 dark:text-red-300">
              {state.error}
            </p>
          )}
          <Button size="sm" variant="outline" disabled={pending}>
            {pending ? "Sending…" : "Send report"}
          </Button>
          <p className="text-muted-foreground text-xs">No account needed. We don&apos;t store who you are.</p>
        </form>
      )}
    </details>
  );
}
