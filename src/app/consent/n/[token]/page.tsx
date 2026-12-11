import { createHash } from "node:crypto";
import { CheckCircle2, ShieldCheck, XCircle } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { answerNetworkConsent } from "./actions";
import { LogoMark } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Can we share your resume?", robots: { index: false, follow: false } };

type Details = {
  state: "pending" | "agreed" | "declined" | "closed" | "expired" | "invalid";
  job_title: string | null;
  company: string | null;
  city: string | null;
  work_mode: string | null;
  asking: string | null;
  expires_at: string | null;
};

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-lg py-4 sm:py-10">
      <div className="border-border bg-card space-y-5 rounded-3xl border p-6 shadow-(--shadow-card) sm:p-8">
        <LogoMark className="h-10 w-10" />
        {children}
      </div>
      <p className="text-muted-foreground mt-4 px-2 text-center text-xs">
        Vouch is a job platform where nothing about you is shared without your permission.
      </p>
    </div>
  );
}

export default async function NetworkConsent({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string>>;
}) {
  const { token } = await params;
  const sp = await searchParams;
  const valid = /^[A-Za-z0-9_-]{20,100}$/.test(token);
  let d: Details = {
    state: "invalid",
    job_title: null,
    company: null,
    city: null,
    work_mode: null,
    asking: null,
    expires_at: null,
  };
  if (valid) {
    const supabase = await createClient();
    const { data } = await supabase.rpc("network_consent_details", {
      p_token_hash: createHash("sha256").update(token).digest("hex"),
    });
    if (data?.[0]) d = data[0] as Details;
  }

  if (sp.done) {
    const yes = sp.done === "yes";
    return (
      <Shell>
        {yes ? (
          <CheckCircle2 className="h-10 w-10 text-emerald-600" aria-hidden />
        ) : (
          <XCircle className="text-muted-foreground h-10 w-10" aria-hidden />
        )}
        <h1 className="text-2xl font-bold tracking-tight">
          {yes ? "Thank you. Your resume has been shared." : "Done. Nothing was shared."}
        </h1>
        <p className="text-muted-foreground">
          {yes
            ? "The recruiter who asked can now see your resume and contact details for this job, and will contact you directly."
            : sp.done === "removed"
              ? "You have also been removed from the Vouch recruiter network. Recruiters will not ask you about other jobs through Vouch."
              : "The recruiter is only told that you are not available. Saying no has no consequences."}
        </p>
      </Shell>
    );
  }

  if (d.state !== "pending") {
    const msg: Record<string, string> = {
      agreed: "You already said yes to this introduction.",
      declined: "You already said no to this introduction. Nothing was shared.",
      expired: "This link has expired. If you are still interested, ask the recruiter who sent it for a new one.",
      closed: "This request is no longer open.",
      invalid: "This link is not valid. It may have been replaced by a newer one.",
    };
    return (
      <Shell>
        <h1 className="text-2xl font-bold tracking-tight">Introduction request</h1>
        <p className="text-muted-foreground">{sp.error ?? msg[d.state]}</p>
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="space-y-2">
        <p className="text-primary text-sm font-semibold">A job opportunity</p>
        <h1 className="text-2xl leading-tight font-bold tracking-tight sm:text-3xl">Can we share your resume?</h1>
      </div>
      <dl className="bg-muted/60 grid grid-cols-[110px_1fr] gap-x-3 gap-y-2 rounded-2xl p-4 text-sm">
        <dt className="text-muted-foreground">Job</dt>
        <dd className="font-medium">{d.job_title}</dd>
        {d.company && (
          <>
            <dt className="text-muted-foreground">Company</dt>
            <dd>{d.company}</dd>
          </>
        )}
        {(d.city || d.work_mode) && (
          <>
            <dt className="text-muted-foreground">Where</dt>
            <dd>
              {[d.city, d.work_mode === "remote" ? "Remote" : d.work_mode === "hybrid" ? "Hybrid" : "On-site"]
                .filter(Boolean)
                .join(" · ")}
            </dd>
          </>
        )}
        <dt className="text-muted-foreground">Who is asking</dt>
        <dd>{d.asking ? `A recruiter at ${d.asking}` : "A recruiter on Vouch"}</dd>
      </dl>
      <p className="text-sm">
        If you say <strong>yes</strong>, this recruiter receives your resume and contact details for this job and may
        contact you. If you say <strong>no</strong>, nothing is shared and there are no consequences.
      </p>
      {sp.error && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-300">
          {sp.error}
        </p>
      )}
      <form action={answerNetworkConsent} className="space-y-3">
        <input type="hidden" name="token" value={token} />
        <Button name="decision" value="yes" size="lg" className="w-full">
          Yes, share my resume
        </Button>
        <Button name="decision" value="no" size="lg" variant="outline" className="w-full">
          No, thanks
        </Button>
        <label className="text-muted-foreground flex items-start gap-2 text-xs">
          <input type="checkbox" name="remove_me" className="accent-primary mt-0.5 h-4 w-4" />
          With “No”: also remove me from the Vouch recruiter network, so I am not asked about other jobs.
        </label>
      </form>
      <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
        <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> This link works once
        {d.expires_at ? ` and until ${formatDate(d.expires_at)}` : ""}.
      </p>
    </Shell>
  );
}
