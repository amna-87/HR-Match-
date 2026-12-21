import Link from "next/link";
import { Check, Gauge, X } from "lucide-react";
import type { JobFit } from "@/lib/matching/explain";
import { buttonClasses } from "@/components/ui/button";

/** §6: how a signed-in candidate fits this job, with the next steps for missing skills. */
export function JobFitCard({ fit }: { fit: JobFit }) {
  const tone =
    fit.score >= 70
      ? "text-emerald-700 dark:text-emerald-300"
      : fit.score >= 45
        ? "text-amber-700 dark:text-amber-300"
        : "text-muted-foreground";
  return (
    <section aria-labelledby="fit-h" className="border-border bg-card space-y-3 rounded-2xl border p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 id="fit-h" className="flex items-center gap-2 text-sm font-semibold">
          <Gauge className="text-primary h-4 w-4" aria-hidden /> Your match
        </h2>
        <p className={`text-2xl font-bold ${tone}`}>
          {fit.score}
          <span className="text-muted-foreground text-sm font-normal">/100</span>
        </p>
      </div>
      <p className="text-sm">{fit.summary}</p>
      {(fit.matched.length > 0 || fit.missing.length > 0) && (
        <ul className="flex flex-wrap gap-1.5 text-xs" aria-label="Key skills">
          {fit.matched.map((s) => (
            <li
              key={`m-${s}`}
              className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
            >
              <Check className="h-3 w-3" aria-hidden />
              <span className="sr-only">You have </span>
              {s}
            </li>
          ))}
          {fit.missing.map((s) => (
            <li
              key={`x-${s}`}
              className="bg-muted text-muted-foreground inline-flex items-center gap-1 rounded-full px-2 py-0.5"
            >
              <X className="h-3 w-3" aria-hidden />
              <span className="sr-only">Missing </span>
              {s}
            </li>
          ))}
        </ul>
      )}
      <p className="text-muted-foreground text-xs">
        This score is an estimate from your skills and experience{fit.fromEngine ? " (from our matching)" : ""}, not a
        decision. It never uses age, gender, religion, nationality or photos.
      </p>
      {fit.missing.length > 0 && (
        <div className="border-border flex flex-col gap-2 border-t pt-3 sm:flex-row lg:flex-col xl:flex-row">
          <Link href="/candidate/resume-health" className={buttonClasses("outline", "sm")}>
            Improve my resume (free)
          </Link>
          <Link href="/career-advice" className={buttonClasses("ghost", "sm")}>
            Get career advice (paid)
          </Link>
        </div>
      )}
    </section>
  );
}
