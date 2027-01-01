// Search suggestions for the job search box (tester feedback, D-055).
// Live job titles come first, with how many open roles match; a short list of common
// job titles fills in the rest so people see familiar wording even where we have no
// listing yet. Pure functions, so they are unit-tested without a database.

/** Common job titles across fields. Plain wording people actually type; no seniority prefixes. */
export const COMMON_ROLES = [
  "Accountant",
  "Administrative Assistant",
  "Architect",
  "Art Director",
  "Assistant",
  "Backend Developer",
  "Barista",
  "Brand Manager",
  "Business Analyst",
  "Business Development Manager",
  "Call Center Agent",
  "Chef",
  "Civil Engineer",
  "Cloud Engineer",
  "Content Writer",
  "Copywriter",
  "Customer Service Representative",
  "Customer Success Manager",
  "Data Analyst",
  "Data Engineer",
  "Data Scientist",
  "Dental Assistant",
  "DevOps Engineer",
  "Digital Marketing Specialist",
  "Doctor",
  "Driver",
  "Electrical Engineer",
  "Electrician",
  "Executive Assistant",
  "Financial Analyst",
  "Frontend Developer",
  "Full Stack Developer",
  "Graphic Designer",
  "HR Manager",
  "Illustrator",
  "Interior Designer",
  "IT Support Specialist",
  "Lawyer",
  "Lecturer",
  "Machine Learning Engineer",
  "Marketing Manager",
  "Mechanical Engineer",
  "Mobile Developer",
  "Motion Graphics Designer",
  "Nurse",
  "Office Manager",
  "Operations Manager",
  "Pharmacist",
  "Photographer",
  "Product Designer",
  "Product Manager",
  "Project Manager",
  "QA Engineer",
  "Receptionist",
  "Recruiter",
  "Sales Associate",
  "Sales Manager",
  "Social Media Manager",
  "Software Engineer",
  "Store Manager",
  "Supply Chain Manager",
  "Teacher",
  "Teaching Assistant",
  "Technical Writer",
  "Translator",
  "Tutor",
  "UI/UX Designer",
  "Video Editor",
  "Videographer",
  "Virtual Assistant",
  "Web Developer",
];

export type Suggestion = { label: string; count: number };

const MAX_QUERY = 60;

/** Keep letters, digits, spaces and a few title characters; drop anything that could act as a filter operator. */
export function cleanQuery(raw: string | null | undefined): string {
  return (raw ?? "")
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}\s/&+#.-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_QUERY);
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** 0 = starts with the query, 1 = a word starts with it, 2 = every query word starts some word, -1 = no match. */
function matchRank(label: string, q: string): number {
  const l = norm(label);
  if (l.startsWith(q)) return 0;
  const lw = l.split(/[\s/&,()-]+/).filter(Boolean);
  if (lw.some((w) => w.startsWith(q))) return 1;
  const qw = q.split(" ").filter(Boolean);
  if (qw.length > 1 && qw.every((w) => lw.some((x) => x.startsWith(w)))) return 2;
  return -1;
}

/** Title-case a live title only when it arrives in all caps or all lower case. */
function tidy(title: string): string {
  const t = title.replace(/\s+/g, " ").trim();
  if (t !== t.toUpperCase() && t !== t.toLowerCase()) return t;
  return t.toLowerCase().replace(/\b\p{L}/gu, (c) => c.toUpperCase());
}

/**
 * Rank suggestions for `query`: live titles (grouped case-insensitively, with counts) before
 * common titles; within each group, closer matches then more openings then alphabetical.
 */
export function rankSuggestions(query: string, liveTitles: string[], limit = 8): Suggestion[] {
  const q = norm(cleanQuery(query));
  if (q.length < 2) return [];
  const live = new Map<string, { label: string; count: number; rank: number }>();
  for (const raw of liveTitles) {
    if (!raw) continue;
    const label = tidy(raw).slice(0, 80);
    const rank = matchRank(label, q);
    if (rank < 0) continue;
    const key = norm(label);
    const cur = live.get(key);
    if (cur) cur.count += 1;
    else live.set(key, { label, count: 1, rank });
  }
  const liveSorted = [...live.values()].sort(
    (a, b) => a.rank - b.rank || b.count - a.count || a.label.localeCompare(b.label),
  );
  const common = COMMON_ROLES.map((label) => ({ label, count: 0, rank: matchRank(label, q) }))
    .filter((c) => c.rank >= 0 && !live.has(norm(c.label)))
    .sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label));
  // Keep room for a few common titles so a thin set of live jobs doesn't hide familiar wording.
  const liveCap = limit - Math.min(3, common.length);
  return [...liveSorted.slice(0, liveCap), ...common].slice(0, limit).map(({ label, count }) => ({ label, count }));
}
