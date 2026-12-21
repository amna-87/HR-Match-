// Feature pack §9 and §2 (D-046/D-047): logged sends respect suppression; still-hiring asks once.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, IDS, type TestDb } from "../helpers/db";
import { ConsoleSender } from "@/lib/email/sender";
import { composeEmail, stillHiringEmail } from "@/lib/email/messages";
import { optOutUrls, sendLogged } from "@/lib/email/send";
import { runStillHiring } from "@/lib/jobs/still-hiring";
import { verifyToken } from "@/lib/consent/tokens";
import { contactHash } from "@/lib/outreach/message";

let db: TestDb;
beforeAll(async () => {
  db = await createTestDb("feature_emails");
});
afterAll(async () => db?.close());

describe("composeEmail", () => {
  it("escapes content, names the sender and reason, and has a plain-text version", () => {
    const e = composeEmail({
      subject: "Hi",
      heading: "<b>Job</b>",
      paragraphs: ["Tom & Jerry"],
      buttons: [{ label: "Open", href: "https://x.test/a?b=1&c=2" }],
      reason: "you posted a job",
      optOutUrl: "https://x.test/stop",
    });
    expect(e.html).toContain("&lt;b&gt;Job&lt;/b&gt;");
    expect(e.html).toContain("Tom &amp; Jerry");
    expect(e.html).toContain("Stop these emails");
    expect(e.text).toContain("Open: https://x.test/a?b=1&c=2");
    expect(e.text).toContain("You're getting this because you posted a job.");
    expect(e.text).toContain("Sent by Vouch.");
  });
  it("essential emails have no stop link", () => {
    const e = composeEmail({ subject: "s", heading: "h", paragraphs: [], reason: "you asked to reset your password" });
    expect(e.html).not.toContain("Stop these emails");
  });
});

describe("sendLogged", () => {
  it("sends, logs only a hash, and respects the suppression list unless essential", async () => {
    const sender = new ConsoleSender(true);
    const email = stillHiringEmail("Accountant", "https://x.test/a", "https://x.test/stop");
    expect(await sendLogged(db.pool, sender, { template: "still_hiring", to: "a@example.test", email })).toBe(
      "skipped",
    );
    const stop = optOutUrls("a@example.test");
    const token = decodeURIComponent(stop.page.split("/").pop()!);
    const v = verifyToken(token, ["email_opt_out"]);
    expect(v.ok && v.payload.s).toBe(contactHash("a@example.test"));
    await db.root("select public.suppress_contact_hash($1)", [contactHash("a@example.test")]);
    expect(await sendLogged(db.pool, sender, { template: "still_hiring", to: "A@example.test", email })).toBe(
      "suppressed",
    );
    expect(
      await sendLogged(db.pool, sender, { template: "still_hiring", to: "a@example.test", email, essential: true }),
    ).toBe("skipped");
    expect(sender.sent).toHaveLength(2);
    const log = await db.root<{ to_hash: string; status: string }>(
      "select to_hash, status from email_log order by sent_at",
    );
    expect(log.rows.map((r) => r.status)).toEqual(["skipped", "suppressed", "skipped"]);
    expect(log.rows.every((r) => r.to_hash === contactHash("a@example.test"))).toBe(true);
    expect((await db.as(IDS.rita)("select * from email_log")).rows).toHaveLength(0);
  });
});

describe("still hiring", () => {
  it("asks the poster once, 21 days after posting", async () => {
    const job = (
      await db.as(IDS.rita)<{ id: string }>(
        "insert into jobs(company_id, title, status) values ($1, 'Receptionist', 'published') returning id",
        [IDS.acme],
      )
    ).rows[0].id;
    await db.root("update jobs set published_at = now() - interval '22 days' where id = $1", [job]);
    const sender = new ConsoleSender(true);
    const r = await runStillHiring({ db: db.pool, sender });
    const mine = sender.sent.filter((e) => e.subject.includes("Receptionist"));
    expect(mine).toHaveLength(1);
    expect(mine[0].to).toBe("rita@acme.example.test");
    expect(mine[0].headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    const link = mine[0].text.match(/\/still-hiring\/(\S+)/)![1];
    const v = verifyToken(decodeURIComponent(link), ["job_still_hiring"]);
    expect(v.ok && v.payload.s).toBe(job);
    expect(r.asked).toBeGreaterThan(0);
    await runStillHiring({ db: db.pool, sender });
    expect(sender.sent.filter((e) => e.subject.includes("Receptionist"))).toHaveLength(1);
  });
});
