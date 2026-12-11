// Anonymous summary for the Recruiter Network (spec section 5, D-044): what a
// requesting recruiter sees before the person agrees. Only coarse facts; free
// text is scrubbed of names, employers, universities, emails, phones and links.
// Protected characteristics are never included (stripProtectedCharacteristics).
import { stripProtectedCharacteristics } from "@/lib/matching/sanitize";

export type PoolPersonForSummary = {
  full_name: string | null;
  headline: string | null;
  latest_title: string | null;
  latest_employer: string | null;
  location: string | null;
  experience_years: number | null;
  skills: string[];
  languages: string[];
  experiences: { title?: string; company?: string }[];
  education: { institution?: string; degree?: string; field?: string }[];
};

export type AnonymousSummary = {
  title: string;
  experience: string;
  skills: string[];
  education: string | null;
  city: string | null;
  languages: string[];
  reason: string;
};

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Remove anything that could identify the person from a piece of free text. */
export function scrubText(
  text: string,
  p: Pick<PoolPersonForSummary, "full_name" | "latest_employer" | "experiences" | "education">,
): string {
  let t = text ?? "";
  t = t.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, " ");
  t = t.replace(/(?:https?:\/\/|www\.)\S+|\b(?:linkedin|github|facebook|instagram|twitter|x)\.com\/\S*/gi, " ");
  t = t.replace(/\+?\d[\d\s().-]{6,}\d/g, (m) => (m.replace(/\D/g, "").length >= 7 ? " " : m));
  const banned = new Set<string>();
  for (const part of (p.full_name ?? "").split(/\s+/)) if (part.replace(/\W/g, "").length >= 2) banned.add(part);
  if (p.full_name) banned.add(p.full_name);
  for (const e of [p.latest_employer, ...(p.experiences ?? []).map((x) => x?.company)])
    if (e && e.trim().length >= 2) banned.add(e.trim());
  for (const e of (p.education ?? []).map((x) => x?.institution)) if (e && e.trim().length >= 2) banned.add(e.trim());
  // longest first so "Acme Foods" goes before "Acme"
  for (const b of [...banned].sort((a, b) => b.length - a.length))
    t = t.replace(new RegExp(`(^|[^\\p{L}\\p{N}])${escape(b)}(?=$|[^\\p{L}\\p{N}])`, "giu"), "$1");
  t = t.replace(/\s+(?:at|@|with|for|from)\s*(?=[,.;)]|$)/gi, "");
  t = stripProtectedCharacteristics(t);
  return t
    .replace(/\(\s*\)/g, "")
    .replace(/\s+([,.;])/g, "$1")
    .replace(/[,;]\s*[,;]/g, ",")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s,.;:-]+|[\s,;:-]+$/g, "")
    .trim();
}

/** 0-1, 1-3, 3-5, 5-8, 8-12, 12+ years. */
export function experienceRange(years: number | null): string {
  const y = Number(years) || 0;
  if (y < 1) return "Under 1 year";
  if (y < 3) return "1-3 years";
  if (y < 5) return "3-5 years";
  if (y < 8) return "5-8 years";
  if (y < 12) return "8-12 years";
  return "12+ years";
}

const LEVELS: [RegExp, string][] = [
  [/\b(ph\.?d|doctor(ate)?)\b/i, "Doctorate"],
  [/\b(master|m\.?sc|msc|m\.?s\b|mba|m\.?a\b|m\.?phil|m\.?com|mcs|meng|llm)\b/i, "Master's degree"],
  [/\b(bachelor|b\.?sc|bsc|b\.?s\b|bba|b\.?a\b|b\.?com|bcs|beng|b\.?e\b|b\.?tech|llb|mbbs)\b/i, "Bachelor's degree"],
  [/\b(diploma|associate|certificate|dae)\b/i, "Diploma"],
  [/\b(intermediate|fsc|f\.?a\b|a[- ]levels?|high school|matric|o[- ]levels?)\b/i, "School"],
];

export function educationLevel(education: PoolPersonForSummary["education"]): string | null {
  const text = (education ?? []).map((e) => `${e?.degree ?? ""} ${e?.field ?? ""}`).join(" ");
  for (const [re, level] of LEVELS) if (re.test(text)) return level;
  return null;
}

/** City or region only: the first part of the location, never a street or full address. */
export function cityOnly(location: string | null): string | null {
  if (!location) return null;
  const first = location.split(/[,|/]/)[0].replace(/\d+/g, "").trim();
  if (!first || /\b(street|st\.|road|rd\.|block|house|flat|apartment|sector|phase|lane|avenue)\b/i.test(first)) {
    const parts = location
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    return parts.length > 1 ? parts[parts.length - 2] || parts[parts.length - 1] : null;
  }
  return first.slice(0, 60);
}

export function buildAnonymousSummary(p: PoolPersonForSummary, reason: string): AnonymousSummary {
  const rawTitle = p.latest_title || p.headline || "Professional";
  const title = scrubText(rawTitle.split(/\s+(?:at|@|\||-|–)\s+/)[0], p) || "Professional";
  return {
    title: title.slice(0, 80),
    experience: experienceRange(p.experience_years),
    skills: [...new Set((p.skills ?? []).map((s) => scrubText(s, p).toLowerCase()).filter(Boolean))].slice(0, 8),
    education: educationLevel(p.education),
    city: cityOnly(p.location),
    languages: (p.languages ?? []).slice(0, 5),
    // exact years can help identify someone: show the range instead (spec section 5)
    reason: scrubText(reason, p)
      .replace(/\b(\d+(?:\.\d+)?)\s*years?(?=\s+(?:of\s+)?experience)/gi, (_m, n) => experienceRange(Number(n)))
      .slice(0, 240),
  };
}
