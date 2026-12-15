// Job-detail labels and formatting (feature pack §3, D-046). Shared by server and client code.
// Salary is shown exactly as given: never estimated, rounded into bands or converted.

export const SALARY_PERIODS = [
  ["month", "per month"],
  ["year", "per year"],
  ["hour", "per hour"],
] as const;

export const EXPERIENCE_LEVELS = [
  ["entry", "Entry level"],
  ["mid", "Mid level"],
  ["senior", "Senior"],
  ["lead", "Lead / manager"],
] as const;

export const NOT_STATED = "Not stated";

export type SalaryFields = {
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string | null;
  salary_period?: string | null;
};

const n = (v: number) => Number(v).toLocaleString("en-US");

export function periodLabel(p: string | null | undefined) {
  return SALARY_PERIODS.find(([k]) => k === p)?.[1] ?? null;
}

export function experienceLevelLabel(l: string | null | undefined) {
  return EXPERIENCE_LEVELS.find(([k]) => k === l)?.[1] ?? null;
}

/** "PKR 80,000–100,000 per month", "From EUR 50,000", "Up to USD 30 per hour", or null when no salary was given. */
export function formatSalary(j: SalaryFields): string | null {
  const { salary_min: min, salary_max: max } = j;
  if (min == null && max == null) return null;
  const cur = j.salary_currency ? `${j.salary_currency} ` : "";
  const amount =
    min != null && max != null
      ? min === max
        ? `${cur}${n(min)}`
        : `${cur}${n(min)}–${n(max)}`
      : min != null
        ? `From ${cur}${n(min)}`
        : `Up to ${cur}${n(max!)}`;
  const per = periodLabel(j.salary_period);
  return per ? `${amount} ${per}` : amount;
}

export type DetailFields = SalaryFields & {
  experience_level?: string | null;
  min_exp?: number | null;
  max_exp?: number | null;
  education?: string | null;
  openings?: number | null;
  apply_deadline?: string | null;
};

export function experienceText(j: DetailFields): string | null {
  const lvl = experienceLevelLabel(j.experience_level);
  const yrs =
    j.min_exp != null && j.max_exp != null && j.max_exp !== j.min_exp
      ? `${j.min_exp}–${j.max_exp} years`
      : j.min_exp != null
        ? `${j.min_exp}+ years`
        : j.max_exp != null
          ? `Up to ${j.max_exp} years`
          : null;
  return [lvl, yrs].filter(Boolean).join(" · ") || null;
}

export function formatDeadline(d: string | null | undefined): string | null {
  if (!d) return null;
  const date = new Date(`${d.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** The detail rows every job page shows. Empty values become "Not stated" (the row is never hidden). */
export function jobDetailRows(j: DetailFields): { key: string; label: string; value: string; stated: boolean }[] {
  const rows: [string, string, string | null][] = [
    ["salary", "Salary", formatSalary(j)],
    ["experience", "Experience", experienceText(j)],
    ["education", "Education", j.education?.trim() || null],
    ["openings", "Openings", j.openings != null ? String(j.openings) : null],
    ["deadline", "Apply by", formatDeadline(j.apply_deadline)],
  ];
  return rows.map(([key, label, v]) => ({ key, label, value: v ?? NOT_STATED, stated: v != null }));
}
