// D-056: a job seeker turns on hiring for the same account and switches between the two sides.
import { test, expect, type Page } from "@playwright/test";
import pg from "pg";

// Start each run from a plain job seeker: no hiring, no workspace (local dev database only).
test.beforeEach(async () => {
  test.skip(!process.env.DATABASE_URL, "needs the local database");
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  await db.query(
    "delete from public.companies where created_by = (select id from public.users where email = 'lena@example.test')",
  );
  await db.query("update public.users set hiring_enabled_at = null where email = 'lena@example.test'");
  await db.end();
});

async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("Password123!");
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

async function openAccountMenu(page: Page) {
  await page.locator('button[aria-haspopup="menu"]').first().click();
}

test("a job seeker turns on hiring, sets up a workspace and switches sides without a second account", async ({
  page,
}) => {
  await login(page, "lena@example.test");
  // opening the recruiter area offers hiring instead of bouncing back to the job-seeker dashboard
  await page.goto("/recruiter/jobs/new");
  await expect(page).toHaveURL(/\/account\/hiring/);
  await expect(page.getByRole("heading", { name: "Hire with this account" })).toBeVisible();
  await expect(page.getByText("Your job search stays private")).toBeVisible();

  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Turn on hiring" }).click();
  await expect(page).toHaveURL(/\/recruiter/);
  await page.getByRole("button", { name: "Start my workspace" }).click();
  await expect(page.getByRole("link", { name: "Post a job" }).first()).toBeVisible();

  // hiring side: recruiter menus, with a way back
  await openAccountMenu(page);
  await expect(page.getByRole("menuitem", { name: "Switch to job search" })).toBeVisible();
  await page.getByRole("menuitem", { name: "Switch to job search" }).click();
  await expect(page).toHaveURL(/\/candidate$/);
  await expect(page.getByRole("link", { name: "Profile" }).first()).toBeVisible();

  // job-seeker side keeps working, and offers the switch back
  await openAccountMenu(page);
  await page.getByRole("menuitem", { name: "Switch to hiring" }).click();
  await expect(page).toHaveURL(/\/recruiter$/);
  await expect(page.getByRole("link", { name: "Talent pool" }).first()).toBeVisible();
});
