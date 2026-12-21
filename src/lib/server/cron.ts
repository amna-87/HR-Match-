import type { Queryable } from "@/lib/db";
import type { EngineDeps } from "@/lib/matching/engine";
import { runPendingMatching } from "@/lib/matching/engine";
import { runNotifier } from "@/lib/email/notifier";
import type { EmailSender } from "@/lib/email/sender";
import { processPoolQueue, type PoolProcessDeps } from "@/lib/pool/process";
import { syncDueFeeds, type SyncDeps } from "@/lib/connectors/sync";
import { runNetworkMatching } from "@/lib/network/match";
import { deliverNetworkEmails } from "@/lib/network/email";
import { runStillHiring } from "@/lib/jobs/still-hiring";
import { deliverApplicationUpdates, runRecruiterNudges } from "@/lib/applications/deliver";
import { runPosterApplicationEmails, runWelcomeEmails } from "@/lib/email/account";

/** One scheduled tick: expire stale items, catch up on matching, then notify. */
export async function runScheduledTick(
  db: Queryable,
  engine: EngineDeps,
  sender: EmailSender,
  pool?: PoolProcessDeps,
  feeds?: SyncDeps,
) {
  const poolQueue = pool ? await processPoolQueue(pool, { budgetMs: 120_000 }) : null;
  const feedSync = feeds ? await syncDueFeeds(feeds) : null;
  const expiry = (await db.query<{ r: Record<string, number> }>("select public.run_expiry() as r")).rows[0].r;
  const matching = await runPendingMatching(engine);
  const notify = await runNotifier({ db, sender });
  const network = await runNetworkMatching({ db, embedder: engine.embedder });
  const networkEmails = {
    instant: await deliverNetworkEmails({ db, sender }, { digest: false }),
    digest: await deliverNetworkEmails({ db, sender }, { digest: true }),
  };
  const stillHiring = await runStillHiring({ db, sender });
  const applicationEmails = await deliverApplicationUpdates({ db, sender }, { limit: 500 });
  const nudges = await runRecruiterNudges({ db, sender });
  const posterEmails = {
    instant: await runPosterApplicationEmails({ db, sender }, "instant"),
    daily: await runPosterApplicationEmails({ db, sender }, "daily"),
  };
  const welcome = await runWelcomeEmails({ db, sender });
  return {
    poolQueue,
    feedSync,
    expiry,
    matching,
    notify,
    network,
    networkEmails,
    stillHiring,
    applicationEmails,
    nudges,
    posterEmails,
    welcome,
  };
}
