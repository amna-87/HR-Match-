import { Breadcrumbs } from "@/components/breadcrumbs";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireRecruiter } from "@/lib/auth/session";
import { savePoolProfile, deletePoolCandidate, updatePoolMeta } from "../actions";
import { setCanRefer } from "../../network/actions";
import { ProfileForm } from "@/components/profile-form";
import type { ProfileInput } from "@/lib/profile-schema";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select, Textarea, Checkbox } from "@/components/ui/form";
import { SubmitButton } from "@/components/submit-button";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { Flash } from "@/components/flash";
import { formatDate } from "@/lib/utils";
import { POOL_STATUS_LABELS } from "@/lib/pool/labels";
import { bestJobsForPoolCandidate } from "@/lib/pool/rank";

export const dynamic = "force-dynamic";
export const metadata = { title: "Talent pool profile" };

type J = Record<string, unknown>;
const s = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));

function toInput(p: J): ProfileInput {
  const arr = (v: unknown) => (Array.isArray(v) ? (v as J[]) : []);
  return {
    full_name: s(p.full_name),
    headline: s(p.headline),
    summary: s(p.summary),
    location: s(p.location),
    contact_email: s(p.contact_email),
    contact_phone: s(p.contact_phone),
    languages: (p.languages as string[]) ?? [],
    skills: (p.skills as string[]) ?? [],
    experiences: arr(p.experiences).map((e) => ({
      title: s(e.title),
      company: s(e.company),
      start_date: s(e.start_date),
      end_date: s(e.end_date),
      is_current: e.is_current === true,
      description: s(e.description),
    })),
    education: arr(p.education).map((e) => ({
      institution: s(e.institution),
      degree: s(e.degree),
      field: s(e.field),
      start_date: s(e.start_date),
      end_date: s(e.end_date),
    })),
    certifications: arr(p.certifications).map((c) => ({ name: s(c.name), issuer: s(c.issuer) })),
  };
}

export default async function PoolProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string>>;
}) {
  const { id } = await params;
  const { supabase, company } = await requireRecruiter();
  if (!company) redirect("/recruiter");
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  // RLS: only members of the owning workspace get the row.
  const { data: p } = await supabase.from("pool_candidates").select("*").eq("id", id).maybeSingle();
  if (!p) notFound();
  const jobs = p.embedding_hash ? await bestJobsForPoolCandidate(supabase, p, 8) : [];

  return (
    <div className="space-y-6">
      <Flash searchParams={await searchParams} />
      <Breadcrumbs
        items={[
          { label: "Dashboard", href: "/recruiter" },
          { label: "Talent pool", href: "/recruiter/talent" },
          { label: p.full_name || "Unnamed profile" },
        ]}
      />
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>{p.full_name || "Unnamed profile"}</CardTitle>
            <Badge tone="info">{POOL_STATUS_LABELS[p.status as keyof typeof POOL_STATUS_LABELS]}</Badge>
            {p.do_not_contact && <Badge tone="danger">Do not contact</Badge>}
            {p.can_refer && <Badge tone="vetted">Can refer</Badge>}
            {p.claimed_candidate_id && <Badge tone="success">Now on Vouch</Badge>}
          </div>
          <CardDescription>
            {[p.headline, p.location, `${Number(p.experience_years) || 0} yrs`].filter(Boolean).join(" · ")}
            <br />
            Added {formatDate(p.created_at)} · source: uploaded by your workspace
            {p.parsed_by === "basic" ? " · read by the basic reader, please check the details" : ""}. Private to your
            workspace.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {[p.contact_email, p.contact_phone].filter(Boolean).length > 0 && (
            <p className="w-full text-sm">{[p.contact_email, p.contact_phone].filter(Boolean).join(" · ")}</p>
          )}
          {p.storage_path && (
            <a href={`/api/recruiter/talent-resume/${id}`} className={buttonClasses("outline", "sm")}>
              Download resume ({p.original_filename})
            </a>
          )}
          {!p.do_not_contact && (
            <form action={setCanRefer}>
              <input type="hidden" name="ids" value={id} />
              <input type="hidden" name="value" value={String(!p.can_refer)} />
              <input type="hidden" name="back" value={`/recruiter/talent/${id}`} />
              <Button size="sm" variant="outline">
                {p.can_refer ? "Stop sharing in the Recruiter Network" : "Can refer (Recruiter Network)"}
              </Button>
            </form>
          )}
          <form action={deletePoolCandidate}>
            <input type="hidden" name="id" value={id} />
            <Button size="sm" variant="destructive">
              Delete profile and resume
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Best jobs for this person</CardTitle>
          <CardDescription>Your open jobs and the public job board, ranked by fit.</CardDescription>
        </CardHeader>
        <CardContent>
          {jobs.length ? (
            <ul className="divide-border divide-y">
              {jobs.map((j) => (
                <li key={j.jobId} className="flex flex-wrap items-start justify-between gap-3 py-3">
                  <div className="min-w-0 space-y-1">
                    <p className="font-medium">
                      <Link
                        href={j.isOwn ? `/recruiter/jobs/${j.jobId}` : `/jobs/${j.jobId}`}
                        prefetch={false}
                        className="hover:underline"
                      >
                        {j.title}
                      </Link>{" "}
                      {j.isOwn ? <Badge tone="info">Your job</Badge> : <Badge>Public board</Badge>}
                    </p>
                    <p className="text-muted-foreground text-sm">
                      {[j.company ?? "Hiring directly", j.location].filter(Boolean).join(" · ")}
                    </p>
                    <p className="text-sm">{j.reason}</p>
                  </div>
                  <Badge tone={j.score >= 70 ? "success" : j.score >= 50 ? "info" : "muted"}>
                    {Math.round(j.score)}% fit
                  </Badge>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground text-sm">No open jobs to compare yet.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Workspace notes</CardTitle>
          <CardDescription>
            Only your workspace sees these. Never shown to the person or other recruiters.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action={updatePoolMeta.bind(null, id)} className="grid gap-4 sm:grid-cols-2">
            <Field label="Status" htmlFor="status">
              <Select id="status" name="status" defaultValue={p.status}>
                {Object.entries(POOL_STATUS_LABELS).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Tags" htmlFor="tags" hint="Comma separated, e.g. karachi, senior, meta ads">
              <Input id="tags" name="tags" defaultValue={(p.tags ?? []).join(", ")} />
            </Field>
            <Field label="Private notes" htmlFor="notes" className="sm:col-span-2">
              <Textarea id="notes" name="notes" defaultValue={p.notes ?? ""} rows={4} />
            </Field>
            <div className="sm:col-span-2">
              <Checkbox
                name="do_not_contact"
                label="Do not contact this person (blocks sending and exporting their contact details)"
                defaultChecked={p.do_not_contact}
              />
            </div>
            <SubmitButton>Save notes</SubmitButton>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Edit profile</CardTitle>
        </CardHeader>
        <CardContent>
          <ProfileForm initial={toInput(p)} action={savePoolProfile.bind(null, id)} audience="recruiter" />
        </CardContent>
      </Card>
    </div>
  );
}
