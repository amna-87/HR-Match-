// Resume health report, rule-based checks (feature pack §7, D-052). Pure functions.
// Advice is about the resume, never about the person: no tip ever refers to age, gender,
// religion, ethnicity, marital status, photo or nationality, except the safety tip that tells
// the candidate they can remove such details. Tips never invent experience or skills: missing
// skills are phrased "if you have used X, show it".
import { normalizeSkill } from "@/lib/matching/skills";

export const CATEGORIES = ["basics", "content", "skills", "readability", "safety"] as const;
export type TipCategory = (typeof CATEGORIES)[number];
export type Priority = "high" | "medium" | "low";
export interface Tip {
  category: TipCategory;
  priority: Priority;
  tip: string;
  source?: "rules" | "ai";
}

export const CATEGORY_LABEL: Record<TipCategory, string> = {
  basics: "Basics",
  content: "Content",
  skills: "Skills",
  readability: "Readability",
  safety: "Safety",
};

export interface ResumeFacts {
  /** the resume's own text if we could read the file, else "" (text checks are then skipped) */
  text: string;
  hasEmail: boolean;
  hasPhone: boolean;
  headline: string | null;
  summary: string | null;
  skills: string[];
  experiences: {
    title: string;
    company: string | null;
    start_date: string | null;
    end_date: string | null;
    is_current: boolean;
    description: string | null;
  }[];
  /** what the candidate wants to be checked for (a role title or a specific job) */
  target: { label: string; skills: string[] } | null;
}

const WEAK_OPENERS =
  /^(responsible for|duties (included|include)|worked on|helped (with|to)|tasks? (included|include)|in charge of)/i;
const ACTION_VERBS =
  /^(led|built|created|managed|launched|grew|increased|reduced|improved|designed|delivered|developed|ran|organised|organized|trained|negotiated|sold|wrote|planned|cut|saved|won|set up|introduced)\b/i;

