import { Mail } from "lucide-react";
import { requireRecruiter } from "@/lib/auth/session";
import { PageHeader } from "@/components/page-header";
import { Flash } from "@/components/flash";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Select } from "@/components/ui/form";
import { SubmitButton } from "@/components/submit-button";
import { saveApplicationEmailMode } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Email settings" };

export default async function EmailSettings({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const { supabase, user } = await requireRecruiter();
  const { data } = await supabase
    .from("account_email_prefs")
    .select("application_email_mode")
    .eq("user_id", user.id)
    .maybeSingle();
  const mode = (data?.application_email_mode as string | undefined) ?? "daily";
  return (
    <div className="space-y-6">
      <Flash searchParams={await searchParams} />
      <PageHeader
        crumbs={[{ label: "Dashboard", href: "/recruiter" }, { label: "Email settings" }]}
        icon={Mail}
        title="Email settings"
        description="Choose how Vouch tells you about new applications to the jobs you post."
      />
      <Card>
        <CardHeader>
          <CardTitle>New applications</CardTitle>
          <CardDescription>
            Emails list how many people applied to each job. They never include candidate details: open Vouch to see
            those. Reminders about applications waiting over a week, and &ldquo;still hiring?&rdquo; checks, are sent
            either way.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action={saveApplicationEmailMode} className="space-y-5">
            <Field label="Email me" htmlFor="mode" className="max-w-sm">
              <Select id="mode" name="mode" defaultValue={mode}>
                <option value="instant">For each new application</option>
                <option value="daily">One daily summary</option>
                <option value="off">Never (I&apos;ll check Vouch)</option>
              </Select>
            </Field>
            <SubmitButton>Save</SubmitButton>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
