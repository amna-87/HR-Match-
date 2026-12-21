import Link from "next/link";
import { Share2 } from "lucide-react";
import { getPool } from "@/lib/db";
import { verifyToken } from "@/lib/consent/tokens";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/submit-button";
import { jobPath } from "@/lib/slug";
import { withdrawSubmission } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Manage a shared job", robots: { index: false } };

const STATUS: Record<string, string> = {
  pending: "Waiting for a quick check by our team.",
  published: "Live on Vouch.",
  rejected: "Not published after review.",
  removed: "Removed.",
};

export default async function ManageSubmission({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string>>;
}) {
  const { token } = await params;
  const sp = await searchParams;
  const v = verifyToken(decodeURIComponent(token), ["job_submission"]);
  const sub = v.ok
    ? (
        await getPool().query<{
          status: string;
          job_id: string | null;
          title: string | null;
          location: string | null;
          public_number: number | null;
          job_status: string | null;
        }>(
          `select s.status, j.id as job_id, j.title, j.location, j.public_number, j.status::text as job_status
             from public.job_submissions s left join public.jobs j on j.id = s.job_id where s.id = $1`,
          [v.payload.s],
        )
      ).rows[0]
    : undefined;
  return (
    <div className="space-y-6">
      <PageHeader
        crumbs={[{ label: "Jobs", href: "/jobs" }, { label: "Manage a shared job" }]}
        icon={Share2}
        title="Manage a shared job"
      />
      <Card className="mx-auto max-w-xl">
        {!sub ? (
          <CardContent className="pt-6">
            <Alert tone="error">This link has expired or isn&apos;t valid.</Alert>
          </CardContent>
        ) : (
          <>
            <CardHeader>
              <CardTitle>{sub.title ?? "Your shared job"}</CardTitle>
              <CardDescription>{STATUS[sub.status] ?? sub.status}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {sp.ok && <Alert tone="success">{sp.ok}</Alert>}
              {sub.status === "published" && sub.job_id && sub.job_status === "published" && (
                <Link
                  href={jobPath({
                    id: sub.job_id,
                    title: sub.title ?? "job",
                    location: sub.location,
                    public_number: sub.public_number,
                  })}
                  className="text-primary text-sm underline"
                >
                  View the job
                </Link>
              )}
              {(sub.status === "pending" || sub.status === "published") && (
                <form action={withdrawSubmission} className="space-y-2">
                  <input type="hidden" name="token" value={decodeURIComponent(token)} />
                  <p className="text-muted-foreground text-sm">
                    Filled, or need a change? Remove it here and share it again with the right details.
                  </p>
                  <SubmitButton variant="outline">Remove this job</SubmitButton>
                </form>
              )}
            </CardContent>
          </>
        )}
      </Card>
    </div>
  );
}
