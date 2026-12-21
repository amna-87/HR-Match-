import "server-only";
// Privacy-friendly analytics (feature pack §10, D-046): anonymous daily counts per event.
// No user ids, IPs, cookies or paths are stored. Counting never breaks the request.
import { getPool } from "@/lib/db";

export const EVENTS = [
  "signup",
  "resume_upload",
  "job_view",
  "search",
  "application",
  "reveal",
  "report",
  "job_submitted",
  "resume_report",
  "consultation_request",
  "feedback",
  "return_visit",
] as const;
export type AnalyticsEvent = (typeof EVENTS)[number];

export async function track(event: AnalyticsEvent, n = 1): Promise<void> {
  try {
    await getPool().query("select public.track_event($1, $2)", [event, n]);
  } catch (e) {
    console.error("[analytics] count failed", event, (e as Error).message);
  }
}

const BOT_UA = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|headless|lighthouse|playwright/i;

/** Count a page-level event (job view, search) after the response, skipping known bots and link previews. */
export async function trackPage(event: AnalyticsEvent): Promise<void> {
  const { headers } = await import("next/headers");
  const { after } = await import("next/server");
  const ua = (await headers()).get("user-agent") ?? "";
  if (!ua || BOT_UA.test(ua)) return;
  after(() => track(event));
}
