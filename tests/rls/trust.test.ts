// Feature pack §2 (D-046/D-047): employer verification, reports and auto-hide, scam holds,
// default expiry and the 21-day still-hiring check.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, IDS, type TestDb } from "../helpers/db";

let db: TestDb;
beforeAll(async () => {
  db = await createTestDb("trust");
});
afterAll(async () => db?.close());

const h = (s: string) => s.padEnd(32, "0");
const report = (job: string, device: string, net: string, reason = "fake") =>
  db.service<{ r: { recorded: boolean; hidden: boolean } }>("select public.report_job($1, $2, null, $3, $4) as r", [
    job,
    reason,
    h(device),
    h(net),
  ]);
const anonSees = async (job: string) => (await db.anon("select id from jobs where id = $1", [job])).rows.length === 1;
const addJob = async (description: string, extra = "") =>
  (
    await db.as(IDS.rita)<{ id: string; hidden_reason: string | null; expires_at: string | null }>(
      `insert into jobs(company_id, title, description_summary, status${extra ? ", " + extra.split("=")[0] : ""})
       values ($1, 'Office Assistant', $2, 'published'${extra ? ", " + extra.split("=")[1] : ""})
       returning id, hidden_reason, expires_at`,
      [IDS.acme, description],
    )
  ).rows[0];

describe("employer verification", () => {
  it("a recruiter can't mark their own company verified", async () => {
    await expect(db.as(IDS.rita)("update companies set verified_at = now() where id = $1", [IDS.acme])).rejects.toThrow(
      /only Vouch can verify/,
    );
  });
  it("a confirmed work email on the company's own domain verifies it", async () => {
    await expect(db.as(IDS.gary)("select public.verify_company_by_domain($1) as ok", [IDS.acme])).rejects.toThrow(
      /not allowed/,
    );
    const r = await db.as(IDS.rita)<{ ok: boolean }>("select public.verify_company_by_domain($1) as ok", [IDS.acme]);
    expect(r.rows[0].ok).toBe(true);
    const c = await db.service<{ verified_via: string }>("select verified_via from companies where id = $1", [
      IDS.acme,
    ]);
    expect(c.rows[0].verified_via).toBe("domain");
  });
  it("free email providers never count; admins can verify by hand", async () => {
    const r = await db.service<{ a: boolean; b: boolean }>(
      "select public.is_free_mail_domain('gmail.com') as a, public.is_free_mail_domain('acme.example.test') as b",
    );
    expect(r.rows[0]).toEqual({ a: true, b: false });
    expect(
      (await db.service<{ d: string }>("select public.website_domain('https://www.Acme.co.uk/careers') as d")).rows[0]
        .d,
    ).toBe("acme.co.uk");
    await expect(
      db.as(IDS.rita)("select public.admin_set_company_verified($1, true, 'looks fine')", [IDS.globex]),
    ).rejects.toThrow(/not allowed/);
    await db.as(IDS.admin)("select public.admin_set_company_verified($1, true, 'checked registration')", [IDS.globex]);
    const c = await db.service<{ verified_via: string }>("select verified_via from companies where id = $1", [
      IDS.globex,
    ]);
    expect(c.rows[0].verified_via).toBe("admin");
  });
});

