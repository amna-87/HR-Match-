import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { processPoolQueue } from "@/lib/pool/process";
import { poolDeps } from "@/lib/pool/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Called repeatedly by the upload page while its files are queued. Processes
 * only the caller's workspace, within a time budget; the daily cron (and the
 * optional pg_cron schedule) picks up anything left if the page is closed.
 */
export async function POST() {
  const { supabase, user, profile } = await getSession();
  if (!supabase || !user || (profile?.role !== "recruiter" && profile?.role !== "admin"))
    return NextResponse.json({ error: "not signed in" }, { status: 401 });
  // Every workspace this person belongs to (an admin or recruiter can be in more than one).
  const { data: ms } = await supabase.from("company_members").select("company_id").eq("user_id", user.id);
  const ids = [...new Set((ms ?? []).map((m) => m.company_id as string))];
  if (!ids.length) return NextResponse.json({ error: "no workspace" }, { status: 403 });
  const budget = Math.floor(40_000 / ids.length);
  const result = { processed: 0, done: 0, duplicates: 0, failed: 0, retrying: 0, remaining: 0 };
  for (const id of ids) {
    const r = await processPoolQueue(poolDeps(), { workspaceId: id, budgetMs: budget });
    for (const k of Object.keys(result) as (keyof typeof result)[]) result[k] += r[k];
  }
  const { data: files } = await supabase
    .from("pool_import_files")
    .select("id, storage_path, original_filename, status, error, pool_candidate_id")
    .in("workspace_id", ids)
    .order("created_at", { ascending: false })
    .limit(500);
  return NextResponse.json({ ...result, files: files ?? [] });
}
