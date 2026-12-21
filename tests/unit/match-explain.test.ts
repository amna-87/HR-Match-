// Feature pack §6 (D-051): the explanation names matched and missing key skills, says how the
// score was made, and only uses skills and experience.
import { describe, expect, it } from "vitest";
import { jobFit } from "@/lib/matching/explain";

const job = {
  required_skills: ["Meta Ads", "Copywriting", "SEO", "Analytics", "Canva", "Email marketing"],
  nice_skills: ["TikTok"],
  min_exp: 2,
  max_exp: null,
};
const skills = ["meta ads", "seo", "google analytics", "canva"].map((skill) => ({ skill, source: "parsed" }));

describe("jobFit", () => {
  it("says how many key skills match and which are missing, in the job's own words", () => {
    const f = jobFit({ job, skills, experienceYears: 3 })!;
    expect(f.matched).toEqual(["Meta Ads", "SEO", "Analytics", "Canva"]);
    expect(f.missing).toEqual(["Copywriting", "Email marketing"]);
    expect(f.summary).toBe(
      "You match 4 of 6 key skills. Missing: Copywriting, Email marketing. Your experience meets the 2+ years asked for.",
    );
    expect(f.fromEngine).toBe(false);
    expect(f.score).toBeGreaterThan(50);
    expect(f.score).toBeLessThan(100);
  });
  it("uses the engine's score when there is one", () => {
    expect(jobFit({ job, skills, experienceYears: 3, engineScore: 71.4 })).toMatchObject({
      score: 71,
      fromEngine: true,
    });
  });
  it("mentions missing years plainly", () => {
    expect(jobFit({ job, skills, experienceYears: 0.5 })!.summary).toContain(
      "The job asks for 2+ years; your profile shows 0.5.",
    );
  });
  it("falls back to nice-to-have skills, and returns nothing when there is nothing to compare", () => {
    expect(
      jobFit({
        job: { required_skills: [], nice_skills: ["Excel"], min_exp: null, max_exp: null },
        skills,
        experienceYears: 1,
      })!.summary,
    ).toBe("You match 0 of 1 key skills. Missing: Excel.");
    expect(
      jobFit({
        job: { required_skills: [], nice_skills: [], min_exp: null, max_exp: null },
        skills,
        experienceYears: 1,
      }),
    ).toBeNull();
  });
});
