import "server-only";
import { after } from "next/server";
import { matchJobToNetwork } from "@/lib/network/match";
import { deliverNetworkEmails } from "@/lib/network/email";
import { matchCandidate, matchJob } from "@/lib/matching/engine";
import { runNotifier } from "@/lib/email/notifier";
import { getEmailSender } from "@/lib/email/sender";
import { getPool } from "@/lib/db";
import { engineDeps } from "./context";

/**
 * Run matching + notification after the response is sent. Cron
 * (/api/cron/run) picks up anything missed, since needs_matching stays set
 * until a run succeeds.
 */
export function scheduleJobMatching(jobId: string) {
  after(async () => {
    try {
      await matchJob(engineDeps(), jobId);
      await runNotifier({ db: getPool(), sender: getEmailSender() });
    } catch (e) {
      console.error("[background] job matching failed", jobId, e);
    }
    try {
      // Recruiter Network: people other recruiters marked "can refer" (D-044)
      const deps = engineDeps();
      if (await matchJobToNetwork({ db: deps.db, embedder: deps.embedder }, jobId))
        await deliverNetworkEmails({ db: getPool(), sender: getEmailSender() }, { digest: false });
    } catch (e) {
      console.error("[background] network matching failed", jobId, e);
    }
  });
}

export function scheduleCandidateMatching(candidateId: string) {
  after(async () => {
    try {
      await matchCandidate(engineDeps(), candidateId);
      await runNotifier({ db: getPool(), sender: getEmailSender() });
    } catch (e) {
      console.error("[background] candidate matching failed", candidateId, e);
    }
  });
}

export function scheduleEmailDelivery() {
  after(async () => {
    try {
      await runNotifier({ db: getPool(), sender: getEmailSender() });
    } catch (e) {
      console.error("[background] notifier failed", e);
    }
  });
}

/** §1/§9: send queued candidate emails about an application right after the response (cron catches up). */
export function scheduleApplicationEmails(applicationId?: string | null) {
  after(async () => {
    try {
      const { deliverApplicationUpdates } = await import("@/lib/applications/deliver");
      await deliverApplicationUpdates(
        { db: getPool(), sender: getEmailSender() },
        { applicationId: applicationId ?? undefined, limit: 20 },
      );
      const { runPosterApplicationEmails } = await import("@/lib/email/account");
      await runPosterApplicationEmails({ db: getPool(), sender: getEmailSender() }, "instant");
    } catch (e) {
      console.error("[background] application emails failed", applicationId, e);
    }
  });
}

/** §9: welcome email once the account is confirmed and set up (cron catches up). */
export function scheduleWelcomeEmails() {
  after(async () => {
    try {
      const { runWelcomeEmails } = await import("@/lib/email/account");
      await runWelcomeEmails({ db: getPool(), sender: getEmailSender() }, 20);
    } catch (e) {
      console.error("[background] welcome emails failed", e);
    }
  });
}
