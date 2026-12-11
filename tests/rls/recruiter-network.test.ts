// Recruiter Network (D-044, docs/feature-recruiter-network.md section 12):
// privacy (pools never readable across workspaces; requester sees only the
// anonymous summary until the person agrees), consent (single-use, expiring
// link; no reveal without an "agreed" record; declined never revealed or
// re-requested), opt-in, do-not-contact, limits, expiry, reports, suspension.
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, IDS, type TestDb } from "../helpers/db";
import { NETWORK_CONFIG } from "../../src/lib/matching/config";

let db: TestDb;
let globexJob: string;
let globexJob2: string;
const pool: Record<string, string> = {};
const hash = (t: string) => createHash("sha256").update(t).digest("hex");

async function addPool(key: string, ws: string = IDS.acme, extra: { dnc?: boolean; email?: string } = {}) {
  const r = await db.service<{ id: string }>(
    `insert into pool_candidates(workspace_id, full_name, headline, contact_email, contact_phone, notes, storage_path, do_not_contact)
     values ($1, $2, 'Sales executive', $3, '+92 300 1234567', 'Private note', $4, $5) returning id`,
    [ws, `Person ${key}`, extra.email ?? `${key}@example.test`, `pool/${ws}/x/${key}.pdf`, extra.dnc ?? false],
  );
  pool[key] = r.rows[0].id;
}
async function addMatch(candidate: string, job = globexJob, status = "notified") {
  return (
    await db.service<{ id: string }>(
      `insert into network_matches(job_id, requesting_workspace_id, candidate_id, sharing_workspace_id, score,
         anonymous_summary, status)
       values ($1, $2, $3, $4, 82, '{"title":"Sales executive","city":"Lahore"}', $5) returning id`,
      [job, IDS.globex, candidate, IDS.acme, status],
    )
  ).rows[0].id;
}
const enable = (user: string, ws: string) =>
  db.as(user)("select network_set_settings($1, true, $2)", [ws, NETWORK_CONFIG.termsVersion]);
const statusOf = async (id: string) =>
  (await db.root<{ status: string }>("select status from network_matches where id = $1", [id])).rows[0].status;

beforeAll(async () => {
  db = await createTestDb("recruiter_network");
  const job = (title: string) =>
    db.root<{ id: string }>(
      `insert into jobs(company_id, source_type, title, description_summary, status, location, work_mode)
       values ($1, 'verified', $2, 'Field sales', 'published', 'Lahore, Pakistan', 'onsite') returning id`,
      [IDS.globex, title],
    );
  globexJob = (await job("Sales executive")).rows[0].id;
  globexJob2 = (await job("Area sales manager")).rows[0].id;
  for (const k of ["a", "b", "c", "d", "e"]) await addPool(k);
  await addPool("dnc", IDS.acme, { dnc: true });
  await addPool("twin", IDS.initech, { email: "e@example.test" }); // same person in another pool
});
afterAll(async () => db?.close());

describe("limits", () => {
  it("database limits match src/lib/matching/config.ts", async () => {
    const l = (await db.root("select network_limits() l")).rows[0].l;
    expect(l).toEqual({
      terms_version: NETWORK_CONFIG.termsVersion,
      match_threshold: NETWORK_CONFIG.matchThreshold,
      max_matches_per_job: NETWORK_CONFIG.maxMatchesPerJob,
      max_matches_per_candidate_week: NETWORK_CONFIG.maxMatchesPerCandidatePerWeek,
      requests_per_day: NETWORK_CONFIG.requestsPerDay,
      decision_days: NETWORK_CONFIG.decisionDays,
      consent_days: NETWORK_CONFIG.consentDays,
      pause_min_decided: NETWORK_CONFIG.pauseMinDecided,
      pause_decline_ratio: NETWORK_CONFIG.pauseDeclineRatio,
    });
  });
});

