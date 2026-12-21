// Feature pack §7-§10 (D-051..D-054): career advice, resume health, feedback button, admin insights.
import { test, expect, type Page } from "@playwright/test";

async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("Password123!");
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

test("anyone can send feedback from any page; admins see it in Usage & feedback", async ({ page, browser }) => {
  const note = `e2e feedback ${Date.now()}`;
  await page.goto("/jobs");
  await page.getByRole("button", { name: "Feedback" }).click();
  await page.getByLabel("Your idea or problem").fill(note);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Thank you! We read every message.")).toBeVisible();

  const admin = await (await browser.newContext()).newPage();
  await login(admin, "admin@example.test");
  await admin.goto("/admin/insights");
  await expect(admin.getByText(note)).toBeVisible();
  await expect(admin.getByRole("table").first()).toBeVisible();
});

test("career advice is public and says it does not affect matches", async ({ page }) => {
  await page.goto("/career-advice");
  await expect(page.getByText("does not affect your job matches")).toBeVisible();
  await expect(page.getByText("Price on request").first()).toBeVisible();
});

test("non-admins cannot open the insights page", async ({ page }) => {
  await login(page, "rita@acme.example.test");
  await page.goto("/admin/insights");
  await expect(page).not.toHaveURL(/\/admin\/insights/);
});
