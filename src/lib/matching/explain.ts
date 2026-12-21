// "How well do I fit this job?" for a signed-in candidate on a job page (feature pack §6, D-051).
// Skills and years of experience only: never protected characteristics (rule 5). The score is
// the matching engine's own when it already ranked this pair, otherwise a skills-and-experience
// estimate. Either way the page calls it an estimate.
import { MATCH_EXPLAIN_CONFIG } from "./config";
import { experienceFit } from "./scoring";
import { normalizeSkill, skillOverlap } from "./skills";

export interface FitInput {
  job: { required_skills: string[]; nice_skills: string[]; min_exp: number | null; max_exp: number | null };
  skills: { skill: string; source: string }[];
  experienceYears: number;
  /** the engine's score for this candidate and job, when there is one */
  engineScore?: number | null;
}

export interface JobFit {
  score: number;
  fromEngine: boolean;
  keySkills: number;
  matched: string[];
  missing: string[];
  summary: string;
}

export function jobFit(i: FitInput): JobFit | null {
  const cfg = MATCH_EXPLAIN_CONFIG;
  // key skills: the required ones, or the nice-to-haves when a job lists no required skills
  const key = (i.job.required_skills.length ? i.job.required_skills : i.job.nice_skills).slice(0, cfg.maxKeySkills);
  const o = skillOverlap(
    key,
    [],
    i.skills.map((s) => ({ skill: s.skill, verified: s.source === "verified", weight: 1 })),
    1,
  );
  // show skills as the job wrote them
  const label = new Map(key.map((k) => [normalizeSkill(k), k]));
  const shown = (xs: string[]) => xs.map((x) => label.get(x) ?? x);
  const exp = experienceFit(i.experienceYears, i.job.min_exp, i.job.max_exp);
  const estimate = key.length
    ? Math.round(100 * (cfg.skillsWeight * o.requiredScore + (1 - cfg.skillsWeight) * exp))
    : Math.round(100 * exp);
  const fromEngine = i.engineScore != null;
  const score = Math.max(0, Math.min(100, Math.round(fromEngine ? Number(i.engineScore) : estimate)));
  if (!key.length && !i.job.min_exp) return null; // nothing concrete to compare against
  const parts: string[] = [];
  if (key.length) parts.push(`You match ${o.requiredMatched.length} of ${key.length} key skills.`);
  if (o.requiredMissing.length)
    parts.push(`Missing: ${shown(o.requiredMissing).slice(0, cfg.maxMissingShown).join(", ")}.`);
  if (i.job.min_exp)
    parts.push(
      i.experienceYears >= i.job.min_exp
        ? `Your experience meets the ${i.job.min_exp}+ years asked for.`
        : `The job asks for ${i.job.min_exp}+ years; your profile shows ${Math.round(i.experienceYears * 10) / 10}.`,
    );
  return {
    score,
    fromEngine,
    keySkills: key.length,
    matched: shown(o.requiredMatched),
    missing: shown(o.requiredMissing),
    summary: parts.join(" "),
  };
}
