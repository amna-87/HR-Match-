"use client";
// Paste-to-structure, then review and send (§5). Submitting uses onSubmit + startTransition so the
// fields are kept when we ask about a possible duplicate or show an error.
import { useActionState, useState, useTransition } from "react";
import Link from "next/link";
import { CheckCircle2, ClipboardPaste, Sparkles } from "lucide-react";
import { readPosting, submitJob, type ReadState, type SubmitState } from "./actions";
import type { ParsedJob } from "@/lib/parsing/schemas";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import { SubmitButton } from "@/components/submit-button";

const CURRENCIES = ["PKR", "USD", "EUR", "GBP", "AED", "SAR"];

export function SubmitJobForm({ started }: { started: number }) {
  const [read, readAction] = useActionState<ReadState, FormData>(readPosting, {});
  const [state, setState] = useState<SubmitState>({});
  const [pending, startTransition] = useTransition();
  const p: Partial<ParsedJob> = read.parsed ?? {};

  if (state.done)
    return (
      <Card className="mx-auto max-w-2xl">
        <CardContent className="space-y-4 pt-6">
          <p role="status" className="flex items-center gap-2 text-lg font-semibold">
            <CheckCircle2 className="h-6 w-6 text-emerald-600" aria-hidden />
            {state.done.live ? "Thank you. The job is live." : "Thank you. We'll check it shortly."}
          </p>
          <p className="text-muted-foreground text-sm">
            {state.done.held
              ? "Something in the text needs a second look (for example, a mention of fees), so a person will check it before it goes live."
              : state.done.live
                ? "It shows a “Submitted by community” label. People can report it if anything is wrong."
                : "New submitters' first jobs are checked by a person. Most go live within a day."}
          </p>
          <p className="text-sm">
            Keep this link to change or remove the job later:{" "}
            <a href={state.done.manageUrl} className="text-primary break-all underline">
              manage this job
            </a>
          </p>
          <div className="flex flex-wrap gap-2">
            {state.done.path && (
              <Link href={state.done.path} className="text-primary text-sm font-semibold underline">
                View the job
              </Link>
            )}
            <Button variant="outline" onClick={() => location.reload()}>
              Share another job
            </Button>
          </div>
        </CardContent>
      </Card>
    );

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ClipboardPaste className="text-primary h-5 w-5" aria-hidden /> 1. Paste the job post (optional)
          </CardTitle>
          <CardDescription>
            Paste the text from WhatsApp, a website or a flyer. We fill in the form below for you to check.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action={readAction} className="space-y-3">
            <Textarea name="raw" rows={6} aria-label="Job post text" placeholder="Paste the job post here…" />
            {read.error && <Alert tone="error">{read.error}</Alert>}
            {read.parsed && (
              <Alert tone="success">We filled in the form below. Please check every field before sending.</Alert>
            )}
            <SubmitButton variant="outline" pendingText="Reading…">
              <Sparkles className="h-4 w-4" aria-hidden /> Fill in the form
            </SubmitButton>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>2. Check the details and send</CardTitle>
          <CardDescription>Fields marked * are required. Leave out anything you don&apos;t know.</CardDescription>
        </CardHeader>
        <CardContent>
          <form
            key={read.n ?? 0}
            onSubmit={(e) => {
              e.preventDefault();
              const fd = new FormData(e.currentTarget);
              startTransition(async () => setState(await submitJob(state, fd)));
            }}
            className="space-y-4"
          >
            <input type="hidden" name="started" value={started} />
            <input type="hidden" name="required_skills" value={(p.required_skills ?? []).join(", ")} />
            <input type="hidden" name="nice_skills" value={(p.nice_skills ?? []).join(", ")} />
            <input type="hidden" name="domains" value={(p.domains ?? []).join(", ")} />
            <input type="hidden" name="min_exp" value={p.min_exp ?? ""} />
            <input type="hidden" name="max_exp" value={p.max_exp ?? ""} />
            <div className="hidden" aria-hidden="true">
              <label>
                Website <input name="website" tabIndex={-1} autoComplete="off" />
              </label>
            </div>
            <Field label="Job title *" htmlFor="title">
              <Input id="title" name="title" required maxLength={200} defaultValue={p.title ?? ""} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Company" htmlFor="source_company_name" hint="Leave empty if not stated.">
                <Input
                  id="source_company_name"
                  name="source_company_name"
                  maxLength={200}
                  defaultValue={p.company_name ?? ""}
                />
              </Field>
              <Field label="Location" htmlFor="location">
                <Input
                  id="location"
                  name="location"
                  maxLength={200}
                  defaultValue={p.location ?? ""}
                  placeholder="City, Country"
                />
              </Field>
              <Field label="Work mode" htmlFor="work_mode">
                <Select id="work_mode" name="work_mode" defaultValue={p.work_mode ?? "onsite"}>
                  <option value="onsite">On-site</option>
                  <option value="hybrid">Hybrid</option>
                  <option value="remote">Remote</option>
                </Select>
              </Field>
              <Field label="Job type" htmlFor="employment_type">
                <Select id="employment_type" name="employment_type" defaultValue={p.employment_type ?? "full_time"}>
                  <option value="full_time">Full-time</option>
                  <option value="part_time">Part-time</option>
                  <option value="contract">Contract</option>
                  <option value="internship">Internship</option>
                  <option value="temporary">Temporary</option>
                  <option value="freelance">Freelance</option>
                </Select>
              </Field>
            </div>
            <Field
              label="Short description"
              htmlFor="description_summary"
              hint="A few lines in your own words (max 1500 characters). Don't include anyone's personal details."
            >
              <Textarea
                id="description_summary"
                name="description_summary"
                rows={4}
                maxLength={1500}
                defaultValue={(p.description_summary ?? "").slice(0, 1500)}
              />
            </Field>
            <fieldset className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <legend className="col-span-2 mb-1.5 text-sm font-medium sm:col-span-4">Salary (optional)</legend>
              <Field label="From" htmlFor="salary_min">
                <Input id="salary_min" name="salary_min" type="number" min={0} defaultValue={p.salary_min ?? ""} />
              </Field>
              <Field label="To" htmlFor="salary_max">
                <Input id="salary_max" name="salary_max" type="number" min={0} defaultValue={p.salary_max ?? ""} />
              </Field>
              <Field label="Currency" htmlFor="salary_currency">
                <Select id="salary_currency" name="salary_currency" defaultValue={p.salary_currency || ""}>
                  <option value="">—</option>
                  {CURRENCIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Per" htmlFor="salary_period">
                <Select id="salary_period" name="salary_period" defaultValue={p.salary_period ?? ""}>
                  <option value="">—</option>
                  <option value="hour">Hour</option>
                  <option value="month">Month</option>
                  <option value="year">Year</option>
                </Select>
              </Field>
            </fieldset>
            <fieldset className="grid gap-4 sm:grid-cols-3">
              <legend className="mb-1.5 text-sm font-medium">How to apply *</legend>
              <Field label="Method" htmlFor="apply_method">
                <Select
                  id="apply_method"
                  name="apply_method"
                  defaultValue={p.apply_method && p.apply_method !== "unknown" ? p.apply_method : "link"}
                >
                  <option value="link">Website link</option>
                  <option value="email">Email</option>
                  <option value="phone">Phone</option>
                  <option value="whatsapp">WhatsApp</option>
                </Select>
              </Field>
              <Field label="Link, email or number" htmlFor="apply_target" className="sm:col-span-2">
                <Input
                  id="apply_target"
                  name="apply_target"
                  required
                  maxLength={500}
                  defaultValue={p.apply_target ?? ""}
                />
              </Field>
            </fieldset>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Where did you see it?" htmlFor="source_name" hint="Optional, e.g. a company website.">
                <Input id="source_name" name="source_name" maxLength={200} />
              </Field>
              <Field label="Link to the original" htmlFor="source_url">
                <Input id="source_url" name="source_url" type="url" maxLength={500} placeholder="https://" />
              </Field>
            </div>
            <fieldset className="space-y-2">
              <legend className="mb-1 text-sm font-medium">You are… *</legend>
              <label className="flex items-center gap-2 text-sm">
                <input type="radio" name="relationship" value="employer" required className="accent-primary" /> The
                employer or recruiter for this job
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="radio" name="relationship" value="sharing" className="accent-primary" /> Sharing a job I
                saw
              </label>
            </fieldset>
            <Field
              label="Your email or WhatsApp (optional)"
              htmlFor="submitter_contact"
              hint="Only Vouch sees this. We use it to confirm the job and so you can change or remove it."
            >
              <Input id="submitter_contact" name="submitter_contact" maxLength={320} autoComplete="email" />
            </Field>
            {state.duplicates && (
              <Alert tone="warning">
                <p className="font-medium">This may already be on Vouch:</p>
                <ul className="mt-1 list-disc pl-5">
                  {state.duplicates.map((d) => (
                    <li key={d.job_id}>
                      {d.title}
                      {d.company ? ` · ${d.company}` : ""}
                      {d.location ? ` · ${d.location}` : ""}
                    </li>
                  ))}
                </ul>
                <div className="mt-2">
                  <Checkbox name="not_duplicate" label="This is a different job. Send it for review." />
                </div>
              </Alert>
            )}
            <Checkbox
              name="right_to_share"
              required
              label="I have the right to share this job and the contact details in it. *"
            />
            {state.error && <Alert tone="error">{state.error}</Alert>}
            <Button type="submit" disabled={pending} aria-busy={pending}>
              {pending ? "Sending…" : "Share this job"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
