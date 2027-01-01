import { SearchSuggest } from "@/components/search-suggest";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { trackPage } from "@/lib/analytics";
import { LogoBackdrop } from "@/components/logo";
import Link from "next/link";
import { Search } from "lucide-react";
import { getSession } from "@/lib/auth/session";
import { JobList, PUBLIC_JOB_COLUMNS, type PublicJob } from "@/components/job-list";
import { buttonClasses } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { EXPERIENCE_LEVELS } from "@/lib/jobs/details";

export const metadata = {
  title: "Browse jobs",
  description: "Search every open job on Vouch by keyword, location, work mode, job type and date. No account needed.",
};
export const dynamic = "force-dynamic";

const PAGE = 30;
const MODES = [
  ["", "All"],
  ["remote", "Remote"],
  ["hybrid", "Hybrid"],
  ["onsite", "On-site"],
] as const;
const TYPES = [
  ["", "Any type"],
  ["full_time", "Full-time"],
  ["part_time", "Part-time"],
  ["contract", "Contract"],
  ["internship", "Internship"],
  ["temporary", "Temporary"],
  ["freelance", "Freelance"],
] as const;
const DATES = [
  ["", "Any time"],
  ["1", "Last 24 hours"],
  ["7", "Last 7 days"],
  ["30", "Last 30 days"],
] as const;

const LEVELS = [["", "Any level"], ...EXPERIENCE_LEVELS] as const;
const SALARY = [
  ["", "Any salary"],
  ["stated", "Salary stated"],
  ["none", "Salary not stated"],
] as const;
const CURRENCIES = ["PKR", "USD", "EUR", "GBP", "AED", "SAR"] as const;

// strip characters that have meaning in PostgREST filter syntax
const clean = (s: string) =>
  s
    .replace(/[%,()*\\.:]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);

// Words to search for: skip filler words so "jobs in Lahore" means "Lahore".
const STOP = new Set([
  "a",
  "an",
  "and",
  "at",
  "for",
  "in",
  "of",
  "on",
  "or",
  "the",
  "to",
  "job",
  "jobs",
  "role",
  "roles",
]);
const words = (s: string) => {
  const all = s.split(" ").filter((w) => w.length > 1 || /\d/.test(w));
  const kept = all.filter((w) => !STOP.has(w.toLowerCase()));
  return (kept.length ? kept : all).slice(0, 6);
};

