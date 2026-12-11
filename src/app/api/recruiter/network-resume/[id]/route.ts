import { NextResponse, type NextRequest } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { audit } from "@/lib/server/context";

export const dynamic = "force-dynamic";

/** Resume of a revealed network match: short-lived signed URL, requesting workspace only (D-044). */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  const { data: path } = await supabase.rpc("network_revealed_resume_path", { p_match_id: id });
  if (!path) return NextResponse.json({ error: "not found" }, { status: 404 });
  const { data: signed, error } = await createServiceClient()
    .storage.from("resumes")
    .createSignedUrl(path as string, 60);
  if (error || !signed) return NextResponse.json({ error: "unavailable" }, { status: 500 });
  await audit(user.id, "recruiter", "network.resume_viewed", "network_matches", id);
  return NextResponse.redirect(signed.signedUrl, { status: 302 });
}
