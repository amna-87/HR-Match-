// Job-title suggestions for the search box (D-055). Public: reads only published public jobs
// as an anonymous visitor (anon key, no session cookie), so RLS applies and the response is the
// same for everyone and safe to cache. IP rate limit comes from middleware ("api").
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { cleanQuery, rankSuggestions } from "@/lib/search/suggest";

export async function GET(req: NextRequest) {
  const q = cleanQuery(req.nextUrl.searchParams.get("q"));
  if (q.length < 2) return NextResponse.json({ suggestions: [] });
  // PostgREST pattern: match the longest word anywhere in the title; ranking narrows it down.
  const word = q
    .split(" ")
    .sort((a, b) => b.length - a.length)[0]
    .replace(/[%_.]/g, "");
  let titles: string[] = [];
  if (word.length >= 2) {
    try {
      const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data } = await supabase
        .from("jobs")
        .select("title")
        .eq("status", "published")
        .eq("visibility", "public")
        .ilike("title", `%${word}%`)
        .limit(300);
      titles = (data ?? []).map((r) => r.title as string);
    } catch {
      // suggestions are optional: fall back to common titles only
    }
  }
  return NextResponse.json(
    { suggestions: rankSuggestions(q, titles) },
    { headers: { "Cache-Control": "public, max-age=60, s-maxage=300, stale-while-revalidate=600" } },
  );
}
