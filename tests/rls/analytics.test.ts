// Feature pack §10 (D-046): analytics are anonymous daily counts; only admins read them,
// and only trusted server code can add to them.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, IDS, type TestDb } from "../helpers/db";

let db: TestDb;
beforeAll(async () => {
  db = await createTestDb("analytics");
});
afterAll(async () => db?.close());

describe("analytics counts", () => {
  it("track_event adds up per day and event", async () => {
    await db.service("select public.track_event('reveal')");
    await db.service("select public.track_event('reveal', 2)");
    const r = await db.as(IDS.admin)<{ n: number }>(
      "select n from analytics_daily where day = current_date and event = 'reveal'",
    );
    expect(r.rows[0].n).toBe(3);
  });
  it("visitors and users can neither count nor read", async () => {
    await expect(db.anon("select public.track_event('reveal')")).rejects.toThrow(/permission denied/);
    await expect(db.as(IDS.priya)("select public.track_event('reveal')")).rejects.toThrow(/permission denied/);
    expect((await db.as(IDS.rita)("select * from analytics_daily")).rows).toHaveLength(0);
    expect((await db.anon("select * from analytics_daily")).rows).toHaveLength(0);
    await expect(db.as(IDS.rita)("insert into analytics_daily(event, n) values ('reveal', 1000)")).rejects.toThrow(
      /permission denied|row-level security/,
    );
  });
  it("rejects odd event names", async () => {
    await expect(db.service("select public.track_event('Robert''); drop table x;--')")).rejects.toThrow(/check/);
  });
});
