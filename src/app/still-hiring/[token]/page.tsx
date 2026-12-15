import Link from "next/link";
import { redirect } from "next/navigation";
import { verifyToken } from "@/lib/consent/tokens";
import { getPool } from "@/lib/db";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export const dynamic = "force-dynamic";
export const metadata = { title: "Still hiring?", robots: { index: false } };

async function answer(formData: FormData) {
  "use server";
  const token = String(formData.get("token") ?? "");
  const open = formData.get("open") === "yes";
  const v = verifyToken(token, ["job_still_hiring"]);
  const back = `/still-hiring/${encodeURIComponent(token)}`;
  if (!v.ok) redirect(`${back}?error=1`);
  try {
    await getPool().query("select public.answer_still_hiring($1, $2, $3)", [v.payload.s, v.payload.c, open]);
  } catch {
    redirect(`${back}?error=1`);
  }
  redirect(`${back}?done=${open ? "open" : "closed"}`);
}

/** §2: the poster's answer page. A button press (not the email click itself) changes the job, so link scanners can't. */
export default async function StillHiringPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string>>;
}) {
  const token = decodeURIComponent((await params).token);
  const sp = await searchParams;
  const v = verifyToken(token, ["job_still_hiring"]);
  const job = v.ok
    ? (
        await getPool().query<{ title: string; status: string }>(
          "select title, status from public.jobs where id = $1 and created_by = $2",
          [v.payload.s, v.payload.c],
        )
      ).rows[0]
    : undefined;
  return (
    <Card className="mx-auto max-w-md">
      <CardHeader>
        <CardTitle>Still hiring?</CardTitle>
        {job && <CardDescription>{job.title}</CardDescription>}
      </CardHeader>
      <CardContent className="space-y-4">
        {!v.ok || !job || sp.error ? (
          <p>
            This link is invalid or expired. You can confirm or close the job from your{" "}
            <Link href="/recruiter" className="underline">
              dashboard
            </Link>
            .
          </p>
        ) : sp.done ? (
          <p>
            {sp.done === "open"
              ? "Thanks. The job stays up for another 30 days and shows as recently checked."
              : "Thanks. The job is closed and no longer on the board."}
          </p>
        ) : (
          <form action={answer} className="flex flex-wrap gap-3">
            <input type="hidden" name="token" value={token} />
            <Button name="open" value="yes">
              Yes, still open
            </Button>
            <Button name="open" value="no" variant="outline">
              It&apos;s closed
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
