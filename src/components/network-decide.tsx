"use client";
// Sharing recruiter's side of a network request: accept (which creates the
// candidate's consent link and message) or decline; then copy or email the
// message to the candidate. A new link can be made if the first was lost.
import { useActionState, useState, useTransition } from "react";
import { Check, Copy, Mail } from "lucide-react";
import {
  decideNetworkRequest,
  emailConsent,
  markConsentSent,
  renewConsentLink,
  type DecideState,
} from "@/app/recruiter/network/actions";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/form";

function MessageBox({ state }: { state: DecideState }) {
  const [copied, setCopied] = useState(false);
  const [mailState, setMailState] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!state.message || !state.matchId) return null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(state.message!);
    } catch {
      /* the text is selectable below */
    }
    setCopied(true);
    start(() => markConsentSent(state.matchId!));
  };
  return (
    <div className="space-y-3 rounded-xl border border-violet-300 bg-violet-50/60 p-4 dark:border-violet-800 dark:bg-violet-950/30">
      <p className="text-sm font-semibold">Send this to the candidate through your own channel</p>
      <p className="text-muted-foreground text-xs">
        The link is shown only now and works once. If you lose it, make a new one. The candidate answers yes or no on
        Vouch; their details are shared only after a yes.
      </p>
      <Textarea
        readOnly
        value={state.message}
        rows={8}
        className="text-sm"
        aria-label="Consent message"
        onFocus={(e) => e.currentTarget.select()}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" onClick={copy} disabled={pending}>
          {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
          {copied ? "Copied" : "Copy message"}
        </Button>
        {state.email && (
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await emailConsent(state.matchId!, state.message!);
                setMailState(r.ok ? "Emailed to the candidate." : (r.error ?? "Could not send."));
              })
            }
          >
            <Mail className="h-4 w-4" aria-hidden /> Email it to {state.email}
          </Button>
        )}
      </div>
      {mailState && (
        <p role="status" className="text-sm">
          {mailState}
        </p>
      )}
    </div>
  );
}

export function NetworkDecide({ matchId, back }: { matchId: string; back: string }) {
  const [state, action, pending] = useActionState(decideNetworkRequest, {} as DecideState);
  if (state.message) return <MessageBox state={state} />;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <form action={action} className="space-y-2">
        <input type="hidden" name="match_id" value={matchId} />
        <input type="hidden" name="decision" value="accept" />
        <input type="hidden" name="back" value={back} />
        <Button disabled={pending} className="w-full">
          Accept and ask the candidate
        </Button>
        <p className="text-muted-foreground text-xs">You get a ready-to-send message with a secure yes/no link.</p>
      </form>
      <form action={action} className="space-y-2">
        <input type="hidden" name="match_id" value={matchId} />
        <input type="hidden" name="decision" value="decline" />
        <input type="hidden" name="back" value={back} />
        <label htmlFor={`dn-${matchId}`} className="sr-only">
          Reason (only you see it)
        </label>
        <input
          id={`dn-${matchId}`}
          name="note"
          maxLength={1000}
          placeholder="Reason (optional, only you see it)"
          className="border-border bg-background h-10 w-full rounded-lg border px-3 text-sm"
        />
        <Button variant="outline" disabled={pending} className="w-full">
          Decline
        </Button>
      </form>
      {state.error && (
        <p role="alert" className="text-sm text-red-700 sm:col-span-2 dark:text-red-300">
          {state.error}
        </p>
      )}
    </div>
  );
}

export function NetworkRenewLink({ matchId }: { matchId: string }) {
  const [state, action, pending] = useActionState(renewConsentLink, {} as DecideState);
  if (state.message) return <MessageBox state={state} />;
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="match_id" value={matchId} />
      <Button size="sm" variant="outline" disabled={pending}>
        Make a new link and message
      </Button>
      <span className="text-muted-foreground text-xs">The previous link stops working.</span>
      {state.error && (
        <span role="alert" className="text-sm text-red-700 dark:text-red-300">
          {state.error}
        </span>
      )}
    </form>
  );
}
