// Feature pack §5 (D-050): shared jobs. First 3 per submitter wait for review, later ones publish;
// duplicates are caught; scam text is held; the submitter's contact stays with admins; rule 4 labels.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, IDS, type TestDb } from "../helpers/db";
import { parseSourcedForm } from "@/lib/jobs/sourced";
import { submitCommunityJob, type SubmitterMeta } from "@/lib/jobs/community";
import { trustBadge } from "@/lib/jobs/source-rules";

let db: TestDb;
beforeAll(async () => {
  db = await createTestDb("job_submissions");
});
afterAll(async () => db?.close());

function form(title: string, extra: Record<string, string> = {}) {
  const fd = new FormData();
  const fields: Record<string, string> = {
    title,
    description_summary: "Help customers in our shop, keep shelves tidy and handle the till.",
    location: "Lahore, Pakistan",
    apply_method: "whatsapp",
    apply_target: "+92 300 1234567",
    source_company_name: "",
    ...extra,
  };
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  const p = parseSourcedForm(fd);
  if (!p.ok) throw new Error(p.state.error);
  return p.job;
}
const meta = (hash: string, over: Partial<SubmitterMeta> = {}): SubmitterMeta => ({
  relationship: "sharing",
  submitterHash: hash,
  userId: null,
  contact: "sharer@example.test",
  ipHash: "ip".repeat(10),
  notDuplicate: false,
  ...over,
});

describe("community submissions", () => {
  const H = "a".repeat(32);
  const ids: { jobId: string; submissionId: string }[] = [];
  it("the first 3 from a submitter wait for review as drafts", async () => {
    for (const t of ["Shop Assistant", "Delivery Rider", "Office Receptionist"]) {
      const r = await submitCommunityJob(db.pool, form(t, { location: `${t} town` }), meta(H));
      expect(r.kind).toBe("pending");
      if (r.kind !== "duplicate") ids.push(r);
    }
    const jobs = await db.root<{ status: string; origin: string; source_type: string; visibility: string }>(
      "select status::text, origin, source_type::text, visibility from jobs where id = any($1::uuid[])",
      [ids.map((i) => i.jobId)],
    );
    expect(
      jobs.rows.every((j) => j.status === "draft" && j.origin === "community" && j.source_type === "sourced"),
    ).toBe(true);
    // not on the public board yet
    const anon = await db.anon<{ id: string }>("select id from jobs where id = any($1::uuid[])", [
      ids.map((i) => i.jobId),
    ]);
    expect(anon.rows).toHaveLength(0);
  });
  it("only admins can approve; approval publishes with the community label", async () => {
    await expect(
      db.as(IDS.rita)("select admin_review_submission($1, true, null)", [ids[0].submissionId]),
    ).rejects.toThrow(/not allowed/);
    for (const i of ids) await db.as(IDS.admin)("select admin_review_submission($1, true, 'ok')", [i.submissionId]);
    const j = await db.anon<{ origin: string; source_type: string }>(
      "select origin, source_type from jobs where id = $1",
      [ids[0].jobId],
    );
    expect(j.rows).toHaveLength(1);
    expect(trustBadge({ ...j.rows[0], company_verified: false } as never)).toBe("community");
  });
  it("after 3 approved jobs, the next one publishes at once", async () => {
    const r = await submitCommunityJob(db.pool, form("Warehouse Packer", { location: "Karachi" }), meta(H));
    expect(r.kind).toBe("published");
  });
  it("a likely duplicate is shown first; if the submitter insists it goes to review, even when trusted", async () => {
    const d = await submitCommunityJob(db.pool, form("Warehouse Packer", { location: "Karachi" }), meta(H));
    expect(d.kind).toBe("duplicate");
    const again = await submitCommunityJob(
      db.pool,
      form("Warehouse Packer", { location: "Karachi" }),
      meta(H, { notDuplicate: true }),
    );
    expect(again.kind).toBe("pending");
    const s = await db.root<{ possible_duplicate_of: string | null }>(
      "select possible_duplicate_of from job_submissions where id = $1",
      [(again as { submissionId: string }).submissionId],
    );
    expect(s.rows[0].possible_duplicate_of).not.toBeNull();
  });
  it("a job that asks for a fee is held even from a trusted submitter", async () => {
    const r = await submitCommunityJob(
      db.pool,
      form("Data Entry Clerk", {
        description_summary: "Pay a registration fee of Rs 2000 to apply.",
        location: "Multan",
      }),
      meta(H),
    );
    expect(r.kind).toBe("published");
    expect((r as { held: boolean }).held).toBe(true);
    const anon = await db.anon("select id from jobs where id = $1", [(r as { jobId: string }).jobId]);
    expect(anon.rows).toHaveLength(0);
  });
  it("the submitter's contact is readable by admins only, never other people or anon", async () => {
    await expect(db.as(IDS.admin)("select submitter_contact from job_submissions limit 1")).rejects.toThrow(
      /permission denied/,
    ); // even admins read it through trusted server code only
    expect((await db.as(IDS.rita)("select id from job_submissions")).rows).toHaveLength(0);
    await expect(db.anon("select id from job_submissions")).rejects.toThrow(/permission denied/);
    expect((await db.as(IDS.admin)("select id from job_submissions")).rows.length).toBeGreaterThan(0);
  });
  it("a signed-in submitter sees their own submissions (without the contact)", async () => {
    const r = await submitCommunityJob(
      db.pool,
      form("Barber", { location: "Quetta" }),
      meta("b".repeat(32), { userId: IDS.maya }),
    );
    const own = await db.as(IDS.maya)<{ id: string }>("select id, status from job_submissions");
    expect(own.rows.map((x) => x.id)).toEqual([(r as { submissionId: string }).submissionId]);
  });
  it("withdrawing removes the job; the functions are server-only", async () => {
    await expect(db.anon("select withdraw_submission($1)", [ids[1].submissionId])).rejects.toThrow(/permission denied/);
    await expect(db.anon("select submitter_published_count($1)", [H])).rejects.toThrow(/permission denied/);
    await db.root("select withdraw_submission($1)", [ids[1].submissionId]);
    const j = await db.root<{ status: string }>("select status::text from jobs where id = $1", [ids[1].jobId]);
    expect(j.rows[0].status).toBe("removed");
  });
});
