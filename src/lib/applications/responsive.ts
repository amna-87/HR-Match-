import "server-only";
// §1: "Responds to most applicants" — only above the threshold and with enough applications counted.
import { getPool } from "@/lib/db";
import { RESPONSE_BADGE_CONFIG } from "@/lib/matching/config";

export function isResponsive(applications: number, responded: number) {
  return (
    applications >= RESPONSE_BADGE_CONFIG.minApplications && responded / applications >= RESPONSE_BADGE_CONFIG.minShare
  );
}

export async function companyIsResponsive(companyId: string | null | undefined): Promise<boolean> {
  if (!companyId) return false;
  try {
    const r = await getPool().query<{ applications: number; responded: number }>(
      "select applications, responded from public.company_response_stats($1)",
      [companyId],
    );
    const s = r.rows[0];
    return !!s && isResponsive(s.applications, s.responded);
  } catch {
    return false;
  }
}