// Public: anyone can search ALL listed jobs, no account and no page limit (7c).
export default async function JobsPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const q = clean(sp.q ?? "");
  const loc = clean(sp.location ?? "");
  const mode = MODES.some(([m]) => m && m === sp.mode) ? sp.mode : "";
  const type = TYPES.some(([t]) => t && t === sp.type) ? sp.type : "";
  const days = DATES.some(([d]) => d && d === sp.posted) ? sp.posted : "";
  const level = LEVELS.some(([l]) => l && l === sp.level) ? sp.level : "";
  const sal = SALARY.some(([v]) => v && v === sp.salary) ? sp.salary : "";
  const smin = /^\d{1,9}$/.test(sp.smin ?? "") && Number(sp.smin) > 0 ? sp.smin : "";
  const cur = (CURRENCIES as readonly string[]).includes(sp.cur ?? "") ? sp.cur : "";
  const page = Math.max(0, Math.min(1000, Number(sp.page) || 0));
  const { supabase } = await getSession();
  let jobs: PublicJob[] = [];
  let total = 0;
  if (supabase) {
    let query = supabase
      .from("jobs")
      .select(PUBLIC_JOB_COLUMNS, { count: "exact" })
      .eq("status", "published")
      .eq("visibility", "public")
      .order("published_at", { ascending: false })
      .range(page * PAGE, page * PAGE + PAGE - 1);
    // Every word must appear somewhere (title, summary, location or company), in any order.
    const qWords = words(q);
    if (qWords.length) {
      // employer jobs keep their company name in `companies`, so find matching company ids first
      const { data: cos } = await supabase
        .from("companies")
        .select("id, name")
        .or(qWords.map((w) => `name.ilike.%${w}%`).join(","))
        .limit(200);
      for (const w of qWords) {
        const ids = (cos ?? []).filter((c) => c.name?.toLowerCase().includes(w.toLowerCase())).map((c) => c.id);
        query = query.or(
          [
            `title.ilike.%${w}%`,
            `description_summary.ilike.%${w}%`,
            `location.ilike.%${w}%`,
            `source_company_name.ilike.%${w}%`,
            ...(ids.length ? [`company_id.in.(${ids.join(",")})`] : []),
          ].join(","),
        );
      }
    }
    for (const w of words(loc)) query = query.ilike("location", `%${w}%`);
    if (mode) query = query.eq("work_mode", mode);
    if (type) query = query.eq("employment_type", type);
    if (level) query = query.eq("experience_level", level);
    // Salary (§3, D-046): compared exactly as posted, never converted or estimated.
    const unstated = "and(salary_min.is.null,salary_max.is.null)";
    if (sal === "none") query = query.or(unstated);
    if (sal === "stated") query = query.or("salary_min.not.is.null,salary_max.not.is.null");
    if (smin) {
      const atLeast = `or(salary_max.gte.${smin},and(salary_max.is.null,salary_min.gte.${smin}))`;
      const stated = cur ? `and(salary_currency.eq.${cur},${atLeast})` : atLeast;
      if (sal !== "none") query = query.or(sal === "stated" ? stated : `${stated},${unstated}`);
    } else if (cur && sal !== "none") {
      query = query.or(sal === "stated" ? `salary_currency.eq.${cur}` : `salary_currency.eq.${cur},${unstated}`);
    }
    if (days) query = query.gte("published_at", new Date(Date.now() - Number(days) * 86400_000).toISOString());
    const { data, count } = await query;
    jobs = (data ?? []) as PublicJob[];
    total = count ?? jobs.length;
  }
  const filtered = Boolean(q || loc || mode || type || days || level || sal || smin || cur);
  if (filtered && !sp.page) await trackPage("search"); // first page of a search only
  const href = (patch: Record<string, string | number>) => {
    const p = new URLSearchParams();
    const all = { q, location: loc, mode, type, posted: days, level, salary: sal, smin, cur, ...patch };
    for (const [k, v] of Object.entries(all))
      if (v !== "" && v != null && !(k === "page" && String(v) === "0")) p.set(k, String(v));
    const s = p.toString();
    return s ? `/jobs?${s}` : "/jobs";
  };
  const selectCls =
    "border-border bg-background h-11 rounded-xl border px-3 text-sm focus-visible:ring-4 focus-visible:ring-violet-500/15";

  return (
    <div className="space-y-8">
      <section className="hero-glow border-border bg-card relative isolate space-y-5 overflow-hidden rounded-3xl border px-5 py-7 shadow-(--shadow-card) sm:px-10">
        <LogoBackdrop className="absolute top-[-10%] right-[-6%] -z-10 hidden h-[200%] [mask-image:radial-gradient(closest-side,black_40%,transparent_95%)] md:block" />
        <Breadcrumbs jsonLd items={[{ label: "Home", href: "/" }, { label: "Jobs" }]} />
        <div className="space-y-1">
          <h1 className="text-[1.875rem] font-bold tracking-tight lg:text-[2.5rem]">Open roles</h1>
          <p className="text-muted-foreground">Browse freely — no account needed.</p>
        </div>
        <form method="get" role="search" className="space-y-3">
          {mode && <input type="hidden" name="mode" value={mode} />}
          <div className="grid max-w-3xl gap-2 sm:flex">
            <div
              data-suggest-anchor
              className="border-border bg-background flex min-w-0 items-center gap-2 rounded-xl border px-3 shadow-sm focus-within:border-violet-400 focus-within:ring-4 focus-within:ring-violet-500/15 sm:flex-[2]"
            >
              <Search className="text-muted-foreground h-5 w-5 shrink-0" aria-hidden />
              <label htmlFor="q" className="sr-only">
                Search
              </label>
              <SearchSuggest
                id="q"
                defaultValue={q}
                placeholder="Title, skill or company"
                className="placeholder:text-muted-foreground h-12 w-full min-w-0 bg-transparent outline-none focus-visible:outline-none!"
              />
            </div>
            <label htmlFor="location" className="sr-only">
              Location
            </label>
            <input
              id="location"
              name="location"
              defaultValue={loc}
              placeholder="City or country"
              className="border-border bg-background placeholder:text-muted-foreground h-12 min-w-0 rounded-xl border px-3 shadow-sm focus-visible:border-violet-400 focus-visible:ring-4 focus-visible:ring-violet-500/15 focus-visible:outline-none sm:flex-1"
            />
            <button className={buttonClasses("default", "default", "h-12 rounded-xl px-6")}>Search</button>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            <label htmlFor="type" className="sr-only">
              Job type
            </label>
            <select id="type" name="type" defaultValue={type} className={selectCls}>
              {TYPES.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
            <label htmlFor="posted" className="sr-only">
              Date posted
            </label>
            <select id="posted" name="posted" defaultValue={days} className={selectCls}>
              {DATES.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
            <label htmlFor="level" className="sr-only">
              Experience level
            </label>
            <select id="level" name="level" defaultValue={level} className={selectCls}>
              {LEVELS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
            <label htmlFor="salary" className="sr-only">
              Salary
            </label>
            <select id="salary" name="salary" defaultValue={sal} className={selectCls}>
              {SALARY.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
            <div className="col-span-2 flex gap-2 sm:col-span-1">
              <label htmlFor="smin" className="sr-only">
                Minimum salary
              </label>
              <input
                id="smin"
                name="smin"
                type="number"
                min={1}
                inputMode="numeric"
                defaultValue={smin}
                placeholder="Min salary"
                className={cn(selectCls, "w-full min-w-0 sm:w-32")}
              />
              <label htmlFor="cur" className="sr-only">
                Currency
              </label>
              <select id="cur" name="cur" defaultValue={cur} className={selectCls}>
                <option value="">Any currency</option>
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <p className="text-muted-foreground text-xs">
            Salaries are compared exactly as posted, in the job&apos;s own currency. Jobs without a stated salary stay
            in the results unless you choose &ldquo;Salary stated&rdquo;.
          </p>
        </form>
        <nav aria-label="Work mode" className="flex flex-wrap gap-2">
          {MODES.map(([m, label]) => (
            <Link
              key={m}
              href={href({ mode: m, page: 0 })}
              aria-current={mode === m ? "page" : undefined}
              className={cn(
                "rounded-full border px-4 py-1.5 text-sm font-medium transition-colors",
                mode === m
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-background text-muted-foreground hover:text-foreground hover:border-slate-300",
              )}
            >
              {label}
            </Link>
          ))}
        </nav>
      </section>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-muted-foreground text-sm" aria-live="polite">
          <span className="text-foreground font-semibold">{total}</span> {total === 1 ? "role" : "roles"}
          {q ? (
            <>
              {" "}
              for &ldquo;<span className="text-foreground">{q}</span>&rdquo;
            </>
          ) : null}
          {loc ? <> in {loc}</> : null}
          {filtered ? (
            <>
              {" · "}
              <Link href="/jobs" className="text-primary underline underline-offset-2">
                Clear filters
              </Link>
            </>
          ) : null}
        </p>
        <p className="text-muted-foreground text-xs">
          <em>Sourced</em> roles were found elsewhere and summarised by us — apply directly to the employer. Seen a job
          that isn&apos;t here?{" "}
          <Link href="/submit-job" className="text-primary underline">
            Share it
          </Link>
          .
        </p>
      </div>
      <JobList jobs={jobs} empty={filtered ? "No roles match your search." : "No open roles yet."} />
      {total > PAGE && (
        <nav aria-label="Pages" className="flex flex-wrap items-center justify-center gap-3">
          {page > 0 && (
            <Link href={href({ page: page - 1 })} className={buttonClasses("outline")}>
              Previous
            </Link>
          )}
          <span className="text-muted-foreground text-sm">
            Page {page + 1} of {Math.ceil(total / PAGE)}
          </span>
          {(page + 1) * PAGE < total && (
            <Link href={href({ page: page + 1 })} className={buttonClasses("outline")}>
              Next
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