describe("reports and auto-hide", () => {
  let job: string;
  beforeAll(async () => {
    job = (await addJob("Answer calls and keep the office running.")).id;
  });
  it("visitors and users can't call report_job or read reports directly", async () => {
    await expect(db.anon("select public.report_job($1, 'fake', null, $2, $3)", [job, h("a"), h("b")])).rejects.toThrow(
      /permission denied/,
    );
    await report(job, "dev1", "net1");
    expect((await db.as(IDS.rita)("select * from job_reports")).rows).toHaveLength(0);
    expect((await db.anon("select * from job_reports")).rows).toHaveLength(0);
  });
  it("one person can't hide a job alone (same device, or many devices on one network)", async () => {
    await report(job, "dev1", "net1");
    await report(job, "dev2", "net1");
    await report(job, "dev3", "net1");
    expect(await anonSees(job)).toBe(true);
  });
  it("three different devices on three networks hide it; the poster still sees it", async () => {
    await report(job, "dev4", "net2");
    const r = await report(job, "dev5", "net3", "scam");
    expect(r.rows[0].r.hidden).toBe(true);
    expect(await anonSees(job)).toBe(false);
    const own = await db.as(IDS.rita)<{ hidden_reason: string }>("select hidden_reason from jobs where id = $1", [job]);
    expect(own.rows[0].hidden_reason).toBe("reports");
  });
  it("an admin restores it; old reports are dismissed and don't re-hide it", async () => {
    await expect(db.as(IDS.rita)("select public.admin_review_job($1, 'restore', 'fine')", [job])).rejects.toThrow(
      /not allowed/,
    );
    await db.as(IDS.admin)("select public.admin_review_job($1, 'restore', 'checked with employer')", [job]);
    expect(await anonSees(job)).toBe(true);
    await report(job, "dev6", "net4");
    expect(await anonSees(job)).toBe(true);
    const st = await db.service<{ status: string; n: number }>(
      "select status, count(*)::int as n from job_reports where job_id = $1 group by status order by status",
      [job],
    );
    expect(st.rows).toEqual([
      { status: "dismissed", n: 5 },
      { status: "open", n: 1 },
    ]);
  });
});

describe("scam screening", () => {
  it("jobs asking applicants to pay are held for review", async () => {
    const j = await addJob("Great role. A registration fee of Rs 2000 is required before the interview.");
    expect(j.hidden_reason).toBe("scam_check");
    expect(await anonSees(j.id)).toBe(false);
    await db.as(IDS.admin)("select public.admin_review_job($1, 'restore', 'fee wording is a refund note')", [j.id]);
    expect(await anonSees(j.id)).toBe(true);
    // other edits don't re-hide it; new payment wording does
    await db.as(IDS.rita)("update jobs set location = 'Lahore' where id = $1", [j.id]);
    expect(await anonSees(j.id)).toBe(true);
    await db.as(IDS.rita)("update jobs set description_summary = 'Send us money for your starter kit.' where id = $1", [
      j.id,
    ]);
    expect(await anonSees(j.id)).toBe(false);
  });
  it("ordinary jobs are not held", async () => {
    const j = await addJob("Paid monthly. Health insurance and training provided.");
    expect(j.hidden_reason).toBeNull();
  });
});

describe("expiry and still hiring", () => {
  it("employer jobs get the 30-day expiry when published", async () => {
    const j = await addJob("Front desk.");
    const days = (new Date(j.expires_at!).getTime() - Date.now()) / 86400_000;
    expect(days).toBeGreaterThan(29);
    expect(days).toBeLessThanOrEqual(30);
  });
  it("asks the poster after 21 days; yes extends, and only the poster can answer", async () => {
    const j = await addJob("Reception.");
    await db.service("update jobs set published_at = now() - interval '22 days' where id = $1", [j.id]);
    const due = await db.service<{ job_id: string; email: string }>("select * from public.still_hiring_due(100)");
    expect(due.rows.find((r) => r.job_id === j.id)?.email).toBe("rita@acme.example.test");
    await expect(db.service("select public.answer_still_hiring($1, $2, true)", [j.id, IDS.gary])).rejects.toThrow(
      /job not found/,
    );
    await db.service("select public.answer_still_hiring($1, $2, true)", [j.id, IDS.rita]);
    const after = await db.service<{ job_id: string }>("select * from public.still_hiring_due(100)");
    expect(after.rows.some((r) => r.job_id === j.id)).toBe(false);
    await db.service("select public.answer_still_hiring($1, $2, false)", [j.id, IDS.rita]);
    expect(await anonSees(j.id)).toBe(false);
  });
});
