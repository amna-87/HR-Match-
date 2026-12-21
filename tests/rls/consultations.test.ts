// Feature pack §8 (D-053): consultation requests are seen only by the candidate and admins, admin
// notes stay internal, recruiters never see them, prices are public and admin-edited, and
// matching never reads consultations.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, IDS, type TestDb } from "../helpers/db";

let db: TestDb;
let reqId: string;
beforeAll(async () => {
  db = await createTestDb("consultations");
  const maya = await db.candidateId(IDS.maya);
  reqId = (
    await db.pool.query<{ id: string }>(
      `insert into consultation_requests(user_id, candidate_id, name, contact, help_with, share_resume)
       values ($1, $2, 'Maya', 'maya@example.test', '{skills,courses}', true) returning id`,
      [IDS.maya, maya],
    )
  ).rows[0].id;
  await db.pool.query("update consultation_requests set admin_notes = 'internal: price quoted' where id = $1", [reqId]);
});
afterAll(async () => db?.close());

describe("consultation requests", () => {
  it("the candidate sees their own request but not the admin notes", async () => {
    expect((await db.as(IDS.maya)("select id, status from consultation_requests")).rows).toHaveLength(1);
    await expect(db.as(IDS.maya)("select admin_notes from consultation_requests")).rejects.toThrow(/permission denied/);
  });
  it("recruiters, other candidates and anonymous visitors see nothing", async () => {
    expect((await db.as(IDS.rita)("select id from consultation_requests")).rows).toHaveLength(0);
    expect((await db.as(IDS.jordan)("select id from consultation_requests")).rows).toHaveLength(0);
    await expect(db.anon("select id from consultation_requests")).rejects.toThrow(/permission denied/);
  });
  it("candidates can't insert directly or change their status; admins can update status", async () => {
    await expect(
      db.as(IDS.maya)("insert into consultation_requests(user_id, name, contact) values ($1, 'x', 'xyz')", [IDS.maya]),
    ).rejects.toThrow(/permission denied/);
    await db.as(IDS.maya)("update consultation_requests set status = 'done'");
    expect((await db.root<{ status: string }>("select status from consultation_requests")).rows[0].status).toBe("new");
    await db.as(IDS.admin)("update consultation_requests set status = 'contacted' where id = $1", [reqId]);
    expect((await db.root<{ status: string }>("select status from consultation_requests")).rows[0].status).toBe(
      "contacted",
    );
  });
  it("rejects unknown help topics and statuses", async () => {
    await expect(
      db.pool.query(
        "insert into consultation_requests(user_id, name, contact, help_with) values ($1, 'x', 'xyz', '{hack}')",
        [IDS.maya],
      ),
    ).rejects.toThrow(/check/);
    await expect(db.as(IDS.admin)("update consultation_requests set status = 'refunded'")).rejects.toThrow(/check/);
  });
});

describe("price list", () => {
  it("is public to read (default: price on request) and only admins can change it", async () => {
    const p = await db.anon<{ price_text: string }>("select price_text from consultation_prices");
    expect(p.rows.length).toBeGreaterThan(0);
    expect(p.rows.every((r) => r.price_text === "Price on request")).toBe(true);
    await db.as(IDS.rita)("update consultation_prices set price_text = 'free'");
    await expect(db.anon("update consultation_prices set price_text = 'free'")).rejects.toThrow(/permission denied/);
    expect((await db.root("select 1 from consultation_prices where price_text = 'free'")).rows).toHaveLength(0);
    await db.as(IDS.admin)("update consultation_prices set price_text = 'PKR 5,000' where sort = 1");
    expect((await db.anon("select 1 from consultation_prices where price_text = 'PKR 5,000'")).rows).toHaveLength(1);
  });
});

describe("matching never reads consultations", () => {
  it("no matching code or ranking function mentions consultation tables", () => {
    const dir = join(process.cwd(), "src/lib/matching");
    for (const f of readdirSync(dir)) expect(readFileSync(join(dir, f), "utf8")).not.toMatch(/consultation_/);
    const fns = readdirSync(join(process.cwd(), "supabase/migrations"))
      .map((f) => readFileSync(join(process.cwd(), "supabase/migrations", f), "utf8"))
      .join("\n")
      .match(/create or replace function public\.match_[\s\S]*?\$\$;/g)!;
    expect(fns.length).toBeGreaterThan(0);
    for (const fn of fns) expect(fn).not.toMatch(/consultation/);
  });
});
