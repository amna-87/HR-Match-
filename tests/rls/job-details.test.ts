// Feature pack §3 (D-046): new optional job-detail columns and their checks.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, IDS, type TestDb } from "../helpers/db";

let db: TestDb;
beforeAll(async () => {
  db = await createTestDb("job_details");
});
afterAll(async () => db?.close());

const add = (cols: string, vals: string) =>
  db.as(IDS.rita)<{ id: string }>(
    `insert into jobs(company_id, title, status${cols}) values ($1, 'Accountant', 'published'${vals}) returning id`,
    [IDS.acme],
  );

describe("job details", () => {
  it("a recruiter can store the optional details; the public can read them", async () => {
    const r = await add(
      ", salary_min, salary_max, salary_currency, salary_period, experience_level, education, openings, apply_deadline",
      ", 80000, 100000, 'PKR', 'month', 'mid', 'BCom', 2, '2027-01-31'",
    );
    const pub = await db.anon<Record<string, unknown>>(
      "select salary_period, experience_level, education, openings, apply_deadline::text as d from jobs where id = $1",
      [r.rows[0].id],
    );
    expect(pub.rows[0]).toMatchObject({
      salary_period: "month",
      experience_level: "mid",
      education: "BCom",
      openings: 2,
      d: "2027-01-31",
    });
  });
  it("all details are optional", async () => {
    const r = await add("", "");
    expect(r.rows[0].id).toBeTruthy();
  });
  it("rejects values outside the allowed lists", async () => {
    await expect(add(", salary_period", ", 'week'")).rejects.toThrow(/check constraint/);
    await expect(add(", experience_level", ", 'guru'")).rejects.toThrow(/check constraint/);
    await expect(add(", openings", ", 0")).rejects.toThrow(/check constraint/);
  });
});
