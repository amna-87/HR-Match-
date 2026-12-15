import { redirect } from "next/navigation";
import { verifyToken } from "@/lib/consent/tokens";
import { getPool } from "@/lib/db";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SubmitButton } from "@/components/submit-button";

export const dynamic = "force-dynamic";
export const metadata = { title: "Stop emails", robots: { index: false } };

async function stopEmails(formData: FormData) {
  "use server";
  const token = String(formData.get("token") ?? "");
  const v = verifyToken(token, ["email_opt_out"]);
  if (!v.ok) redirect(`/unsubscribe/email/${encodeURIComponent(token)}?error=1`);
  await getPool().query("select public.suppress_contact_hash($1)", [v.ok ? v.payload.s : null]);
  redirect(`/unsubscribe/email/${encodeURIComponent(token)}?done=1`);
}

/** §9: stop non-essential Vouch emails to this address (adds it to the suppression list). */
export default async function StopEmailsPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string>>;
}) {
  const token = decodeURIComponent((await params).token);
  const sp = await searchParams;
  const v = verifyToken(token, ["email_opt_out"]);
  return (
    <Card className="mx-auto max-w-md">
      <CardHeader>
        <CardTitle>Vouch emails</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {!v.ok || sp.error ? (
          <p>This link is invalid or expired.</p>
        ) : sp.done ? (
          <p>Done. We won&apos;t send you these emails any more. Account and security emails still arrive.</p>
        ) : (
          <form action={stopEmails} className="space-y-3">
            <input type="hidden" name="token" value={token} />
            <p>Stop reminders, updates and tips from Vouch to this address?</p>
            <SubmitButton>Stop these emails</SubmitButton>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