const SAFETY_CHECKS: { re: RegExp; what: string }[] = [
  { re: /\b(date of birth|d\.?o\.?b\.?|born on|birth ?date)\b/i, what: "your date of birth" },
  { re: /\b(cnic|nic no|national id|id card (no|number)|\d{5}-\d{7}-\d)\b/i, what: "your national ID number" },
  { re: /\bmarital status\b|\b(married|unmarried|divorced|widowed)\b/i, what: "your marital status" },
  { re: /\breligion\b|\bsect\b/i, what: "your religion" },
  { re: /\bnationality\b|\bdomicile\b/i, what: "your nationality or domicile" },
  { re: /\bgender\b|\bsex\s*:/i, what: "your gender" },
  { re: /\b(father'?s name|husband'?s name|s\/o|d\/o|w\/o)\b/i, what: "family members' names" },
  { re: /\b(house|flat|plot)\s*(no\.?|#)\s*\w+|\bstreet\s*(no\.?|#)?\s*\d+/i, what: "your full home address" },
];

const monthsBetween = (a: string, b: string) => {
  const [ya, ma] = a.split("-").map(Number);
  const [yb, mb] = b.split("-").map(Number);
  return (yb - ya) * 12 + ((mb || 1) - (ma || 1));
};

export function ruleTips(f: ResumeFacts): Tip[] {
  const tips: Tip[] = [];
  const add = (category: TipCategory, priority: Priority, tip: string) =>
    tips.push({ category, priority, tip, source: "rules" });
  const words = f.text ? f.text.split(/\s+/).filter(Boolean).length : 0;

  // ---- Basics
  if (!f.hasEmail) add("basics", "high", "Add an email address near the top so employers can reach you.");
  if (!f.hasPhone) add("basics", "medium", "Add a phone number (with country code) next to your email.");
  const undated = f.experiences.filter((e) => !e.start_date).length;
  if (undated)
    add(
      "basics",
      "medium",
      `Add start and end dates (month and year) to ${undated === 1 ? "one of your jobs" : `${undated} of your jobs`}.`,
    );
  const dated = f.experiences
    .filter((e) => e.start_date)
    .map((e) => ({ s: e.start_date!.slice(0, 7), e: e.is_current ? null : (e.end_date ?? "").slice(0, 7) || null }))
    .sort((a, b) => a.s.localeCompare(b.s));
  for (let i = 1; i < dated.length; i++) {
    const prevEnd = dated[i - 1].e;
    if (prevEnd && monthsBetween(prevEnd, dated[i].s) > 6) {
      add(
        "basics",
        "low",
        "There's a gap of more than 6 months between two jobs. If you studied, freelanced or cared for family then, a one-line note helps.",
      );
      break;
    }
  }
  if (words && words < 150)
    add(
      "basics",
      "medium",
      "Your resume is very short. Add a line or two about what you did and achieved in each job.",
    );
  if (words > 1300)
    add(
      "basics",
      "medium",
      "Your resume looks longer than two pages. Keep the most recent and relevant jobs in detail and shorten older ones.",
    );

  // ---- Content
  if (!f.summary || f.summary.trim().length < 60)
    add(
      "content",
      "medium",
      "Add a 2–3 line summary at the top: who you are, your main skills, and the kind of role you want.",
    );
  const untitled = f.experiences.filter((e) => !e.title?.trim()).length;
  if (untitled) add("content", "high", "Give every job a clear job title.");
  const descs = f.experiences.map((e) => (e.description ?? "").trim()).filter(Boolean);
  if (f.experiences.length && descs.length < f.experiences.length)
    add("content", "medium", "Some jobs have no description. Add 2–4 bullet points about what you did there.");
  const lines = descs.flatMap((d) =>
    d
      .split(/\n|•|(?<=\.)\s+/)
      .map((l) => l.replace(/^[-*\s]+/, "").trim())
      .filter((l) => l.length > 3),
  );
  const weak = lines.filter((l) => WEAK_OPENERS.test(l)).length;
  const strong = lines.filter((l) => ACTION_VERBS.test(l)).length;
  if (lines.length >= 3 && (weak >= 2 || strong / lines.length < 0.2))
    add(
      "content",
      "medium",
      'Start bullet points with action verbs ("Led", "Built", "Reduced") instead of "Responsible for".',
    );
  if (descs.length && !descs.some((d) => /\d/.test(d)))
    add(
      "content",
      "high",
      "Show results with numbers where you can (for example: customers served per day, sales growth, team size, time saved).",
    );

  // ---- Skills
  const have = new Set(f.skills.map(normalizeSkill));
  if (f.skills.length < 5)
    add("skills", "medium", "List your key skills in a short Skills section (6–12 is a good range).");
  if (f.target) {
    const missing = [...new Set(f.target.skills.map(normalizeSkill))].filter(
      (s) =>
        s && ![...have].some((h) => h === s || (s.length >= 4 && h.length >= 4 && (h.includes(s) || s.includes(h)))),
    );
    if (missing.length)
      add(
        "skills",
        "high",
        `Jobs like ${f.target.label} often ask for: ${missing.slice(0, 6).join(", ")}. If you have used any of these, name them in your skills and show where you used them. Don't add skills you don't have.`,
      );
  }
  const allDesc = descs.join(" ").toLowerCase();
  const unbacked = f.skills.filter((s) => s.length >= 4 && allDesc && !allDesc.includes(s.toLowerCase())).slice(0, 4);
  if (descs.length && unbacked.length >= 3)
    add(
      "skills",
      "low",
      `Some skills aren't shown in your job descriptions (${unbacked.join(", ")}). Mention where you used them.`,
    );

  // ---- Readability
  if (descs.some((d) => d.length > 700 && !/\n|•|- /.test(d)))
    add("readability", "medium", "Break long paragraphs into short bullet points: one achievement per line.");
  if (f.text && /\b[A-Z]{4,}(\s+[A-Z]{4,}){5,}/.test(f.text))
    add(
      "readability",
      "low",
      "Avoid long stretches in CAPITAL LETTERS: they are harder to read. Use bold headings instead.",
    );

  // ---- Safety (only these tips may mention personal details, and only to suggest removing them)
  if (f.text) {
    const found = SAFETY_CHECKS.filter((c) => c.re.test(f.text)).map((c) => c.what);
    if (found.length)
      add(
        "safety",
        "medium",
        `Consider removing ${listText(found)}. Employers don't need ${found.length === 1 ? "it" : "these"} to judge your work, and leaving ${found.length === 1 ? "it" : "them"} out protects you from misuse and unfair treatment.`,
      );
  }
  return tips;
}

const WEIGHT: Record<Priority, number> = { high: 12, medium: 6, low: 3 };

/** 100 minus a penalty per tip (floor 20): a rough guide, not a grade of the person. */
export function healthScore(tips: Tip[]): number {
  return Math.max(20, 100 - tips.reduce((a, t) => a + WEIGHT[t.priority], 0));
}

/** Highest priority first, then by category order; drops near-duplicate tips. */
export function orderTips(tips: Tip[]): Tip[] {
  const rank: Record<Priority, number> = { high: 0, medium: 1, low: 2 };
  const seen = new Set<string>();
  return [...tips]
    .sort(
      (a, b) => rank[a.priority] - rank[b.priority] || CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category),
    )
    .filter((t) => {
      const k = t.tip
        .toLowerCase()
        .replace(/[^a-z]/g, "")
        .slice(0, 40);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
}

function listText(xs: string[]) {
  return xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}
