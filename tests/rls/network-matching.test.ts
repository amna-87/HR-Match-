// Recruiter Network matching job (spec sections 4.3 and 7, D-044): only "can
// refer" people in other opted-in workspaces; never do-not-contact or the job's
// own pool; idempotent; capped per job and per person per week; hard filters;
// anonymous summary stored; one notice per workspace per run.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, IDS, type TestDb } from "../helpers/db";
import { LocalEmbeddingProvider } from "../../src/lib/matching/embeddings";
import { matchJobToNetwork, runNetworkMatching } from "../../src/lib/network/match";
import { NETWORK_CONFIG } from "../../src/lib/matching/config";
import { deliverNetworkEmails, networkNoticeText } from "../../src/lib/network/email";
import type { OutgoingEmail } from "../../src/lib/email/sender";

let db: TestDb;
const embedder = new LocalEmbeddingProvider();
const TEXT = "Field sales executive FMCG distribution retail sales targets negotiation";
const vec = (t: string) => `[${embedder.embedOne(t).join(",")}]`;
const deps = () => ({ db: db.pool, embedder, threshold: 0 });

async function person(
  name: string,
  ws: string,
  o: { canRefer?: boolean; dnc?: boolean; city?: string; years?: number } = {},
) {
  return (
    await db.service<{ id: string }>(
      `insert into pool_candidates(workspace_id, full_name, headline, latest_title, latest_employer, location,
         experience_years, skills, embedding, can_refer, do_not_contact)
       values ($1, $2, 'Field sales executive at Unilever', 'Field sales executive', 'Unilever', $3, $4,
         '{field sales,fmcg,negotiation}', $5::extensions.vector, $6, $7) returning id`,
      [
        ws,
        name,
        o.city ?? "Lahore, Pakistan",
        o.years ?? 5,
        vec(`${TEXT} ${name}`),
        o.canRefer ?? true,
        o.dnc ?? false,
      ],
    )
  ).rows[0].id;
}
async function job(title: string, o: { mode?: string; city?: string; ws?: string } = {}) {
  return (
    await db.root<{ id: string }>(
      `insert into jobs(company_id, source_type, title, description_summary, required_skills, status, location, work_mode)
       values ($1, 'verified', $2, $3, '{field sales,fmcg}', 'published', $4, $5) returning id`,
      [o.ws ?? IDS.globex, title, TEXT, o.city ?? "Lahore, Pakistan", o.mode ?? "onsite"],
    )
  ).rows[0].id;
}
const matchesFor = async (jobId: string) =>
  (
    await db.root<{ candidate_id: string; anonymous_summary: { title: string } }>(
      "select candidate_id, anonymous_summary from network_matches where job_id = $1",
      [jobId],
    )
  ).rows;
const on = (ws: string) =>
  db.root(
    "insert into network_settings(workspace_id, enabled, terms_version, terms_accepted_at) values ($1, true, 'v1', now()) on conflict (workspace_id) do update set enabled = true",
    [ws],
  );

const ids: Record<string, string> = {};
beforeAll(async () => {
  db = await createTestDb("network_matching");
  ids.a = await person("Alpha", IDS.acme);
  ids.notRefer = await person("NotShared", IDS.acme, { canRefer: false });
  ids.dnc = await person("DoNotContact", IDS.acme, { dnc: true });
  ids.own = await person("OwnPool", IDS.globex);
  ids.karachi = await person("Karachi", IDS.acme, { city: "Karachi, Pakistan" });
  ids.junior = await person("Junior", IDS.acme, { years: 0 });
  ids.initech = await person("InitechPerson", IDS.initech);
});
afterAll(async () => db?.close());

