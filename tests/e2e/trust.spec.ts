// Feature pack §2-§4 (D-046/D-047): job details, trust badge, safety tip, one-tap report, WhatsApp share.
import { test, expect } from "@playwright/test";

test("a job page shows details (Not stated), its source badge, the safety tip, and takes a report without login", async ({
  page,
}) => {
  await page.goto("/jobs");
  const first = page.locator("ul li h3 a").first();
  await expect(
    page
      .locator("ul li")
      .first()
      .getByRole("link", { name: /Share .* on WhatsApp/ }),
  ).toHaveAttribute("href", /^https:\/\/wa\.me\/\?text=/);
  await first.click();
  await expect(page.getByText("Never pay to apply.")).toBeVisible();
  await expect(
    page
      .getByText(
        /Posted by employer|Employer verified|Sourced listing|Job board listing|Company career page|Source not specified|Submitted by community/,
      )
      .first(),
  ).toBeVisible();
  await expect(page.getByText("Last checked")).toBeVisible();
  await expect(page.getByText("Openings")).toBeVisible();
  await expect(page.getByText("Not stated").first()).toBeVisible();
  // one tap report (no account)
  await page.getByText("Still hiring? Tell us if this job is filled").click();
  await expect(page.getByRole("radio", { name: "The job is filled or closed" })).toBeChecked();
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByText("Thank you. We'll check it.")).toBeVisible();
});

test("search filters by experience level and salary without errors", async ({ page }) => {
  await page.goto("/jobs?level=senior&salary=stated&smin=1000&cur=EUR");
  await expect(page.getByLabel("Experience level")).toHaveValue("senior");
  await expect(page.getByLabel("Salary", { exact: true })).toHaveValue("stated");
  await expect(page.getByText(/roles?/).first()).toBeVisible();
});
