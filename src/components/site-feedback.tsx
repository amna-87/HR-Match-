"use client";
// "How can we improve Vouch?" (§10) on every page, plus the anonymous return-visit count:
// the browser remembers only the date of its last visit (localStorage), and nothing identifying is sent.
import { useActionState, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { MessageSquarePlus, X } from "lucide-react";
import { countReturnVisit, sendSiteFeedback, type FeedbackState } from "@/app/_actions/site";
import { Input, Textarea } from "@/components/ui/form";
import { SubmitButton } from "@/components/submit-button";

const LAST_VISIT = "vouch_last_visit";

export function SiteFeedback() {
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState<FeedbackState, FormData>(sendSiteFeedback, {});
  const path = usePathname();

  useEffect(() => {
    try {
      const today = new Date().toISOString().slice(0, 10);
      const last = localStorage.getItem(LAST_VISIT);
      if (last && last !== today) {
        const days = (Date.parse(today) - Date.parse(last)) / 86400_000;
        if (days >= 1 && days <= 7) void countReturnVisit();
      }
      if (last !== today) localStorage.setItem(LAST_VISIT, today);
    } catch {
      /* storage blocked: skip counting */
    }
  }, []);

  return (
    <div className="fixed right-4 bottom-4 z-40 print:hidden">
      {open ? (
        <div
          role="dialog"
          aria-labelledby="fb-h"
          className="border-border bg-card w-[min(22rem,calc(100vw-2rem))] space-y-3 rounded-2xl border p-4 shadow-xl"
        >
          <div className="flex items-center justify-between">
            <p id="fb-h" className="font-semibold">
              How can we improve Vouch?
            </p>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close"
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {state.ok ? (
            <p role="status" className="text-sm">
              Thank you! We read every message.
            </p>
          ) : (
            <form action={action} className="space-y-2">
              <input type="hidden" name="page" value={path ?? ""} />
              <div className="hidden" aria-hidden="true">
                <input name="website" tabIndex={-1} autoComplete="off" />
              </div>
              <Textarea
                name="message"
                rows={3}
                maxLength={1000}
                required
                aria-label="Your idea or problem"
                placeholder="Your idea or problem…"
              />
              <Input
                name="email"
                type="email"
                maxLength={320}
                aria-label="Email (optional)"
                placeholder="Email (optional, if you'd like a reply)"
              />
              {state.error && <p className="text-sm text-red-700 dark:text-red-300">{state.error}</p>}
              <SubmitButton size="sm">Send</SubmitButton>
            </form>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="border-border bg-card text-foreground hover:border-primary/50 inline-flex items-center gap-1.5 rounded-full border px-3 py-2 text-sm font-medium shadow-md"
        >
          <MessageSquarePlus className="text-primary h-4 w-4" aria-hidden /> Feedback
        </button>
      )}
    </div>
  );
}