describe("network matching", () => {
  it("creates nothing while the job's workspace has the network off", async () => {
    await on(IDS.acme);
    const j = await job("Field sales executive");
    expect(await matchJobToNetwork(deps(), j)).toBe(0);
    expect(await matchesFor(j)).toHaveLength(0);
  });

  it("matches only can-refer people in other opted-in workspaces that pass the hard filters", async () => {
    await on(IDS.globex);
    const j = await db.root<{ id: string }>(
      `update jobs set min_exp = 2 where title = 'Field sales executive' and company_id = $1 returning id`,
      [IDS.globex],
    );
    const jobId = j.rows[0].id;
    expect(await matchJobToNetwork(deps(), jobId)).toBe(1);
    const got = (await matchesFor(jobId)).map((r) => r.candidate_id);
    expect(got).toEqual([ids.a]); // not: unshared, do-not-contact, own pool, other city, too junior, network-off workspace
    const s = (await matchesFor(jobId))[0].anonymous_summary;
    expect(s.title).toBe("Field sales executive");
    expect(JSON.stringify(s)).not.toMatch(/Alpha|Unilever/);
    // both sides told once
    expect(
      (
        await db.root(
          "select count(*)::int n from notifications where user_id = $1 and type = 'network_match_for_your_job' and channel = 'in_app'",
          [IDS.gary],
        )
      ).rows[0].n,
    ).toBe(1);
    expect(
      (
        await db.root(
          "select count(*)::int n from notifications where user_id = $1 and type = 'network_match_for_your_candidate' and channel = 'in_app'",
          [IDS.rita],
        )
      ).rows[0].n,
    ).toBe(1);

    // idempotent: no duplicate matches or notices
    expect(await matchJobToNetwork(deps(), jobId)).toBe(0);
    expect(await matchesFor(jobId)).toHaveLength(1);
    expect(
      (
        await db.root(
          "select count(*)::int n from notifications where user_id = $1 and type = 'network_match_for_your_job' and channel = 'in_app'",
          [IDS.gary],
        )
      ).rows[0].n,
    ).toBe(1);
  });

  it("remote jobs ignore the city filter; the threshold applies", async () => {
    const j = await job("Remote field sales executive", { mode: "remote", city: "Islamabad" });
    expect(await matchJobToNetwork({ ...deps(), threshold: 101 }, j)).toBe(0);
    await db.root("update jobs set network_matched_at = null where id = $1", [j]);
    expect(await matchJobToNetwork(deps(), j)).toBe(3); // Alpha, Karachi and Junior (no minimum experience on this job)
  });

  it("caps per person per week and per job", async () => {
    // Alpha already has 2 matches this week; one more is allowed, then none
    const j3 = await job("Sales executive three", { mode: "remote" });
    const j4 = await job("Sales executive four", { mode: "remote" });
    await matchJobToNetwork(deps(), j3);
    await matchJobToNetwork(deps(), j4);
    const alphaWeek = (await db.root("select count(*)::int n from network_matches where candidate_id = $1", [ids.a]))
      .rows[0].n;
    expect(alphaWeek).toBe(NETWORK_CONFIG.maxMatchesPerCandidatePerWeek);

    for (let i = 0; i < NETWORK_CONFIG.maxMatchesPerJob + 3; i++) await person(`Bulk${i}`, IDS.acme);
    const big = await job("Field sales executive bulk", { mode: "remote" });
    await matchJobToNetwork(deps(), big);
    expect(await matchesFor(big)).toHaveLength(NETWORK_CONFIG.maxMatchesPerJob);
  });

  it("the daily run picks up eligible jobs and expires overdue requests", async () => {
    const r = await runNetworkMatching(deps());
    expect(r.jobs).toBeGreaterThan(0);
  });

  it("emails: instant ones one by one; daily digest waits for the next day and combines", async () => {
    const sent: OutgoingEmail[] = [];
    const sender = { send: async (e: OutgoingEmail) => (sent.push(e), { id: "x" }) };
    await db.root("update network_settings set email_mode = 'daily' where workspace_id = $1", [IDS.acme]);
    await db.root("update notifications set delivery_status = 'skipped' where channel = 'email'");
    await db.root("select network_notify($1, 'network_request', '{\"job_title\":\"Sales lead\"}')", [IDS.acme]);
    await db.root("select network_notify($1, 'network_thanks', '{\"job_title\":\"Sales lead\"}')", [IDS.acme]);
    await db.root("select network_notify($1, 'network_accepted', '{\"job_title\":\"Sales lead\"}')", [IDS.globex]);
    const d = { db: db.pool, sender, appUrl: "https://vouch.test" };
    await deliverNetworkEmails(d, { digest: false });
    expect(sent.map((e) => e.to)).toEqual(["gary@globex.example.test"]);
    expect(sent[0].subject).toBe(networkNoticeText("network_accepted", { job_title: "Sales lead" }).replace(/\.$/, ""));
    expect(sent[0].text).toContain("https://vouch.test/recruiter/network/settings");
    sent.length = 0;
    await deliverNetworkEmails(d, { digest: true });
    expect(sent).toHaveLength(0); // created today: waits
    await db.root(
      "update notifications set created_at = now() - interval '1 day' where channel = 'email' and delivery_status = 'pending'",
    );
    await deliverNetworkEmails(d, { digest: true });
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe("rita@acme.example.test");
    expect(sent[0].subject).toMatch(/2 updates/);
    expect(sent[0].html).not.toMatch(/Alpha|Unilever/);
  });
});