describe("opt-in and can-refer", () => {
  it("turning the network on needs the terms and membership", async () => {
    await expect(db.as(IDS.rita)("select network_set_settings($1, true)", [IDS.acme])).rejects.toThrow(
      /accept the Recruiter Network terms/,
    );
    await expect(enable(IDS.gary, IDS.acme)).rejects.toThrow(/not a workspace member/);
    await enable(IDS.rita, IDS.acme);
    await enable(IDS.gary, IDS.globex);
    const s = (
      await db.as(IDS.rita)("select enabled, terms_version from network_settings where workspace_id = $1", [IDS.acme])
    ).rows[0];
    expect(s).toEqual({ enabled: true, terms_version: NETWORK_CONFIG.termsVersion });
    expect(
      (await db.as(IDS.gary)("select count(*)::int n from network_settings where workspace_id = $1", [IDS.acme]))
        .rows[0].n,
    ).toBe(0);
  });

  it("members mark their own people; do-not-contact people can never be marked", async () => {
    const n = (
      await db.as(IDS.rita)("select network_set_can_refer($1, true) n", [
        [pool.a, pool.b, pool.c, pool.d, pool.e, pool.dnc],
      ])
    ).rows[0].n;
    expect(n).toBe(5);
    expect((await db.as(IDS.gary)("select network_set_can_refer($1, true) n", [[pool.a]])).rows[0].n).toBe(0);
    await expect(
      db.as(IDS.rita)("update pool_candidates set can_refer = true where id = $1 returning can_refer", [pool.dnc]),
    ).resolves.toMatchObject({ rows: [{ can_refer: false }] });
  });
});

