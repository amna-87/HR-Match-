// Feature pack §5 (D-050): anyone can share a job; paste fills the form; the right-to-share box is required.
import { test, expect } from "@playwright/test";

test("share a job without an account: paste, check, send for review", async ({ page }) => {
  const title = `Pharmacy Assistant ${Date.now().toString(36)}`;
  await page.goto("/submit-job");
  await page
    .getByLabel("Job post text")
    .fill(
      `${title}\nGreen Cross Pharmacy, Lahore\nFull time. Salary PKR 45,000 - 55,000 per month.\nHelp customers and manage stock.\nApply: jobs@greencross.example.com`,
    );
  await page.getByRole("button", { name: "Fill in the form" }).click();
  await expect(page.getByText("We filled in the form below.")).toBeVisible();
  await expect(page.getByLabel("Job title *")).toHaveValue(new RegExp(title));
  await page.getByLabel("Method").selectOption("email");
  await page.getByLabel("Link, email or number").fill("jobs@greencross.example.com");
  await page.getByLabel("Sharing a job I saw").check();
  await page.waitForTimeout(3100); // the form's minimum fill time (bot check)
  await page.getByRole("button", { name: "Share this job" }).click();
  // the browser blocks sending without the right-to-share box
  await expect(page.getByText("We'll check it shortly")).toHaveCount(0);
  await page.getByLabel(/I have the right to share this job/).check();
  await page.getByRole("button", { name: "Share this job" }).click();
  await expect(page.getByText("Thank you. We'll check it shortly.")).toBeVisible();
  await page.getByRole("link", { name: "manage this job" }).click();
  await expect(page.getByText("Waiting for a quick check by our team.")).toBeVisible();
  await page.getByRole("button", { name: "Remove this job" }).click();
  await expect(page.getByText("Removed. Thank you")).toBeVisible();
});
