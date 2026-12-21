import { Compass } from "lucide-react";
import { requireRole } from "@/lib/auth/session";
import { getPool } from "@/lib/db";
import { PageHeader } from "@/components/page-header";
import { Flash } from "@/components/flash";
import { Badge } from "@/components/ui/badge";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import { SubmitButton } from "@/components/submit-button";
import { HELP_LABEL, STATUSES, STATUS_LABEL, type HelpOption } from "@/lib/consultation/terms";
import { formatDate } from "@/lib/utils";
import { savePrice, updateConsultation } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Consultations" };

type Row = {
  id: string;
  name: string;
  contact: string;
  target_role: string | null;
  help_with: string[];
  details: string | null;
  share_resume: boolean;
  preferred_time: string | null;
  status: (typeof STATUSES)[number];
  admin_notes: string | null;
  scheduled_for: string | null;
  created_at: string;
  headline: string | null;
  summary: string | null;
  skills: string[] | null;
};

export default async function AdminConsultations({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const { supabase } = await requireRole("admin");
  const filter = (STATUSES as readonly string[]).includes(sp.status ?? "") ? sp.status : null;
  // admin notes and the resume summary are read by trusted server code for admins only
  const { rows } = await getPool().query<Row>(
    `select r.id, r.name, r.contact, r.target_role, r.help_with, r.details, r.share_resume, r.preferred_time, r.status,
            r.admin_notes, r.scheduled_for, r.created_at,
            case when r.share_resume then c.headline end as headline,
            case when r.share_resume then c.summary end as summary,
            case when r.share_resume then (select array_agg(skill order by skill) from public.candidate_skills s
                                             where s.candidate_id = c.id) end as skills
       from public.consultation_requests r left join public.candidates c on c.id = r.candidate_id
      where $1::text is null or r.status = $1
      order by (r.status in ('done', 'cancelled')), r.created_at desc
      limit 200`,
    [filter],
  );
  const { data: prices } = await supabase.from("consultation_prices").select("*").order("sort");
  return (
    <div className="space-y-8">
      <Flash searchParams={sp} />
      <PageHeader
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Consultations" }]}
        icon={Compass}
        title="Consultations"
        description="Career consultation requests. Payment is arranged by hand: reply with the price and payment details, then mark it paid and booked."
      />
      <nav aria-label="Filter by status" className="flex flex-wrap gap-2 text-sm">
        <a href="/admin/consultations" className={!filter ? "font-semibold underline" : "underline"}>
          All
        </a>
        {STATUSES.map((s) => (
          <a
            key={s}
            href={`/admin/consultations?status=${s}`}
            className={filter === s ? "font-semibold underline" : "underline"}
          >
            {STATUS_LABEL[s]}
          </a>
        ))}
      </nav>
      {rows.length === 0 && <p className="text-muted-foreground">No requests yet.</p>}
      <ul className="space-y-4">
        {rows.map((r) => (
          <li key={r.id} className="border-border bg-card space-y-3 rounded-2xl border p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-semibold">
                  {r.name} <span className="text-muted-foreground font-normal">· {r.contact}</span>
                </p>
                <p className="text-muted-foreground text-xs">
                  {formatDate(r.created_at)}
                  {r.target_role ? ` · Target: ${r.target_role}` : ""}
                  {r.preferred_time ? ` · Prefers: ${r.preferred_time}` : ""}
                </p>
              </div>
              <Badge tone={r.status === "new" ? "warning" : r.status === "done" ? "success" : "muted"}>
                {STATUS_LABEL[r.status]}
              </Badge>
            </div>
            {r.help_with.length > 0 && (
              <p className="text-sm">
                Help with: {r.help_with.map((h) => HELP_LABEL[h as HelpOption] ?? h).join("; ")}
              </p>
            )}
            {r.details && <p className="text-sm whitespace-pre-line">{r.details}</p>}
            {r.share_resume ? (
              <details className="text-sm">
                <summary className="cursor-pointer font-medium">Resume summary</summary>
                <div className="text-muted-foreground mt-2 space-y-1">
                  {r.headline && <p className="text-foreground">{r.headline}</p>}
                  {r.summary && <p>{r.summary}</p>}
                  {r.skills?.length ? <p>Skills: {r.skills.join(", ")}</p> : null}
                </div>
              </details>
            ) : (
              <p className="text-muted-foreground text-xs">The candidate didn&apos;t share their resume.</p>
            )}
            <form action={updateConsultation} className="border-border grid gap-3 border-t pt-3 sm:grid-cols-2">
              <input type="hidden" name="id" value={r.id} />
              <Field label="Status" htmlFor={`st-${r.id}`}>
                <Select id={`st-${r.id}`} name="status" defaultValue={r.status}>
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {STATUS_LABEL[s]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Session time (UTC)" htmlFor={`at-${r.id}`}>
                <Input
                  id={`at-${r.id}`}
                  name="scheduled_for"
                  type="datetime-local"
                  defaultValue={r.scheduled_for ? new Date(r.scheduled_for).toISOString().slice(0, 16) : ""}
                />
              </Field>
              <Field
                label="Internal notes (never shown to the candidate)"
                htmlFor={`n-${r.id}`}
                className="sm:col-span-2"
              >
                <Textarea id={`n-${r.id}`} name="admin_notes" rows={2} defaultValue={r.admin_notes ?? ""} />
              </Field>
              <Field label="Payment details for the confirmation email" htmlFor={`p-${r.id}`} className="sm:col-span-2">
                <Input
                  id={`p-${r.id}`}
                  name="payment"
                  maxLength={300}
                  placeholder="e.g. Paid by bank transfer, thank you"
                />
              </Field>
              <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
                <Checkbox name="send_confirmation" label="Email the booking confirmation to the candidate" />
                <SubmitButton size="sm">Save</SubmitButton>
              </div>
            </form>
          </li>
        ))}
      </ul>

      <section aria-labelledby="prices-h" className="space-y-3">
        <h2 id="prices-h" className="text-xl font-semibold">
          Price list
        </h2>
        <p className="text-muted-foreground text-sm">
          Shown on the Career advice page. Leave the price as “Price on request” until it&apos;s set.
        </p>
        <ul className="space-y-3">
          {[...(prices ?? []), null].map((p) => (
            <li key={p?.id ?? "new"} className="border-border bg-card rounded-2xl border p-4">
              <form action={savePrice} className="grid gap-3 sm:grid-cols-[2fr_1fr_80px]">
                <input type="hidden" name="id" value={p?.id ?? ""} />
                <Field label={p ? "Service" : "Add a service"} htmlFor={`pn-${p?.id ?? "new"}`}>
                  <Input id={`pn-${p?.id ?? "new"}`} name="name" maxLength={120} defaultValue={p?.name ?? ""} />
                </Field>
                <Field label="Price" htmlFor={`pp-${p?.id ?? "new"}`}>
                  <Input
                    id={`pp-${p?.id ?? "new"}`}
                    name="price_text"
                    maxLength={80}
                    defaultValue={p?.price_text ?? "Price on request"}
                  />
                </Field>
                <Field label="Order" htmlFor={`po-${p?.id ?? "new"}`}>
                  <Input id={`po-${p?.id ?? "new"}`} name="sort" type="number" defaultValue={p?.sort ?? 10} />
                </Field>
                <Field label="Description" htmlFor={`pd-${p?.id ?? "new"}`} className="sm:col-span-3">
                  <Textarea
                    id={`pd-${p?.id ?? "new"}`}
                    name="description"
                    rows={2}
                    maxLength={600}
                    defaultValue={p?.description ?? ""}
                  />
                </Field>
                <div className="flex items-center gap-4 sm:col-span-3">
                  <Checkbox name="active" defaultChecked={p ? p.active : true} label="Show on the page" />
                  <SubmitButton size="sm" variant="outline">
                    {p ? "Save" : "Add"}
                  </SubmitButton>
                </div>
              </form>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
