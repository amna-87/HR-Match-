// Feature pack §1 (D-048): candidates follow their applications; viewed is automatic; status changes
// are logged and only visible to the right people; nudges fire once; private marks stay private.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, IDS, suggestAndNotify, type TestDb } from "../helpers/db";

let db: TestDb;
let maya: string;
let app: string;
beforeAll(async () => {
  db = await createTestDb("app_tracking");
  maya = await db.candidateId(IDS.maya);
  const m = await suggestAndNotify(db, IDS.jobSocial, maya);
  const r = await db.as(IDS.maya)<{ r: { application_id: string } }>("select respond_to_match($1, 'approve') r", [m]);
  app = r.rows[0].r.application_id;
});
afterAll(async () => db?.close());

const timeline = (who: string) =>
  db.as(who)<{ application_id: string; stage: string }>("select * from public.my_application_timeline()");

describe("application tracking", () => {
  it("applying queues a 'received' email and starts the timeline", async () => {
    const t = await timeline(IDS.maya);
    expect(t.rows.map((r) => r.stage)).toEqual(["new"]);
    const q = await db.root<{ kind: string }>("select kind from application_updates where application_id = $1", [app]);
    expect(q.rows.map((r) => r.kind)).toEqual(["received"]);
  });
  it("opening it marks it viewed (once, only by the company); viewed isn't emailed", async () => {
    await expect(db.as(IDS.gary)("select public.mark_application_viewed($1)", [app])).rejects.toThrow(/not allowed/);
    await db.as(IDS.rita)("select public.mark_application_viewed($1)", [app]);
    await db.as(IDS.rita)("select public.mark_application_viewed($1)", [app]);
    expect((await timeline(IDS.maya)).rows.map((r) => r.stage)).toEqual(["new", "viewed"]);
    const q = await db.root("select 1 from application_updates where application_id = $1 and kind = 'status'", [app]);
    expect(q.rows).toHaveLength(0);
  });
  it("status changes are logged, emailed, and visible to that candidate only", async () => {
    await db.as(IDS.rita)("update applications set stage = 'shortlisted' where id = $1", [app]);
    await db.as(IDS.rita)(
      "update applications set stage = 'rejected', closed_reason = 'position_filled' where id = $1",
      [app],
    );
    expect((await timeline(IDS.maya)).rows.map((r) => r.stage)).toEqual(["new", "viewed", "shortlisted", "rejected"]);
    expect((await timeline(IDS.jordan)).rows).toHaveLength(0);
    const a = await db.as(IDS.maya)<{ closed_reason: string }>("select closed_reason from applications where id = $1", [
      app,
    ]);
    expect(a.rows[0].closed_reason).toBe("position_filled");
    const q = await db.root<{ stage: string }>(
      "select stage from application_updates where application_id = $1 and kind = 'status' order by created_at",
      [app],
    );
    expect(q.rows.map((r) => r.stage)).toEqual(["shortlisted", "rejected"]);
  });
  it("candidates can't change the stage; other companies can't see it", async () => {
    await db
      .as(IDS.maya)("update applications set stage = 'hired' where id = $1", [app])
      .catch(() => null);
    const a = await db.root<{ stage: string }>("select stage from applications where id = $1", [app]);
    expect(a.rows[0].stage).toBe("rejected");
    expect((await db.as(IDS.gary)("select * from applications where id = $1", [app])).rows).toHaveLength(0);
    expect((await db.as(IDS.gary)("select * from application_updates")).rows).toHaveLength(0);
  });
  it("the candidate's private 'mark as closed' is invisible to the company", async () => {
    await db.as(IDS.maya)("insert into application_candidate_marks(application_id, candidate_id) values ($1, $2)", [
      app,
      maya,
    ]);
    expect((await db.as(IDS.maya)("select * from application_candidate_marks")).rows).toHaveLength(1);
    expect((await db.as(IDS.rita)("select * from application_candidate_marks")).rows).toHaveLength(0);
    const jordan = await db.candidateId(IDS.jordan);
    await expect(
      db.as(IDS.jordan)("insert into application_candidate_marks(application_id, candidate_id) values ($1, $2)", [
        app,
        jordan,
      ]),
    ).rejects.toThrow(/row-level security/);
  });
  it("external applications are private to the candidate", async () => {
    await db.as(IDS.maya)("insert into external_applications(candidate_id, job_id) values ($1, $2)", [
      maya,
      IDS.jobSourced,
    ]);
    expect((await db.as(IDS.maya)("select * from external_applications")).rows).toHaveLength(1);
    expect((await db.as(IDS.rita)("select * from external_applications")).rows).toHaveLength(0);
    expect((await db.as(IDS.admin)("select * from external_applications")).rows).toHaveLength(0);
  });
});

describe("nudges and responsiveness", () => {
  it("an application left at received for 7 days needs a nudge, once", async () => {
    const jordan = await db.candidateId(IDS.jordan);
    const job = (
      await db.as(IDS.rita)<{ id: string }>(
        "insert into jobs(company_id, title, status) values ($1, 'Copywriter', 'published') returning id",
        [IDS.acme],
      )
    ).rows[0].id;
    const m = await suggestAndNotify(db, job, jordan);
    const r = await db.as(IDS.jordan)<{ r: { application_id: string } }>("select respond_to_match($1, 'approve') r", [
      m,
    ]);
    const a2 = r.rows[0].r.application_id;
    // applied_at is immutable for everyone; switch the guard off just to backdate the test row
    await db.root("alter table applications disable trigger guard_applications_update");
    await db.root("update applications set applied_at = now() - interval '8 days' where id = $1", [a2]);
    await db.root("alter table applications enable trigger guard_applications_update");
    const due = await db.service<{ application_id: string; email: string }>(
      "select * from public.applications_needing_nudge(100)",
    );
    expect(due.rows.find((x) => x.application_id === a2)?.email).toBe("rita@acme.example.test");
    await expect(db.as(IDS.rita)("select * from public.applications_needing_nudge(100)")).rejects.toThrow(
      /permission denied/,
    );
    await db.root("update applications set nudged_at = now() where id = $1", [a2]);
    const again = await db.service<{ application_id: string }>("select * from public.applications_needing_nudge(100)");
    expect(again.rows.some((x) => x.application_id === a2)).toBe(false);
  });
  it("response stats count answers within 14 days", async () => {
    const s = await db.anon<{ applications: number; responded: number }>(
      "select * from public.company_response_stats($1)",
      [IDS.acme],
    );
    // Maya's application was answered right away; Jordan's is 8 days old and unanswered (not counted yet)
    expect(s.rows[0]).toEqual({ applications: 1, responded: 1 });
  });
});
