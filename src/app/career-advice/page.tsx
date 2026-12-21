import Link from "next/link";
import { Compass } from "lucide-react";
import { getSession } from "@/lib/auth/session";
import { getPool } from "@/lib/db";
import { PageHeader } from "@/components/page-header";
import { Flash } from "@/components/flash";
import { Alert } from "@/components/ui/alert";
import { buttonClasses } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox, Field, Input, Textarea } from "@/components/ui/form";
import { SubmitButton } from "@/components/submit-button";
import {
  CONSULTATION_TERMS,
  CONSULTATION_TERMS_DRAFT,
  HELP_OPTIONS,
  STATUS_LABEL,
  type STATUSES,
} from "@/lib/consultation/terms";
import { formatDate } from "@/lib/utils";
import { requestConsultation } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Career advice",
  description: "Optional one-to-one advice on your resume, skills, courses and next career steps.",
};

export default async function CareerAdvice({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const { supabase, profile, user } = await getSession();
  const { data: prices } = supabase
    ? await supabase
        .from("consultation_prices")
        .select("id, name, description, price_text")
        .eq("active", true)
        .order("sort")
    : { data: [] };
  const isCandidate = profile?.role === "candidate";
  const mine = isCandidate
    ? (
        await supabase!
          .from("consultation_requests")
          .select("id, status, target_role, created_at, scheduled_for")
          .eq("user_id", user!.id)
          .order("created_at", { ascending: false })
          .limit(5)
      ).data
    : null;
  const me = isCandidate
    ? (
        await getPool().query<{ full_name: string | null }>(
          "select full_name from public.candidates where user_id = $1",
          [user!.id],
        )
      ).rows[0]
    : undefined;
  return (
    <div className="space-y-8">
      <Flash searchParams={sp} />
      <PageHeader
        crumbs={[{ label: "Home", href: "/" }, { label: "Career advice" }]}
        icon={Compass}
        title="Career advice"
        description="Optional one-to-one help from a person: which skills to build, which courses to take, and how to go for the role you want."
      />
      <p className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-sm font-medium text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-50">
        Consultation is optional and does not affect your job matches.
      </p>

      <section aria-labelledby="offer-h" className="space-y-3">
        <h2 id="offer-h" className="text-xl font-semibold">
          What you can get
        </h2>
        <ul className="grid gap-4 md:grid-cols-3">
          {(prices ?? []).map((p) => (
            <li key={p.id} className="border-border bg-card space-y-2 rounded-2xl border p-5">
              <p className="font-semibold">{p.name}</p>
              {p.description && <p className="text-muted-foreground text-sm">{p.description}</p>}
              <p className="text-primary text-sm font-semibold">{p.price_text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="free-h" className="space-y-3">
        <h2 id="free-h" className="text-xl font-semibold">
          Free and paid help
        </h2>
        <div className="border-border overflow-x-auto rounded-2xl border">
          <table className="w-full min-w-[480px] text-sm">
            <thead className="bg-muted/50 text-left">
              <tr>
                <th className="px-4 py-2 font-semibold">Free on Vouch</th>
                <th className="px-4 py-2 font-semibold">Paid consultation</th>
              </tr>
            </thead>
            <tbody className="divide-border divide-y">
              <tr>
                <td className="px-4 py-2">
                  <Link href="/candidate/resume-health" className="text-primary underline">
                    Resume health report
                  </Link>
                </td>
                <td className="px-4 py-2">A one-to-one session or written review from a person</td>
              </tr>
              <tr>
                <td className="px-4 py-2">Match explanation with missing skills, on every job</td>
                <td className="px-4 py-2">A personal skills plan: which skills and courses, in what order</td>
              </tr>
              <tr>
                <td className="px-4 py-2">General tips</td>
                <td className="px-4 py-2">A review of a specific job offer or career decision</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="how-h" className="space-y-2">
        <h2 id="how-h" className="text-xl font-semibold">
          How it works
        </h2>
        <ol className="text-muted-foreground list-decimal space-y-1 pl-5 text-sm">
          <li>Send the form below. It takes two minutes.</li>
          <li>We reply within two working days with the price, payment details and some times.</li>
          <li>Once you&apos;ve agreed and paid, we confirm the booking by email.</li>
          <li>After the session you get your notes and next steps in writing.</li>
        </ol>
      </section>

      <Card id="request" className="max-w-2xl scroll-mt-24">
        <CardHeader>
          <CardTitle>Ask for a consultation</CardTitle>
          <CardDescription>No payment now. Only you and the Vouch advisor see your request.</CardDescription>
        </CardHeader>
        <CardContent>
          {!isCandidate ? (
            <div className="space-y-3 text-sm">
              <p>Consultations are for job seekers with a Vouch profile, so we can look at your resume with you.</p>
              <div className="flex flex-wrap gap-2">
                <Link href="/signup?role=candidate&next=/career-advice" className={buttonClasses("default", "sm")}>
                  Create a free profile
                </Link>
                <Link href="/login?next=/career-advice" className={buttonClasses("outline", "sm")}>
                  Log in
                </Link>
              </div>
            </div>
          ) : (
            <form action={requestConsultation} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Your name" htmlFor="name">
                  <Input id="name" name="name" required maxLength={200} defaultValue={me?.full_name ?? ""} />
                </Field>
                <Field label="Email or WhatsApp" htmlFor="contact" hint="Where we should reply.">
                  <Input id="contact" name="contact" required maxLength={320} defaultValue={user?.email ?? ""} />
                </Field>
              </div>
              <Field label="Target role (optional)" htmlFor="target_role">
                <Input id="target_role" name="target_role" maxLength={200} placeholder="e.g. Data Analyst" />
              </Field>
              <fieldset className="space-y-2">
                <legend className="mb-1 text-sm font-medium">What would you like help with?</legend>
                {HELP_OPTIONS.map(([v, label]) => (
                  <Checkbox key={v} name="help_with" value={v} label={label} />
                ))}
              </fieldset>
              <Field label="Anything else we should know? (optional)" htmlFor="details">
                <Textarea id="details" name="details" rows={4} maxLength={3000} />
              </Field>
              <Field label="Times that suit you (optional)" htmlFor="preferred_time">
                <Input id="preferred_time" name="preferred_time" maxLength={300} placeholder="e.g. weekday evenings" />
              </Field>
              <Checkbox
                name="share_resume"
                defaultChecked
                label="Let the advisor see the resume on my Vouch profile."
              />
              <SubmitButton>Send my request</SubmitButton>
            </form>
          )}
        </CardContent>
      </Card>

      {mine && mine.length > 0 && (
        <section aria-labelledby="mine-h" className="max-w-2xl space-y-2">
          <h2 id="mine-h" className="text-lg font-semibold">
            Your requests
          </h2>
          <ul className="divide-border border-border bg-card divide-y rounded-xl border text-sm">
            {mine.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <span>
                  {formatDate(r.created_at)}
                  {r.target_role ? ` · ${r.target_role}` : ""}
                </span>
                <span className="font-medium">
                  {STATUS_LABEL[r.status as (typeof STATUSES)[number]] ?? r.status}
                  {r.scheduled_for ? ` · ${formatDate(r.scheduled_for)}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="terms-h" className="max-w-3xl space-y-2">
        <h2 id="terms-h" className="text-lg font-semibold">
          Terms
        </h2>
        {CONSULTATION_TERMS_DRAFT && (
          <Alert tone="warning">Draft terms: the final wording is being confirmed and may change.</Alert>
        )}
        <ul className="text-muted-foreground list-disc space-y-1 pl-5 text-sm">
          {CONSULTATION_TERMS.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}
