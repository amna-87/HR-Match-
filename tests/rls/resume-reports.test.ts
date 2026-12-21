// Feature pack §7 (D-052): reports are private to the candidate (no recruiter, company or admin
// access), the monthly limit holds in the database, and building one needs no AI key.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, IDS, type TestDb } from "../helpers/db";
import { buildReport, loadResumeFacts } from "@/lib/resume-health/report";

let db: TestDb;
let maya: string;
beforeAll(async () => {
  db = await createTestDb("resume_reports");
  maya = await db.candidateId(IDS.maya);
  await db.root(
    `insert into resumes(candidate_id, storage_path, original_filename, mime_type, size_bytes, parse_status)
     values ($1, $2, 'cv.pdf', 'application/pdf', 1000, 'succeeded')`,
    [maya, `${IDS.maya}/cv.pdf`],
  );
});
afterAll(async () => db?.close());

const save = (n = 3) =>
  db.pool.query<{ id: string }>("select save_resume_report($1, $2, null, null, 80, '[]'::jsonb, false, $3) as id", [
    IDS.maya,
    maya,
    n,
  ]);

describe("resume reports", () => {
  it("builds a report from the profile without the file or an AI key", async () => {
    const loaded = await loadResumeFacts(db.pool, IDS.maya, { role: "Marketing Manager" });
    expect(loaded).not.toBeNull();
    const r = await buildReport(loaded!.facts);
    expect(r.aiUsed).toBe(false);
    expect(r.score).toBeGreaterThanOrEqual(20);
    expect(r.score).toBeLessThanOrEqual(100);
  });
  it("candidates without a parsed resume get nothing", async () => {
    expect(await loadResumeFacts(db.pool, IDS.jordan, {})).toBeNull();
  });
  it("enforces the monthly limit in the database", async () => {
    await save();
    await save();
    await save();
    await expect(save()).rejects.toThrow(/monthly limit reached/);
  });
  it("only the candidate can read or delete their reports", async () => {
    expect((await db.as(IDS.maya)("select id from resume_reports")).rows).toHaveLength(3);
    expect((await db.as(IDS.rita)("select id from resume_reports")).rows).toHaveLength(0);
    expect((await db.as(IDS.admin)("select id from resume_reports")).rows).toHaveLength(0);
    await expect(db.anon("select id from resume_reports")).rejects.toThrow(/permission denied/);
    await expect(
      db.as(IDS.maya)("insert into resume_reports(user_id, candidate_id, score) values ($1, $2, 99)", [IDS.maya, maya]),
    ).rejects.toThrow(/permission denied/);
    await expect(
      db.as(IDS.maya)("select save_resume_report($1, $2, null, null, 99, '[]', false, 99)", [IDS.maya, maya]),
    ).rejects.toThrow(/permission denied/);
    await db.as(IDS.rita)("delete from resume_reports");
    expect((await db.as(IDS.maya)("select id from resume_reports")).rows).toHaveLength(3);
    await db.as(IDS.maya)("delete from resume_reports");
    expect((await db.as(IDS.maya)("select id from resume_reports")).rows).toHaveLength(0);
  });
});
