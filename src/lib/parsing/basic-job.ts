// Offline job-post reader (used when AI parsing is unavailable). Built for the
// posts people share on WhatsApp, LinkedIn and by email: labelled fields
// ("📍 Location: Lahore"), sentences ("Acme is looking for a talented Business
// Developer to join our team in Lahore"), bullets, hashtags and emoji.
// The result is only a pre-fill: the recruiter reviews every field.
import type { ParsedJob } from "./schemas";
import { cleanParsedJob } from "./job";
import { SKILLS } from "./basic-resume";
import { SKILL_ALIASES, normalizeSkill } from "@/lib/matching/skills";
import { stripProtectedCharacteristics } from "@/lib/matching/sanitize";

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const URL_RE = /(?:https?:\/\/|www\.)[^\s<>()"']+/gi;
const PHONE = /\+?\d[\d\s().-]{6,}\d/g;
const HAS_EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const HAS_URL = /(?:https?:\/\/|www\.)\S+/i;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const FREE_MAIL = /^(gmail|yahoo|hotmail|outlook|live|icloud|aol|proton(mail)?|ymail|msn)\./i;

// Field labels people use, by field (order = preference)
const LABELS = {
  title:
    "job title|position title|position|designation|job role|role|title|vacancy|opening|post|hiring for|we are hiring for|we(?:'|’)?re hiring for|we(?:'|’)?re hiring|we are hiring|now hiring|urgent(?:ly)? hiring|hiring",
  company: "company name|company|organi[sz]ation|employer|client|hiring company|firm|brand",
  location: "job location|work location|location|city|based in|office location|office|place of work|venue|address",
  mode: "work mode|work type|workplace|work arrangement|job mode|mode",
  type: "job type|employment type|employment|type|contract type|timing|shift",
  experience: "experience required|required experience|experience|exp",
  salary: "salary range|salary|pay|compensation|package|stipend|remuneration|ctc",
  skills: "skills required|required skills|key skills|skills|tech stack|technologies|requirements",
  deadline: "deadline|last date|apply by|closing date",
} as const;
type LabelKey = keyof typeof LABELS;

const GENERIC_HEADER =
  /^(?:we(?:'|’)?re\s+hiring|we\s+are\s+hiring|now\s+hiring|urgent(?:ly)?\s+(?:hiring|required|requirement)|hiring(?:\s+alert)?|job\s+(?:alert|opening|opportunity|vacancy|post)s?|vacancy|vacancies|career\s+opportunit(?:y|ies)|opportunity|join\s+(?:our|the)\s+team|apply\s+now|immediate\s+joining)\b[\s!:.\-–]*/i;

/** Remove emoji, markdown emphasis and bullets so "📍 **Location:** Lahore" reads as "Location: Lahore". */
function tidy(line: string): string {
  return line
    .replace(/\p{Extended_Pictographic}|️|‍|[\u{1F1E6}-\u{1F1FF}]/gu, " ")
    .replace(/\*\*|__|[*_`]/g, "")
    .replace(/^[\s•·▪●○◦‣⁃\-–—>#=|]+/u, "")
    .replace(/^\d{1,2}[.)]\s+/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function labelled(lines: string[], key: LabelKey): { value: string; index: number } | null {
  const re = new RegExp(`^(?:${LABELS[key]})\\s*(?:\\([^)]*\\))?\\s*[:\\-–—=]\\s*(.+)$`, "i");
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(re);
    if (m && m[1].trim()) return { value: m[1].trim(), index: i };
  }
  return null;
}

const cleanTitle = (t: string) =>
  t
    .replace(GENERIC_HEADER, "")
    .replace(/^(?:subject|re|fwd?)\s*:\s*/i, "")
    .replace(GENERIC_HEADER, "")
    .replace(/^(?:a|an|the)\s+/i, "")
    .replace(/\s+(?:required|needed|wanted|vacancy|opening|position)\s*$/i, "")
    .replace(/\s*[|–—-]\s*(?:remote|hybrid|on-?site|full[- ]time|part[- ]time).*$/i, "")
    .replace(/\s*\((?:remote|hybrid|on-?site|full[- ]time|part[- ]time|urgent)[^)]*\)\s*$/i, "")
    .replace(/[!.:;,]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

function moneyToNumber(n: string): number | null {
  const m = n.replace(/,/g, "").match(/(\d+(?:\.\d+)?)\s*([kKmM]|lac|lakh|lacs|lakhs)?/);
  if (!m) return null;
  let v = Number(m[1]);
  const unit = (m[2] ?? "").toLowerCase();
  if (unit === "k") v *= 1_000;
  else if (unit === "m") v *= 1_000_000;
  else if (unit.startsWith("la")) v *= 100_000;
  return Number.isFinite(v) ? Math.round(v) : null;
}

const CURRENCIES: [RegExp, string][] = [
  [/\b(?:pkr|rs\.?|rupees?)\b/i, "PKR"],
  [/\binr\b|₹/i, "INR"],
  [/\busd\b|\$/i, "USD"],
  [/\beur\b|€/i, "EUR"],
  [/\bgbp\b|£/i, "GBP"],
  [/\baed\b|\bdirhams?\b/i, "AED"],
  [/\bsar\b|\briyals?\b/i, "SAR"],
  [/\bcad\b/i, "CAD"],
  [/\baud\b/i, "AUD"],
];

function salaryFrom(text: string) {
  if (!text) return { salary_min: null, salary_max: null, salary_currency: "" };
  const currency = CURRENCIES.find(([re]) => re.test(text))?.[1] ?? "";
  const nums = [...text.matchAll(/\d[\d,]*(?:\.\d+)?\s*(?:[kKmM]\b|lacs?\b|lakhs?\b)?/g)]
    .map((m) => moneyToNumber(m[0]))
    .filter((n): n is number => n != null && n >= 100);
  if (!nums.length) return { salary_min: null, salary_max: null, salary_currency: currency };
  return {
    salary_min: nums[0],
    salary_max: nums.length > 1 && nums[1] >= nums[0] ? nums[1] : null,
    salary_currency: currency,
  };
}

/** Pay period, only when the text says so (D-046: never assumed). */
export function salaryPeriodFrom(text: string): "hour" | "month" | "year" | null {
  if (/\b(?:per\s*hour|an\s*hour|hourly|\/\s*h(?:ou)?r)\b/i.test(text)) return "hour";
  if (/\b(?:per\s*month|a\s*month|monthly|\/\s*(?:month|mo)\b|p\.?\s*m\.?(?=\s|$|[,;)]))/i.test(text)) return "month";
  if (
    /\b(?:per\s*(?:annum|year)|a\s*year|annual(?:ly)?|yearly|\/\s*(?:year|yr)\b|p\.?\s*a\.?(?=\s|$|[,;)]))/i.test(text)
  )
    return "year";
  return null;
}

function experienceFrom(text: string): { min: number | null; max: number | null } {
  if (/\bfresh(?:ers?| graduates?)\b|\bno experience\b/i.test(text) && !/\d\s*(?:\+|years?|yrs)/i.test(text))
    return { min: 0, max: null };
  const m = text.match(/(\d{1,2})\s*(?:\+|plus)?\s*(?:(?:-|–|to)\s*(\d{1,2}))?\s*\+?\s*(?:years?|yrs?)\b/i);
  if (!m) return { min: null, max: null };
  const min = Number(m[1]);
  const max = m[2] ? Number(m[2]) : null;
  return { min, max: max != null && max >= min ? max : null };
}

/** Phone numbers with 9 to 15 digits that are not part of a salary, date or year range. */
function phonesIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(PHONE)) {
    const s = m[0].trim();
    const digits = s.replace(/\D/g, "");
    if (digits.length < 9 || digits.length > 15) continue;
    const before = text.slice(Math.max(0, (m.index ?? 0) - 12), m.index ?? 0);
    if (/(?:pkr|rs\.?|usd|\$|€|£|salary|aed|sar)\s*$/i.test(before)) continue;
    out.push(s);
  }
  return out;
}

function companyFromEmail(email: string): string {
  const domain = email.split("@")[1] ?? "";
  if (!domain || FREE_MAIL.test(domain)) return "";
  const name = domain.split(".").slice(-2, -1)[0] ?? "";
  return name.length > 1 ? name.charAt(0).toUpperCase() + name.slice(1) : "";
}

export function basicParseJob(text: string): ParsedJob {
  const raw = text.replace(/\r/g, "");
  const lines = raw.split("\n").map(tidy).filter(Boolean);
  const flat = lines.join("\n");
  const lower = ` ${flat.toLowerCase().replace(/\s+/g, " ")} `;

  // ---- contacts -----------------------------------------------------------
  const emails = [...new Set(flat.match(EMAIL) ?? [])];
  const urls = [...new Set((flat.match(URL_RE) ?? []).map((u) => u.replace(/[.,;:!)]+$/, "")))].map((u) =>
    u.startsWith("www.") ? `https://${u}` : u,
  );
  const withoutLinks = flat.replace(EMAIL, " ").replace(URL_RE, " ");
  const phones = phonesIn(withoutLinks);
  // prefer the contact mentioned next to "apply / send CV / WhatsApp / contact"
  const applyLine = lines.find((l) =>
    /\b(apply|send|share|email|mail|cv|resume|whats\s?app|contact|call|dm)\b/i.test(l),
  );
  const pick = (list: string[]) => list.find((x) => applyLine?.includes(x)) ?? list[0] ?? "";
  const email = pick(emails);
  const phone = pick(phones);
  const waLink = urls.find((u) => /wa\.me|whatsapp\.com/i.test(u));
  const url =
    urls.find((u) => !/wa\.me|whatsapp\.com|linkedin\.com\/(?:in|feed)|facebook\.com|instagram\.com/i.test(u)) ?? "";
  const mentionsWhatsapp = /whats\s?app|\bwa\b|wa\.me/i.test(raw);

  let apply_method: ParsedJob["apply_method"] = "unknown";
  let apply_target = "";
  if (email) [apply_method, apply_target] = ["email", email];
  else if (waLink) [apply_method, apply_target] = ["whatsapp", waLink.replace(/^https?:\/\/wa\.me\//i, "+")];
  else if (phone) [apply_method, apply_target] = [mentionsWhatsapp ? "whatsapp" : "phone", phone];
  else if (url) [apply_method, apply_target] = ["link", url];

  // ---- title --------------------------------------------------------------
  const used = new Set<number>();
  let title = "";
  const tl = labelled(lines, "title");
  if (tl) {
    title = cleanTitle(tl.value);
    used.add(tl.index);
  }
  if (!title) {
    const m = flat.match(
      /\b(?:looking for|seeking|hiring|searching for|in need of|require[sd]?|need)\s+(?:an?\s+|the\s+|\d+\s+)?(?:(?:talented|experienced|skilled|passionate|motivated|dedicated|dynamic|qualified|creative|energetic|enthusiastic|young|senior|junior|reliable|professional|hard-?working|result-?oriented|detail-?oriented)[,\s]+(?:and\s+)?)*([A-Z][\w/&+#.'()-]*(?:\s+[A-Za-z][\w/&+#.'()-]*){0,6}?)(?=\s+(?:to|who|with|for|in|at|that|based|on|-|–|,)\b|[.!,\n]|$)/,
    );
    if (m) title = cleanTitle(m[1]);
  }
  if (!title) {
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (l.length > 90 || /@|https?:|www\./i.test(l) || /:\s*\S/.test(l)) continue;
      const t = cleanTitle(l);
      if (t.length >= 3 && !/^#/.test(t) && !/\b(is|are|we|our|you|your)\b/i.test(t)) {
        title = t;
        used.add(i);
        break;
      }
    }
  }

  // ---- company ------------------------------------------------------------
  let company = labelled(lines, "company")?.value ?? "";
  if (!company)
    company =
      flat.match(
        /(?:^|\n|[.!]\s+)([A-Z][\w&.,'’ -]{1,50}?)\s+(?:is|are)\s+(?:hiring|looking|seeking|searching|recruiting|expanding|growing)\b/,
      )?.[1] ?? "";
  if (!company)
    company =
      flat.match(/\bjoin\s+(?:the\s+team\s+at\s+|us\s+at\s+)?([A-Z][\w&.'’-]+(?:\s+[A-Z][\w&.'’-]+){0,3})/)?.[1] ?? "";
  if (!company) company = title.match(/\s+(?:at|@)\s+([A-Z][\w&.'’ -]{1,60})$/)?.[1] ?? "";
  if (!company)
    company = flat.match(/\bat\s+([A-Z][\w&.'’-]+(?:\s+[A-Z][\w&.'’-]+){0,3})\s*(?:\(|,|\.|\n|$)/)?.[1] ?? "";
  if (!company && email) company = companyFromEmail(email);
  company = company
    .replace(/^(?:our|the)\s+/i, "")
    .replace(/[.,!]+$/, "")
    .trim();
  if (/^(?:we|our team|us|our|the team|you)$/i.test(company)) company = "";
  if (company && title.toLowerCase().endsWith(company.toLowerCase()))
    title = title.replace(new RegExp(`\\s+(?:at|@)\\s+${escape(company)}$`, "i"), "").trim();

  // ---- location, mode, type -----------------------------------------------
  let location = labelled(lines, "location")?.value ?? "";
  if (!location)
    location =
      flat.match(
        /\b(?:based in|located in|office in|team in|position in|job in|role in|opening in)\s+([A-Z][\w'-]+(?:[ ,]+[A-Z][\w'-]+){0,2})/,
      )?.[1] ?? "";
  const modeText =
    `${labelled(lines, "mode")?.value ?? ""} ${location} ${labelled(lines, "type")?.value ?? ""}`.toLowerCase();
  const modeOf = (s: string) =>
    /\bhybrid\b/.test(s)
      ? "hybrid"
      : /\bremote\b|work from home|\bwfh\b|anywhere/.test(s)
        ? "remote"
        : /\bon-?\s?site\b|in[- ]office|office based/.test(s)
          ? "onsite"
          : "";
  const work_mode = (modeOf(modeText) || modeOf(lower) || "onsite") as ParsedJob["work_mode"];
  location = location
    .replace(/\s*[(\[](?:[^)\]]*(?:remote|hybrid|on-?site|office)[^)\]]*)[)\]]/i, "")
    .replace(/\s*[|/,–-]\s*(?:remote|hybrid|on-?site)\b.*$/i, "")
    .replace(/[.!]+$/, "")
    .trim();
  if (/^(?:remote|anywhere|worldwide)$/i.test(location))
    location = location.charAt(0).toUpperCase() + location.slice(1);
  if (!location && work_mode === "remote") location = "Remote";

  const typeText = `${labelled(lines, "type")?.value ?? ""}`.toLowerCase();
  const typeOf = (s: string) =>
    /\binternship\b|\bintern\b/.test(s)
      ? "internship"
      : /\bpart[- ]?time\b/.test(s)
        ? "part_time"
        : /\bfreelanc/.test(s)
          ? "freelance"
          : /\btemporary\b|\btemp\b/.test(s)
            ? "temporary"
            : /\bcontract(?:ual)?\b/.test(s)
              ? "contract"
              : /\bfull[- ]?time\b|\bpermanent\b/.test(s)
                ? "full_time"
                : "";
  const employment_type = (typeOf(typeText) || typeOf(lower) || "full_time") as ParsedJob["employment_type"];

  // ---- experience & salary ------------------------------------------------
  const expField = labelled(lines, "experience")?.value ?? "";
  const exp = experienceFrom(expField);
  const { min, max } = exp.min != null ? exp : experienceFrom(flat);
  const salaryField = labelled(lines, "salary")?.value ?? "";
  const salaryMatch = salaryField
    ? null
    : flat.match(
        /(?:pkr|rs\.?|usd|\$|€|£|aed|sar|inr)\s*\d[\d,.]*\s*(?:[kKmM]\b)?(?:\s*(?:-|–|to)\s*(?:pkr|rs\.?|usd|\$|€|£)?\s*\d[\d,.]*\s*(?:[kKmM]\b)?)?/i,
      );
  const salary = salaryFrom(salaryField || (salaryMatch?.[0] ?? ""));
  // the words right after the amount ("… per month") give the period
  const salaryContext =
    salaryField ||
    (salaryMatch ? flat.slice(salaryMatch.index ?? 0, (salaryMatch.index ?? 0) + salaryMatch[0].length + 30) : "");

  // ---- skills -------------------------------------------------------------
  const skills = new Set<string>();
  for (const s of [...SKILLS, ...Object.keys(SKILL_ALIASES)])
    if (new RegExp(`(^|[^a-z0-9+#.])${escape(s)}($|[^a-z0-9+#])`).test(lower)) skills.add(normalizeSkill(s));
  const skillField = labelled(lines, "skills")?.value ?? "";
  for (const part of skillField.split(/[,;/|]|\band\b/)) {
    const sk = part
      .trim()
      .replace(
        /^(?:strong|excellent|good|solid|proven|basic|advanced|hands-on|working)\s+(?:knowledge of\s+|skills? in\s+|experience (?:in|with)\s+)?/i,
        "",
      )
      .replace(/\s+(?:skills?|knowledge|experience)$/i, "")
      .toLowerCase();
    if (sk.length > 1 && sk.split(/\s+/).length <= 3 && !/\d/.test(sk)) skills.add(normalizeSkill(sk));
  }

  // ---- summary: the descriptive lines, without labels, contacts or hashtags ----
  const labelLine = new RegExp(`^(?:${Object.values(LABELS).join("|")})\\s*(?:\\([^)]*\\))?\\s*[:\\-–—=]`, "i");
  const descriptive = lines.filter(
    (l, i) =>
      !used.has(i) &&
      !labelLine.test(l) &&
      !/^#\w/.test(l) &&
      !/^(?:subject|re|fwd?)\s*:/i.test(l) &&
      !/^(?:hi|hello|dear|greetings|hey)\b[^.]{0,30}[,!.]?$/i.test(l) &&
      !/^(?:regards|best regards|thanks|thank you|sincerely)\b/i.test(l) &&
      !GENERIC_HEADER.test(l.replace(/[!.\s]+$/, "") + " ") &&
      !(HAS_EMAIL.test(l) || HAS_URL.test(l)) &&
      !/\b(?:send|share|email|mail|forward)\b.*\b(?:cv|resume)\b|\bapply (?:now|here|at|via|on)\b|\bwhats\s?app\b|\bcontact\b|\bcall\b/i.test(
        l,
      ) &&
      l.replace(/[^a-z]/gi, "").length > 3,
  );
  const facts = [
    title && `${title}${company ? ` at ${company}` : ""}${location ? ` in ${location}` : ""}.`,
    min != null ? `Asks for ${min}${max ? `-${max}` : "+"} years of experience.` : "",
  ].filter(Boolean);
  let summary = descriptive
    .map((l) => (/[.!?:]$/.test(l) ? l : `${l}.`))
    .join(" ")
    .replace(/\s+/g, " ");
  if (summary.length < 120) summary = [facts.join(" "), summary].filter(Boolean).join(" ");
  summary = stripProtectedCharacteristics(summary.replace(PHONE, (s) => (s.replace(/\D/g, "").length >= 9 ? " " : s)))
    .replace(/\s+([.,])/g, "$1")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1400);

  return cleanParsedJob({
    title,
    company_name: company,
    description_summary: summary,
    required_skills: [...skills].slice(0, 12),
    nice_skills: [],
    required_certifications: [],
    domains: [],
    min_exp: min,
    max_exp: max,
    location,
    work_mode,
    employment_type,
    salary_min: salary.salary_min,
    salary_max: salary.salary_max,
    salary_currency: salary.salary_currency,
    salary_period: salary.salary_min != null ? salaryPeriodFrom(salaryContext) : null,
    apply_method,
    apply_target,
  } as ParsedJob);
}
