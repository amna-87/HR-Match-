import { PageHeader } from "@/components/page-header";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ClipboardPaste, FileSpreadsheet, Rss } from "lucide-react";
import { requireRecruiter } from "@/lib/auth/session";
import { addFeed, addSearchFeed, deleteFeed, resetInbox, runFeedNow, setFeedPublic, toggleFeed } from "./actions";
import { Search } from "lucide-react";
import { parseSearch } from "@/lib/connectors/types";
import { Mail } from "lucide-react";
import { FEED_CONNECTORS } from "@/lib/connectors";
import { CsvImport } from "@/components/csv-import";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/form";
import { SubmitButton } from "@/components/submit-button";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { Flash } from "@/components/flash";
import { formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Job sources" };

export default async function SourcesPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const { supabase, company, profile } = await requireRecruiter();
  if (!company) redirect("/recruiter");
  const ws = company as unknown as { id: string; source_cap: number };
  const { data: feeds } = await supabase
    .from("job_feeds")
    .select(
      "id, provider, board, company_name, active, last_run_at, last_status, last_error, job_count, publish_public",
    )
    .eq("workspace_id", ws.id)
    .order("created_at");
  const { data: inbox } = await supabase
    .from("job_inboxes")
    .select("token, received_count, last_received_at")
    .eq("workspace_id", ws.id)
    .maybeSingle();
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");

  return (
    <div className="space-y-6">
      <Flash searchParams={sp} />
      <PageHeader
        crumbs={[{ label: "Dashboard", href: "/recruiter" }, { label: "Job sources" }]}
        icon={Rss}
        title="Job sources"
        description="Bring jobs into your workspace so you can match them against your talent pool. Each job needs a title and one way to apply. No scraping: only jobs shared with you, files you own and official public job-board feeds."
      />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ClipboardPaste className="h-5 w-5" aria-hidden /> Paste a job
          </CardTitle>
          <CardDescription>
            From a WhatsApp group, an email or a website: paste it and review the fields.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/recruiter/jobs/add" className={buttonClasses("outline")}>
            Paste a job post
          </Link>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5" aria-hidden /> Import a spreadsheet (CSV)
          </CardTitle>
          <CardDescription>Many jobs at once from Excel or Google Sheets (save as CSV).</CardDescription>
        </CardHeader>
        <CardContent>
          <CsvImport allowPublicBoard={profile.role === "admin"} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Search className="h-5 w-5" aria-hidden /> Job search feeds
          </CardTitle>
          <CardDescription>
            Fetch new jobs every day from free job sites by keywords and place. Each job is labeled with where it came
            from and links back to the original listing, as these sites ask. Your searches appear in the list below.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <form action={addSearchFeed} className="grid gap-3 md:grid-cols-[240px_1fr_1fr_auto] md:items-end">
            <Field label="Job site" htmlFor="search_provider">
              <Select id="search_provider" name="provider" defaultValue="remotive">
                {Object.values(FEED_CONNECTORS)
                  .filter((c) => c.kind === "search")
                  .map((c) => {
                    const off = !!c.requiresEnv && !process.env[c.requiresEnv];
                    return (
                      <option key={c.provider} value={c.provider} disabled={off}>
                        {c.label}
                        {off ? " (needs key)" : ""}
                      </option>
                    );
                  })}
              </Select>
            </Field>
            <Field label="Keywords" htmlFor="keywords">
              <Input id="keywords" name="keywords" maxLength={80} placeholder="e.g. marketing, accountant" />
            </Field>
            <Field label="City or country (optional)" htmlFor="search_location">
              <Input id="search_location" name="location" maxLength={80} placeholder="e.g. Lahore, Germany" />
            </Field>
            <SubmitButton>Add search</SubmitButton>
          </form>
          <p className="text-muted-foreground text-xs">
            Remotive and Remote OK list remote jobs worldwide; Arbeitnow lists jobs mostly in Germany and Europe. Jooble
            and Careerjet (including Pakistan) switch on once their free partner keys are added.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Rss className="h-5 w-5" aria-hidden /> Company career feeds and your searches
          </CardTitle>
          <CardDescription>
            Connect a company&apos;s official job board (Greenhouse, Lever, Ashby, Workable, SmartRecruiters or
            Recruitee). Vouch checks it once a day, adds new jobs, keeps listed ones open and closes jobs that
            disappear. Jobs are labeled &ldquo;From [company] careers page&rdquo;, the summary is written by us and
            Apply goes to the company&apos;s own page. {feeds?.length ?? 0} of {ws.source_cap} feeds used on your plan.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {(feeds ?? []).length > 0 && (
            <ul className="divide-border border-border divide-y rounded-xl border text-sm">
              {feeds!.map((f) => (
                <li key={f.id} className="flex flex-col gap-3 px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0 space-y-1">
                    <p className="flex flex-wrap items-center gap-1.5 font-medium">
                      <span className="mr-1">{f.company_name}</span>
                      <Badge>
                        {(() => {
                          const c = FEED_CONNECTORS[f.provider as keyof typeof FEED_CONNECTORS];
                          if (c?.kind !== "search") return `${c?.label}: ${f.board}`;
                          const q = parseSearch(f.board);
                          return `${c.sourceName}: “${q.keywords || "any job"}”${q.location ? ` in ${q.location}` : ""}`;
                        })()}
                      </Badge>{" "}
                      {!f.active && <Badge tone="muted">Paused</Badge>}
                      {f.publish_public ? (
                        <Badge tone="success">Public job board</Badge>
                      ) : (
                        <Badge>Workspace only</Badge>
                      )}
                      {f.last_status === "error" && <Badge tone="danger">Last fetch failed</Badge>}
                    </p>
                    <p className="text-muted-foreground text-xs">
                      {f.job_count} open job{f.job_count === 1 ? "" : "s"}
                      {f.last_run_at ? ` · last checked ${formatDate(f.last_run_at)}` : ""}
                      {f.last_error ? ` · ${f.last_error}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <form action={runFeedNow}>
                      <input type="hidden" name="id" value={f.id} />
                      <SubmitButton size="sm" variant="outline">
                        Fetch now
                      </SubmitButton>
                    </form>
                    {profile.role === "admin" && (
                      <form action={setFeedPublic}>
                        <input type="hidden" name="id" value={f.id} />
                        <input type="hidden" name="public" value={String(!f.publish_public)} />
                        <Button size="sm" variant="ghost">
                          {f.publish_public ? "Make private" : "Show on public board"}
                        </Button>
                      </form>
                    )}
                    <form action={toggleFeed}>
                      <input type="hidden" name="id" value={f.id} />
                      <input type="hidden" name="active" value={String(!f.active)} />
                      <Button size="sm" variant="ghost">
                        {f.active ? "Pause" : "Resume"}
                      </Button>
                    </form>
                    <form action={deleteFeed}>
                      <input type="hidden" name="id" value={f.id} />
                      <Button size="sm" variant="ghost">
                        Remove
                      </Button>
                    </form>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {(feeds?.length ?? 0) < ws.source_cap ? (
            <form action={addFeed} className="grid gap-3 md:grid-cols-[180px_1fr_1fr_auto] md:items-end">
              <Field label="Job board" htmlFor="provider">
                <Select id="provider" name="provider" defaultValue="greenhouse">
                  {Object.values(FEED_CONNECTORS)
                    .filter((c) => c.kind !== "search")
                    .map((c) => (
                      <option key={c.provider} value={c.provider}>
                        {c.label}
                      </option>
                    ))}
                </Select>
              </Field>
              <Field label="Board name or careers URL" htmlFor="board">
                <Input id="board" name="board" required maxLength={300} placeholder="e.g. jobs.lever.co/acme" />
              </Field>
              <Field label="Company name" htmlFor="feed_company">
                <Input id="feed_company" name="company_name" required maxLength={200} />
              </Field>
              <SubmitButton>Connect</SubmitButton>
            </form>
          ) : (
            <p className="text-muted-foreground text-sm">You&apos;ve connected all the feeds your plan allows.</p>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Mail className="h-5 w-5" aria-hidden /> Forward job emails
          </CardTitle>
          <CardDescription>
            Get job alerts or job posts by email? Forward them to your private inbox address and each one becomes a
            draft job here for you to check and open.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {inbox ? (
            <>
              <p className="font-medium">Your inbox address (keep it private):</p>
              <code className="bg-muted block rounded-lg p-3 text-xs break-all">
                {appUrl}/api/inbound/jobs/{inbox.token}
              </code>
              <p className="text-muted-foreground">
                {inbox.received_count} email{inbox.received_count === 1 ? "" : "s"} received
                {inbox.last_received_at ? `, last on ${formatDate(inbox.last_received_at)}` : ""}.
              </p>
              <details className="text-muted-foreground">
                <summary className="text-foreground cursor-pointer font-medium">
                  How to connect an email address
                </summary>
                <ol className="mt-2 list-decimal space-y-1 pl-5">
                  <li>
                    Pick an email address on your domain for jobs, for example <em>jobs@yourcompany.com</em>.
                  </li>
                  <li>
                    In your email provider&apos;s inbound settings (Cloudflare Email Routing, Mailgun routes or SendGrid
                    Inbound Parse), send that address&apos;s emails to the inbox address above.
                  </li>
                  <li>Forward a job email to it. It appears in your jobs list as a draft within a minute.</li>
                </ol>
              </details>
            </>
          ) : (
            <p className="text-muted-foreground">No inbox yet.</p>
          )}
          <form action={resetInbox}>
            <SubmitButton size="sm" variant="outline">
              {inbox ? "Reset address" : "Create my inbox address"}
            </SubmitButton>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
