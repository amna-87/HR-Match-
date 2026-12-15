import Link from "next/link";
import { redirect } from "next/navigation";
import { ShieldCheck, Settings } from "lucide-react";
import { requireRecruiter } from "@/lib/auth/session";
import { saveNetworkSettings } from "../actions";
import { PageHeader } from "@/components/page-header";
import { Flash } from "@/components/flash";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert } from "@/components/ui/alert";
import { Field, Select } from "@/components/ui/form";
import { SubmitButton } from "@/components/submit-button";
import { NETWORK_CONFIG } from "@/lib/matching/config";
import { formatDate } from "@/lib/utils";
import { NETWORK_TERMS } from "@/lib/network/terms";

export const dynamic = "force-dynamic";
export const metadata = { title: "Recruiter Network settings" };

export default async function NetworkSettings({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const { supabase, company } = await requireRecruiter();
  if (!company) redirect("/recruiter");
  const { data: s } = await supabase.from("network_settings").select("*").eq("workspace_id", company.id).maybeSingle();
  const current = (s ?? {}) as {
    enabled?: boolean;
    terms_version?: string | null;
    terms_accepted_at?: string | null;
    email_mode?: string;
    suspended_at?: string | null;
    suspended_reason?: string | null;
    requests_paused_at?: string | null;
  };
  const termsOk = current.terms_version === NETWORK_CONFIG.termsVersion;

  return (
    <div className="space-y-6">
      <Flash searchParams={await searchParams} />
      <PageHeader
        crumbs={[
          { label: "Dashboard", href: "/recruiter" },
          { label: "Recruiter Network", href: "/recruiter/network" },
          { label: "Settings" },
        ]}
        icon={Settings}
        title="Network settings"
        description="Recruiters on Vouch help each other: when another recruiter's job matches someone you marked “can refer”, you both hear about it, and the candidate decides whether to be introduced."
      />
      {current.suspended_at && (
        <Alert tone="error">
          Network access for this workspace was suspended on {formatDate(current.suspended_at)}
          {current.suspended_reason ? `: ${current.suspended_reason}` : ""}. Contact Vouch support.
        </Alert>
      )}
      {current.requests_paused_at && !current.suspended_at && (
        <Alert tone="warning">
          Introduction requests from this workspace are paused because most recent requests were declined or reported.
          Contact Vouch support to lift the pause.
        </Alert>
      )}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="text-primary h-5 w-5" aria-hidden /> Recruiter Network
          </CardTitle>
          <CardDescription>
            Off by default. With it off, your people are never matched to other recruiters&apos; jobs and your jobs get
            no network matches.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action={saveNetworkSettings} className="space-y-5">
            <label className="flex items-center gap-3 text-sm font-medium">
              <input
                type="checkbox"
                name="enabled"
                defaultChecked={current.enabled}
                disabled={!!current.suspended_at}
                className="accent-primary h-5 w-5"
              />
              Turn on the Recruiter Network for {company.name}
            </label>
            <div className="border-border bg-muted/40 space-y-2 rounded-xl border p-4 text-sm">
              <p className="font-semibold">Network terms ({NETWORK_CONFIG.termsVersion})</p>
              <ol className="text-muted-foreground list-decimal space-y-1 pl-5">
                {NETWORK_TERMS.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ol>
              {termsOk ? (
                <p className="text-xs text-emerald-700 dark:text-emerald-300">
                  Accepted{current.terms_accepted_at ? ` on ${formatDate(current.terms_accepted_at)}` : ""}.
                </p>
              ) : (
                <label className="flex items-start gap-2 pt-1">
                  <input type="checkbox" name="accept_terms" className="accent-primary mt-0.5 h-4 w-4" />I accept the
                  Recruiter Network terms for this workspace.
                </label>
              )}
            </div>
            <Field label="Network emails" htmlFor="email_mode" className="max-w-sm">
              <Select id="email_mode" name="email_mode" defaultValue={current.email_mode ?? "instant"}>
                <option value="instant">Each time something happens</option>
                <option value="daily">One daily digest</option>
                <option value="off">No emails (in-app only)</option>
              </Select>
            </Field>
            <SubmitButton>Save</SubmitButton>
          </form>
        </CardContent>
      </Card>
      <p className="text-muted-foreground text-sm">
        Next: mark people as “can refer” in your{" "}
        <Link href="/recruiter/talent" className="text-primary underline">
          talent pool
        </Link>
        . Requests wait {NETWORK_CONFIG.decisionDays} days for your answer; consent links work for{" "}
        {NETWORK_CONFIG.consentDays} days.
      </p>
    </div>
  );
}
