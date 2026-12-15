// Feature pack §3 (D-046): salary shown exactly as given; empty fields read "Not stated".
import { describe, expect, it } from "vitest";
import { formatSalary, jobDetailRows, NOT_STATED } from "../../src/lib/jobs/details";
import { JobFormSchema } from "../../src/lib/job-schema";
import { basicParseJob, salaryPeriodFrom } from "../../src/lib/parsing/basic-job";

const none = { salary_min: null, salary_max: null, salary_currency: null };

describe("formatSalary", () => {
  it("shows the range, currency and period exactly as given", () => {
    expect(
      formatSalary({ salary_min: 80000, salary_max: 100000, salary_currency: "PKR", salary_period: "month" }),
    ).toBe("PKR 80,000–100,000 per month");
    expect(formatSalary({ ...none, salary_min: 50000, salary_currency: "EUR" })).toBe("From EUR 50,000");
    expect(formatSalary({ ...none, salary_max: 30, salary_currency: "USD", salary_period: "hour" })).toBe(
      "Up to USD 30 per hour",
    );
    expect(formatSalary({ ...none, salary_min: 1200, salary_max: 1200 })).toBe("1,200");
  });
  it("returns null when no salary was given (never estimated)", () => {
    expect(formatSalary(none)).toBeNull();
    expect(formatSalary({ ...none, salary_currency: "PKR", salary_period: "month" })).toBeNull();
  });
});

describe("jobDetailRows", () => {
  it("always shows every row; empty ones read Not stated", () => {
    const rows = jobDetailRows(none);
    expect(rows.map((r) => r.label)).toEqual(["Salary", "Experience", "Education", "Openings", "Apply by"]);
    expect(rows.every((r) => r.value === NOT_STATED && !r.stated)).toBe(true);
  });
  it("fills stated values", () => {
    const rows = jobDetailRows({
      ...none,
      experience_level: "senior",
      min_exp: 5,
      education: "Bachelor's in Accounting",
      openings: 3,
      apply_deadline: "2027-01-31",
    });
    expect(Object.fromEntries(rows.map((r) => [r.key, r.value]))).toMatchObject({
      salary: NOT_STATED,
      experience: "Senior · 5+ years",
      education: "Bachelor's in Accounting",
      openings: "3",
      deadline: "31 Jan 2027",
    });
  });
});

describe("job form details", () => {
  const base = {
    title: "Accountant",
    description_summary: "",
    required_skills: [],
    nice_skills: [],
    required_certifications: [],
    domains: [],
    min_exp: null,
    max_exp: null,
    location: "",
    work_mode: "onsite",
    employment_type: "full_time",
    salary_min: null,
    salary_max: null,
    salary_currency: "",
    expires_at: "",
    source_name: "",
    source_url: "",
    source_company_name: "",
    apply_target: "",
    apply_instructions: "",
    salary_period: "",
    experience_level: "",
    education: "",
    openings: "",
    apply_deadline: "",
  };
  it("accepts valid values and drops unknown ones to null", () => {
    const ok = JobFormSchema.parse({
      ...base,
      salary_period: "month",
      experience_level: "mid",
      education: "  BCom ",
      openings: "2",
      apply_deadline: "2027-02-01",
    });
    expect(ok).toMatchObject({ salary_period: "month", experience_level: "mid", education: "BCom", openings: 2 });
    const odd = JobFormSchema.parse({
      ...base,
      salary_period: "week",
      experience_level: "guru",
      apply_deadline: "soon",
    });
    expect(odd).toMatchObject({ salary_period: null, experience_level: null, apply_deadline: null, openings: null });
  });
  it("blank details parse to null", () => {
    expect(JobFormSchema.parse(base)).toMatchObject({
      salary_period: null,
      experience_level: null,
      education: null,
      openings: null,
      apply_deadline: null,
    });
  });
  it("rejects silly openings", () => {
    expect(JobFormSchema.safeParse({ ...base, openings: "0" }).success).toBe(false);
    expect(JobFormSchema.safeParse({ ...base, openings: "2.5" }).success).toBe(false);
  });
});

describe("salary period from pasted text", () => {
  it("only when stated", () => {
    expect(salaryPeriodFrom("PKR 80,000 per month")).toBe("month");
    expect(salaryPeriodFrom("Rs 90k monthly")).toBe("month");
    expect(salaryPeriodFrom("EUR 60,000 per annum")).toBe("year");
    expect(salaryPeriodFrom("$25/hr")).toBe("hour");
    expect(salaryPeriodFrom("PKR 80,000 - 100,000")).toBeNull();
  });
  it("the paste reader fills it in", () => {
    const p = basicParseJob("Accountant\nLahore\nSalary: PKR 80,000 - 100,000 per month\nApply: jobs@acme.test");
    expect(p).toMatchObject({ salary_min: 80000, salary_max: 100000, salary_period: "month" });
    const q = basicParseJob("Accountant\nLahore\nSalary: PKR 80,000 - 100,000\nApply: jobs@acme.test");
    expect(q.salary_period).toBeNull();
  });
});
