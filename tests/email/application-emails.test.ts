// Feature pack §1/§9 (D-048): candidates get emails about their own applications at their account
// address only (never one parsed from a resume); suppression is respected; the 7-day nudge fires once.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, IDS, suggestAndNotify, type TestDb } from "../helpers/db";
import { ConsoleSender } from "@/lib/email/sender";
import { deliverApplicationUpdates, runRecruiterNudges } from "@/lib/applications/deliver";
import { contactHash } from "@/lib/outreach/message";

let db: TestDb;
let app: string;
beforeAll(async () => {
  db = await createTestDb("application_emails");
  const maya = await db.candidateId(IDS.maya);
  await db.root("update candidates set contact_email = 'from-resume@example.test' where id = $1", [maya]);
  const m = await suggestAndNotify(db, IDS.jobSocial, maya);
  app = (await db.as(IDS.maya)<{ r: { application_id: string } }>("select respond_to_match($1, 'approve') r", [m]))
    .rows[0].r.application_id;
});
afterAll(async () => db?.close());

describe("application emails", () => {
  it("sends 'received' then a status update, to the account email only, each once", async () => {
    const sender = new ConsoleSender(true);
    await deliverApplicationUpdates({ db: db.pool, sender });
    await db.as(IDS.rita)("update applications set stage = 'viewed' where id = $1", [app]);
    await db.as(IDS.rita)(
      "update applications set stage = 'rejected', closed_reason = 'position_filled' where id = $1",
      [app],
    );
    await deliverApplicationUpdates({ db: db.pool, sender });
    await deliverApplicationUpdates({ db: db.pool, sender });
    expect(sender.sent.map((e) => e.subject)).toEqual([
      "Application sent: Social Media Marketing Manager",
      "Update: Social Media Marketing Manager — Closed",
    ]);
    expect(sender.sent.every((e) => e.to === "maya@example.test")).toBe(true);
    expect(sender.sent[1].text).toContain("The position has been filled.");
    expect(sender.sent.some((e) => /from-resume/.test(e.to + e.text))).toBe(false);
  });
  it("respects the suppression list", async () => {
    await db.root("select public.suppress_contact_hash($1)", [contactHash("maya@example.test")]);
    await db.as(IDS.rita)("update applications set stage = 'interview' where id = $1", [app]);
    const sender = new ConsoleSender(true);
    await deliverApplicationUpdates({ db: db.pool, sender });
    expect(sender.sent).toHaveLength(0);
    const log = await db.root<{ status: string }>(
      "select status from email_log where template = 'application_status' order by sent_at desc limit 1",
    );
    expect(log.rows[0].status).toBe("suppressed");
  });
});

describe("recruiter nudges", () => {
  it("emails the poster once about applications left at received for a week", async () => {
    const jordan = await db.candidateId(IDS.jordan);
    const job = (
      await db.as(IDS.rita)<{ id: string }>(
        "insert into jobs(company_id, title, status) values ($1, 'Copywriter', 'published') returning id",
        [IDS.acme],
      )
    ).rows[0].id;
    const m = await suggestAndNotify(db, job, jordan);
    const a2 = (
      await db.as(IDS.jordan)<{ r: { application_id: string } }>("select respond_to_match($1, 'approve') r", [m])
    ).rows[0].r.application_id;
    await db.root("alter table applications disable trigger guard_applications_update");
    await db.root("update applications set applied_at = now() - interval '8 days' where id = $1", [a2]);
    await db.root("alter table applications enable trigger guard_applications_update");
    const sender = new ConsoleSender(true);
    const r = await runRecruiterNudges({ db: db.pool, sender });
    expect(r.applications).toBe(1);
    expect(sender.sent).toHaveLength(1);
    expect(sender.sent[0].to).toBe("rita@acme.example.test");
    expect(sender.sent[0].text).toContain("Copywriter: 1 waiting");
    await runRecruiterNudges({ db: db.pool, sender });
    expect(sender.sent).toHaveLength(1);
  });
});
