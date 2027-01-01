// D-056: a job-seeker account can also hire, and the two sides never meet.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, IDS, suggestAndNotify, type TestDb } from "../helpers/db";

let db: TestDb;
let maya: string;
let priya: string;
let mayaApp: string;

beforeAll(async () => {
  db = await createTestDb("hiring_dual");
  maya = await db.candidateId(IDS.maya);
  priya = await db.candidateId(IDS.priya);
  // Maya has an application at Acme (jobSocial), with internal feedback written about her.
  const m = await suggestAndNotify(db, IDS.jobSocial, maya);
  const r = await db.as(IDS.maya)<{ r: { application_id: string } }>("select respond_to_match($1, 'approve') r", [m]);
  mayaApp = r.rows[0].r.application_id;
  await db.as(IDS.rita)(
    "insert into interview_feedback(application_id, outcome, growth_areas, private_note) values ($1, 'not_a_fit', '{sql}', 'internal')",
    [mayaApp],
  );
});
afterAll(async () => db?.close());

describe("turning hiring on", () => {
  it("a job seeker can't hire until they turn it on, and can't set the flag directly", async () => {
    await expect(db.as(IDS.priya)("select create_workspace('company', 'Priya Studio')")).rejects.toThrow(
      /only recruiters/,
    );
    await expect(
      db.as(IDS.priya)("update users set hiring_enabled_at = now() where id = $1", [IDS.priya]),
    ).rejects.toThrow(/protected user fields/);
  });

  it("enable_hiring turns it on once, is audited, and lets them create a workspace", async () => {
    await db.as(IDS.priya)("select enable_hiring()");
    await db.as(IDS.priya)("select enable_hiring()"); // idempotent
    const u = await db.root<{ role: string; on: boolean }>(
      "select role, hiring_enabled_at is not null as on from users where id = $1",
      [IDS.priya],
    );
    expect(u.rows[0]).toEqual({ role: "candidate", on: true });
    const audit = await db.root("select 1 from audit_log where action = 'user.hiring_enabled' and entity_id = $1", [
      IDS.priya,
    ]);
    expect(audit.rows).toHaveLength(1);
    const ws = await db.as(IDS.priya)<{ id: string }>("select create_workspace('company', 'Priya Studio') id");
    expect(ws.rows[0].id).toBeTruthy();
    // still a job seeker: her own profile is untouched
    expect((await db.as(IDS.priya)("select id from candidates where user_id = $1", [IDS.priya])).rows).toHaveLength(1);
  });

  it("recruiter accounts don't need it", async () => {
    await expect(db.as(IDS.rita)("select enable_hiring()")).rejects.toThrow(/already hire/);
    await expect(db.anon("select enable_hiring()")).rejects.toThrow(/permission denied/);
    await expect(db.as(IDS.priya)("select can_hire($1)", [IDS.priya])).rejects.toThrow(/permission denied/);
  });
});

describe("the two sides never meet", () => {
  it("nobody is matched to a job at a company they hire for", async () => {
    const before = await db.root<{ ok: boolean }>(
      "select candidate_passes_hard_filters(j, c) ok from jobs j, candidates c where j.id = $1 and c.id = $2",
      [IDS.jobSocial, priya],
    );
    await db.root("insert into company_members(company_id, user_id, role) values ($1, $2, 'recruiter')", [
      IDS.acme,
      IDS.priya,
    ]);
    const after = await db.root<{ ok: boolean }>(
      "select candidate_passes_hard_filters(j, c) ok from jobs j, candidates c where j.id = $1 and c.id = $2",
      [IDS.jobSocial, priya],
    );
    expect(after.rows[0].ok).toBe(false);
    expect(before.rows[0].ok).toBe(true); // she passed every other filter; membership alone excludes her
  });

  it("nobody can apply to a job at a company they hire for, whatever the path", async () => {
    await expect(
      db.root("insert into applications(job_id, candidate_id, consent_event_id) values ($1, $2, gen_random_uuid())", [
        IDS.jobSocial,
        priya,
      ]),
    ).rejects.toThrow(/company you hire for/);
  });

  it("nobody joins a hiring team while they have an application there", async () => {
    await db.as(IDS.maya)("select enable_hiring()");
    const inv = await db.as(IDS.rita)<{ id: string }>("select invite_recruiter($1, 'maya@example.test') id", [
      IDS.acme,
    ]);
    await expect(db.as(IDS.maya)("select accept_invitation($1)", [inv.rows[0].id])).rejects.toThrow(
      /application with this company/,
    );
    await expect(db.as(IDS.rita)("select add_company_member($1, 'maya@example.test')", [IDS.acme])).rejects.toThrow(
      /application with this company/,
    );
  });

  it("nobody reads interview feedback written about themselves, even as a member", async () => {
    // force the worst case: Maya ends up in Acme anyway (e.g. added by the backend)
    await db.root("insert into company_members(company_id, user_id, role) values ($1, $2, 'recruiter')", [
      IDS.acme,
      IDS.maya,
    ]);
    expect(
      (await db.as(IDS.rita)("select id from interview_feedback where application_id = $1", [mayaApp])).rows,
    ).toHaveLength(1);
    expect(
      (await db.as(IDS.maya)("select id from interview_feedback where application_id = $1", [mayaApp])).rows,
    ).toHaveLength(0);
  });
});
