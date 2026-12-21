// Feature pack §9 (D-049): welcome emails once per confirmed, set-up account; recruiters choose
// each / daily / off for new-application emails, which never carry candidate details.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, IDS, suggestAndNotify, type TestDb } from "../helpers/db";
import { ConsoleSender } from "@/lib/email/sender";
import { runPosterApplicationEmails, runWelcomeEmails } from "@/lib/email/account";

const NEW_CAND = "00000000-0000-4000-8000-0000000000c1";
const UNCONFIRMED = "00000000-0000-4000-8000-0000000000c2";
let db: TestDb;
beforeAll(async () => {
  db = await createTestDb("account_emails");
  // seed users stand in for accounts that existed before this feature (the migration backfills those)
  await db.root(
    "insert into account_email_prefs(user_id, welcomed_at) select id, now() from users on conflict do nothing",
  );
  await db.root(
    `insert into auth.users(id, email, raw_user_meta_data, email_confirmed_at)
     values ($1, 'newbie@example.test', '{"role":"candidate","full_name":"Nora Newbie"}', now()),
            ($2, 'unconfirmed@example.test', '{"role":"candidate"}', null)`,
    [NEW_CAND, UNCONFIRMED],
  );
  await db.root("update public.users set onboarded = true where id = any($1::uuid[])", [[NEW_CAND, UNCONFIRMED]]);
});
afterAll(async () => db?.close());

describe("welcome emails", () => {
  it("welcomes a confirmed new account once; existing and unconfirmed accounts get nothing", async () => {
    const sender = new ConsoleSender(true);
    await runWelcomeEmails({ db: db.pool, sender });
    await runWelcomeEmails({ db: db.pool, sender });
    expect(sender.sent.map((e) => e.to)).toEqual(["newbie@example.test"]);
    expect(sender.sent[0].subject).toBe("Welcome to Vouch");
    expect(sender.sent[0].text).toContain("Hi Nora,");
    expect(sender.sent[0].text).toContain("Stop these emails");
  });
  it("the welcome functions are server-only", async () => {
    await expect(db.as(NEW_CAND)("select * from public.welcome_due(10)")).rejects.toThrow(/permission denied/);
    await expect(db.anon("select public.mark_welcomed($1)", [NEW_CAND])).rejects.toThrow(/permission denied/);
  });
});

describe("new-application emails for posters", () => {
  let maya: string;
  beforeAll(async () => {
    maya = await db.candidateId(IDS.maya);
    await db.root(
      "update candidates set full_name = 'Maya Secret', contact_email = 'maya-resume@example.test' where id = $1",
      [maya],
    );
  });
  async function apply(title: string) {
    const job = (
      await db.as(IDS.rita)<{ id: string }>(
        "insert into jobs(company_id, title, status) values ($1, $2, 'published') returning id",
        [IDS.acme, title],
      )
    ).rows[0].id;
    const m = await suggestAndNotify(db, job, maya);
    await db.as(IDS.maya)("select respond_to_match($1, 'approve')", [m]);
  }
  it("defaults to a daily summary: nothing instantly, one summary from the daily run, no candidate details", async () => {
    await apply("Brand Designer");
    await apply("Copy Editor");
    const sender = new ConsoleSender(true);
    expect((await runPosterApplicationEmails({ db: db.pool, sender }, "instant")).applications).toBe(0);
    await runPosterApplicationEmails({ db: db.pool, sender }, "daily");
    await runPosterApplicationEmails({ db: db.pool, sender }, "daily");
    expect(sender.sent).toHaveLength(1);
    expect(sender.sent[0].to).toBe("rita@acme.example.test");
    expect(sender.sent[0].subject).toBe("Daily summary: 2 new applications");
    expect(sender.sent[0].text).toContain("Brand Designer: 1 new");
    expect(sender.sent[0].text).not.toMatch(/Maya|maya/);
  });
  it("a recruiter can switch to each-application emails, or off", async () => {
    await db.as(IDS.rita)("select public.set_application_email_mode('instant')");
    await apply("Photographer");
    const sender = new ConsoleSender(true);
    await runPosterApplicationEmails({ db: db.pool, sender }, "instant");
    expect(sender.sent.map((e) => e.subject)).toEqual(["1 new application on Vouch"]);
    await db.as(IDS.rita)("select public.set_application_email_mode('off')");
    await apply("Videographer");
    await runPosterApplicationEmails({ db: db.pool, sender }, "instant");
    await runPosterApplicationEmails({ db: db.pool, sender }, "daily");
    expect(sender.sent).toHaveLength(1);
    await expect(db.as(IDS.rita)("select public.set_application_email_mode('hourly')")).rejects.toThrow(/invalid mode/);
  });
  it("people see only their own email settings", async () => {
    const r = await db.as(IDS.maya)<{ user_id: string }>("select user_id from account_email_prefs");
    expect(r.rows.every((x) => x.user_id === IDS.maya)).toBe(true);
    await expect(db.as(IDS.rita)("update account_email_prefs set application_email_mode = 'instant'")).rejects.toThrow(
      /permission denied/,
    );
  });
});
