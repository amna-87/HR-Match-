// Feature pack §10 (D-054): site feedback is admin-only; analytics stays as anonymous counts.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, IDS, type TestDb } from "../helpers/db";

let db: TestDb;
beforeAll(async () => {
  db = await createTestDb("site_feedback");
  await db.pool.query(
    "insert into site_feedback(message, email, page) values ('Search is slow', 'me@example.test', '/jobs')",
  );
});
afterAll(async () => db?.close());

describe("site feedback", () => {
  it("only admins read it; nobody writes it through the API", async () => {
    expect((await db.as(IDS.admin)("select id from site_feedback")).rows).toHaveLength(1);
    expect((await db.as(IDS.maya)("select id from site_feedback")).rows).toHaveLength(0);
    await expect(db.anon("select id from site_feedback")).rejects.toThrow(/permission denied/);
    await expect(db.anon("insert into site_feedback(message) values ('spam')")).rejects.toThrow(/permission denied/);
    await expect(db.as(IDS.maya)("insert into site_feedback(message) values ('spam')")).rejects.toThrow(
      /permission denied/,
    );
  });
  it("admins can mark it read but not rewrite it", async () => {
    await db.as(IDS.admin)("update site_feedback set status = 'read'");
    expect((await db.root<{ status: string }>("select status from site_feedback")).rows[0].status).toBe("read");
    await expect(db.as(IDS.admin)("update site_feedback set message = 'edited'")).rejects.toThrow(/permission denied/);
  });
  it("analytics rows hold only a day, an event name and a count", async () => {
    const cols = await db.root<{ column_name: string }>(
      "select column_name from information_schema.columns where table_schema = 'public' and table_name = 'analytics_daily' order by 1",
    );
    expect(cols.rows.map((c) => c.column_name)).toEqual(["day", "event", "n"]);
  });
});