describe("privacy before consent", () => {
  let m: string;
  beforeAll(async () => {
    m = await addMatch(pool.a);
  });

  it("the requester sees only the anonymous summary, through the view", async () => {
    const cols = (
      await db.root(
        "select column_name from information_schema.columns where table_name = 'network_matches_for_requester'",
      )
    ).rows.map((r) => r.column_name);
    for (const banned of [
      "candidate_id",
      "full_name",
      "contact_email",
      "contact_phone",
      "storage_path",
      "sharing_workspace_id",
      "consent_token_hash",
    ])
      expect(cols).not.toContain(banned);
    const v = (await db.as(IDS.gary)("select * from network_matches_for_requester where id = $1", [m])).rows[0];
    expect(v).toMatchObject({
      job_title: "Sales executive",
      status: "available",
      anonymous_summary: { city: "Lahore" },
    });
    expect(JSON.stringify(v)).not.toMatch(/Person a|a@example|1234567/);
    // not through the table, the pool, or the reveal function
    expect((await db.as(IDS.gary)("select count(*)::int n from network_matches")).rows[0].n).toBe(0);
    expect(
      (await db.as(IDS.gary)("select count(*)::int n from pool_candidates where workspace_id = $1", [IDS.acme])).rows[0]
        .n,
    ).toBe(0);
    expect((await db.as(IDS.gary)("select * from network_revealed_profile($1)", [m])).rows).toHaveLength(0);
    expect((await db.as(IDS.gary)("select network_revealed_resume_path($1) p", [m])).rows[0].p).toBeNull();
  });

  it("an unrelated workspace sees nothing; recruiters cannot change matches directly", async () => {
    expect((await db.as(IDS.ivy)("select count(*)::int n from network_matches_for_requester")).rows[0].n).toBe(0);
    expect((await db.as(IDS.ivy)("select count(*)::int n from network_matches")).rows[0].n).toBe(0);
    await expect(db.as(IDS.gary)("update network_matches set status = 'revealed' where id = $1", [m])).rejects.toThrow(
      /permission denied/,
    );
    await expect(db.as(IDS.rita)("update network_matches set status = 'revealed' where id = $1", [m])).rejects.toThrow(
      /permission denied/,
    );
    await expect(
      db.as(IDS.rita)(
        "insert into network_consents(match_id, candidate_id, decision, token_hash) values ($1, $2, 'agreed', 'x')",
        [m, pool.a],
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it("the sharing workspace sees its own person and the job", async () => {
    const r = (await db.as(IDS.rita)("select * from network_matches_for_my_pool($1)", [IDS.acme])).rows.find(
      (x) => x.match_id === m,
    );
    expect(r).toMatchObject({ candidate_name: "Person a", job_title: "Sales executive", requester: null });
    await expect(db.as(IDS.gary)("select * from network_matches_for_my_pool($1)", [IDS.acme])).rejects.toThrow(
      /not a workspace member/,
    );
  });
});

describe("request, decision and the person's consent", () => {
  let m: string;
  const token = "tok-agree-" + Date.now();

  it("request → accept with a link → the person agrees → reveal", async () => {
    m = await addMatch(pool.b);
    await expect(db.as(IDS.rita)("select network_request($1, 'hi')", [m])).rejects.toThrow(/match not found/);
    await db.as(IDS.gary)("select network_request($1, 'Strong fit for our Lahore team')", [m]);
    expect(await statusOf(m)).toBe("requested");
    // the sharing side is told, and now sees who is asking
    expect(
      (
        await db.root("select count(*)::int n from notifications where user_id = $1 and type = 'network_request'", [
          IDS.rita,
        ])
      ).rows[0].n,
    ).toBeGreaterThan(0);
    const mine = (await db.as(IDS.rita)("select * from network_matches_for_my_pool($1)", [IDS.acme])).rows.find(
      (x) => x.match_id === m,
    );
    expect(mine?.requester).toBe("Globex Financial");
    await expect(db.as(IDS.gary)("select network_decide($1, true, null, $2)", [m, hash(token)])).rejects.toThrow(
      /request not found/,
    );
    await expect(db.as(IDS.rita)("select network_decide($1, true)", [m])).rejects.toThrow(/consent link missing/);
    await db.as(IDS.rita)("select network_decide($1, true, null, $2)", [m, hash(token)]);
    expect(await statusOf(m)).toBe("candidate_pending");
    expect(
      (await db.as(IDS.gary)("select status from network_matches_for_requester where id = $1", [m])).rows[0].status,
    ).toBe("waiting_for_candidate");
    expect((await db.as(IDS.gary)("select * from network_revealed_profile($1)", [m])).rows).toHaveLength(0);

    // the person opens the link without an account
    const d = (await db.anon("select * from network_consent_details($1)", [hash(token)])).rows[0];
    expect(d).toMatchObject({
      state: "pending",
      job_title: "Sales executive",
      company: "Globex Financial",
      city: "Lahore",
      asking: "Globex Financial",
    });
    expect((await db.anon("select state from network_consent_details($1)", [hash("wrong")])).rows[0].state).toBe(
      "invalid",
    );
    await expect(db.anon("select network_consent_answer($1, true)", [hash("wrong")])).rejects.toThrow(/not valid/);
    expect(
      (await db.anon("select network_consent_answer($1, true, false, 'iphash', 'uahash') r", [hash(token)])).rows[0].r,
    ).toBe("agreed");
    expect(await statusOf(m)).toBe("revealed");
    const c = (await db.root("select decision, token_hash from network_consents where match_id = $1", [m])).rows;
    expect(c).toEqual([{ decision: "agreed", token_hash: hash(token) }]);

    // single use
    await expect(db.anon("select network_consent_answer($1, false)", [hash(token)])).rejects.toThrow(
      /not valid|already been used/,
    );
    // now the requester sees the person
    const p = (await db.as(IDS.gary)("select * from network_revealed_profile($1)", [m])).rows[0];
    expect(p).toMatchObject({ full_name: "Person b", contact_email: "b@example.test", has_resume: true });
    expect((await db.as(IDS.gary)("select network_revealed_resume_path($1) p", [m])).rows[0].p).toMatch(/b\.pdf$/);
    expect(JSON.stringify(p)).not.toContain("Private note");
  });

  it("consent records are append-only", async () => {
    await expect(
      db.service("update network_consents set decision = 'declined' where match_id = $1", [m]),
    ).rejects.toThrow(/cannot be changed/);
    await expect(db.service("delete from network_consents where match_id = $1", [m])).rejects.toThrow(
      /cannot be changed/,
    );
  });

  it("thank-you and outcome only after reveal, by the requester", async () => {
    await expect(db.as(IDS.rita)("select network_thank($1)", [m])).rejects.toThrow(/match not found/);
    await db.as(IDS.gary)("select network_thank($1)", [m]);
    await db.as(IDS.gary)("select network_thank($1)", [m]); // idempotent
    expect((await db.root("select count(*)::int n from network_thanks where match_id = $1", [m])).rows[0].n).toBe(1);
    expect(
      (
        await db.root("select count(*)::int n from notifications where user_id = $1 and type = 'network_thanks'", [
          IDS.rita,
        ])
      ).rows[0].n,
    ).toBeGreaterThan(0);
    await db.as(IDS.gary)("select network_set_outcome($1, 'interviewing')", [m]);
    expect(
      (await db.as(IDS.gary)("select outcome from network_matches_for_requester where id = $1", [m])).rows[0].outcome,
    ).toBe("interviewing");
  });

  it("a person who says no is never revealed and can't be requested again for that job", async () => {
    const m2 = await addMatch(pool.c);
    const t = "tok-no";
    await db.as(IDS.gary)("select network_request($1)", [m2]);
    await db.as(IDS.rita)("select network_decide($1, true, null, $2)", [m2, hash(t)]);
    expect((await db.anon("select network_consent_answer($1, false) r", [hash(t)])).rows[0].r).toBe("declined");
    expect(
      (await db.as(IDS.gary)("select status from network_matches_for_requester where id = $1", [m2])).rows[0].status,
    ).toBe("not_available");
    expect((await db.as(IDS.gary)("select * from network_revealed_profile($1)", [m2])).rows).toHaveLength(0);
    await expect(db.as(IDS.gary)("select network_request($1)", [m2])).rejects.toThrow(/no longer available/);
    await expect(addMatch(pool.c)).rejects.toThrow(/duplicate key/); // unique job + person
  });

  it("expired links fail; overdue requests and links expire", async () => {
    const m3 = await addMatch(pool.d);
    await db.as(IDS.gary)("select network_request($1)", [m3]);
    await db.as(IDS.rita)("select network_decide($1, true, null, $2)", [m3, hash("tok-old")]);
    await db.root("update network_matches set consent_expires_at = now() - interval '1 minute' where id = $1", [m3]);
    expect((await db.anon("select state from network_consent_details($1)", [hash("tok-old")])).rows[0].state).toBe(
      "expired",
    );
    await expect(db.anon("select network_consent_answer($1, true)", [hash("tok-old")])).rejects.toThrow(/expired/);
    const m4 = await addMatch(pool.d, globexJob2);
    await db.as(IDS.gary)("select network_request($1)", [m4]);
    await db.root("update network_matches set decision_due_at = now() - interval '1 minute' where id = $1", [m4]);
    await expect(db.as(IDS.rita)("select network_decide($1, false)", [m4])).rejects.toThrow(/no longer open/);
    expect((await db.root("select network_expire() n")).rows[0].n).toBeGreaterThanOrEqual(2);
    expect(await statusOf(m3)).toBe("expired");
    expect(await statusOf(m4)).toBe("expired");
  });

  it("'remove me from the network' marks the person do-not-contact everywhere and suppresses them", async () => {
    const m5 = await addMatch(pool.e, globexJob2);
    await db.as(IDS.gary)("select network_request($1)", [m5]);
    await db.as(IDS.rita)("select network_decide($1, true, null, $2)", [m5, hash("tok-remove")]);
    await db.anon("select network_consent_answer($1, false, true)", [hash("tok-remove")]);
    const rows = (
      await db.root("select id, do_not_contact, can_refer from pool_candidates where id = any($1)", [
        [pool.e, pool.twin],
      ])
    ).rows;
    expect(rows.every((r) => r.do_not_contact && !r.can_refer)).toBe(true);
    expect(
      (
        await db.root(
          "select count(*)::int n from suppression_list where contact_hash = contact_hash('e@example.test')",
        )
      ).rows[0].n,
    ).toBe(1);
  });
});

describe("cancellation, caps, reports and suspension", () => {
  it("unmarking can-refer or do-not-contact cancels open matches", async () => {
    await db.as(IDS.rita)("select network_set_can_refer($1, true)", [[pool.a]]);
    const m = (await db.root<{ id: string }>("select id from network_matches where candidate_id = $1", [pool.a]))
      .rows[0].id;
    await db.as(IDS.rita)("select network_set_can_refer($1, false)", [[pool.a]]);
    expect(await statusOf(m)).toBe("cancelled");
  });

  it("daily request cap", async () => {
    await addPool("cap1");
    const m = await addMatch(pool.cap1, globexJob2);
    // fill today's quota with requests on throwaway matches
    for (let i = 0; i < NETWORK_CONFIG.requestsPerDay; i++) {
      await addPool(`q${i}`);
      const x = await addMatch(pool[`q${i}`], globexJob2, "cancelled");
      await db.root("insert into network_requests(match_id, requested_by) values ($1, $2)", [x, IDS.gary]);
    }
    await expect(db.as(IDS.gary)("select network_request($1)", [m])).rejects.toThrow(/introduction requests a day/);
    await db.root("delete from network_requests where requested_by = $1 and match_id <> all($2)", [IDS.gary, [m]]);
  });

  it("either side can report; admins can suspend, which cancels open matches and blocks re-enabling", async () => {
    await addPool("s1");
    const m = await addMatch(pool.s1, globexJob2);
    await expect(db.as(IDS.ivy)("select network_report($1, 'spam')", [m])).rejects.toThrow(/match not found/);
    await db.as(IDS.rita)("select network_report($1, 'Asked for a role that does not exist')", [m]);
    expect(
      (await db.as(IDS.admin)("select count(*)::int n from network_reports where match_id = $1", [m])).rows[0].n,
    ).toBe(1);
    expect((await db.as(IDS.rita)("select count(*)::int n from network_reports")).rows[0].n).toBe(0);
    await expect(db.as(IDS.rita)("select admin_network_suspend($1, true, 'x')", [IDS.globex])).rejects.toThrow(
      /not allowed/,
    );
    await db.as(IDS.admin)("select admin_network_suspend($1, true, 'Spam requests')", [IDS.globex]);
    expect(await statusOf(m)).toBe("cancelled");
    await expect(enable(IDS.gary, IDS.globex)).rejects.toThrow(/suspended/);
    await db.as(IDS.admin)("select admin_network_suspend($1, false)", [IDS.globex]);
    await enable(IDS.gary, IDS.globex);
  });

  it("turning the network off cancels open matches in both directions", async () => {
    await addPool("off1");
    const m = await addMatch(pool.off1, globexJob2);
    await db.as(IDS.gary)("select network_set_settings($1, false)", [IDS.globex]);
    expect(await statusOf(m)).toBe("cancelled");
    await enable(IDS.gary, IDS.globex);
  });

  it("the old pool-wide listing no longer shows other workspaces' people", async () => {
    const rows = await db.as(IDS.gary)("select candidate_id from talent_pool_for_job($1)", [globexJob]);
    expect(rows.rows.map((r) => r.candidate_id)).not.toContain(pool.b);
    await expect(db.as(IDS.gary)("select request_introduction($1, $2)", [globexJob, pool.b])).rejects.toThrow(
      /Recruiter Network/,
    );
  });
});
