// Recruiter Network end to end (spec section 12): HR1 opts in and marks a
// candidate "can refer"; HR2 opts in and posts a job; both are told; HR2 sees
// only an anonymous profile and requests; HR1 accepts and gets a consent
// message; the candidate says yes on the link (no login); HR2 sees the details.
// Needs NETWORK_MATCH_THRESHOLD lowered (local embedder), as in CI.
import { test, expect, type Page } from "@playwright/test";
import { minimalPdf } from "../fixtures/minimal-pdf";

async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("Password123!");
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

async function joinNetwork(page: Page) {
  await page.goto("/recruiter/network/settings");
  const on = page.getByLabel(/Turn on the Recruiter Network/);
  if (!(await on.isChecked())) await on.check();
  const terms = page.getByLabel(/I accept the Recruiter Network terms/);
  if (await terms.count()) await terms.check();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/Recruiter Network is on|Saved/)).toBeVisible();
}

test("recruiter network: match, request, accept, candidate consents, reveal", async ({ browser }) => {
  test.setTimeout(180_000);
  const stamp = Date.now();
  const letters = String(stamp)
    .slice(-6)
    .split("")
    .map((d) => String.fromCharCode(97 + Number(d)))
    .join("");
  const name = `Zara Ledger${letters}`;
  const email = `zara${stamp}@example.test`;

  // HR1 (Acme): join, upload a resume, mark the person "can refer"
  const rita = await (await browser.newContext()).newPage();
  await login(rita, "rita@acme.example.test");
  await joinNetwork(rita);
  await rita.goto("/recruiter/talent");
  await rita.getByLabel("Resume files").setInputFiles({
    name: "zara.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(
      minimalPdf([
        name,
        "Senior Treasury Accountant",
        `${email} | +92 42 ${String(stamp).slice(-7)} | Lahore, Pakistan`,
        `Treasury Accountant ${letters} at Ledgerworks${letters} (2016 - present)`,
        `Skills: treasury${letters}, cash forecasting, IFRS, reconciliation, excel`,
      ]),
    ),
  });
  await rita.getByLabel(/These people gave us their resume/).check();
  await rita.getByRole("button", { name: "Upload" }).click();
  await expect(rita.getByRole("status")).toContainText(/Added 1 profile/, { timeout: 30_000 });
  await rita.goto(`/recruiter/talent?q=${encodeURIComponent(name)}`);
  const row = rita.getByRole("listitem").filter({ hasText: name }).first();
  await row.getByRole("button", { name: "Can refer" }).click();
  await expect(rita.getByText(/can now be referred through the network/)).toBeVisible();

  // HR2 (Globex): join and publish a matching remote job
  const gary = await (await browser.newContext()).newPage();
  await login(gary, "gary@globex.example.test");
  await joinNetwork(gary);
  const jobTitle = `Senior Treasury Accountant ${letters}`;
  await gary.goto("/recruiter/jobs/new");
  await gary.getByLabel("Title").fill(jobTitle);
  await gary
    .getByLabel("Description")
    .fill(`Treasury accountant for treasury${letters}, cash forecasting, IFRS and reconciliation. Remote.`);
  await gary.getByLabel(/Required skills/).fill(`treasury${letters}, cash forecasting, ifrs, reconciliation`);
  await gary.getByLabel("Work mode").selectOption("remote");
  await gary.getByRole("button", { name: /Publish/ }).click();
  await gary.waitForURL(/\/recruiter\/jobs\/[0-9a-f-]+/);

  // matching runs right after the save: HR2 sees an anonymous card
  await expect(async () => {
    await gary.goto("/recruiter/network");
    await expect(gary.getByRole("heading", { name: jobTitle })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 45_000 });
  const section = gary.locator("section").filter({ has: gary.getByRole("heading", { name: jobTitle }) });
  await expect(section.getByText(name)).toHaveCount(0);
  await expect(section.getByText(`Ledgerworks${letters}`)).toHaveCount(0);
  // cards are anonymous; this run's person has a unique job title (titles are shown, names never)
  const card = section
    .getByRole("listitem")
    .filter({ has: gary.getByText(`Treasury Accountant ${letters}`, { exact: true }) })
    .first();
  await expect(card).toBeVisible();
  await card.getByRole("textbox").fill("Our treasury team would love to talk.");
  await card.getByRole("button", { name: "Request introduction" }).click();
  await expect(gary.getByText(/Introduction requested/)).toBeVisible();

  // HR1 is told and accepts; gets a ready-to-send message with the link
  await rita.goto("/recruiter/network?tab=candidates");
  const req = rita.getByRole("listitem").filter({ hasText: name }).filter({ hasText: jobTitle }).first();
  await expect(req.getByText(/Globex Financial/).first()).toBeVisible();
  await req.getByRole("button", { name: "Accept and ask the candidate" }).click();
  const message = rita.getByLabel("Consent message");
  await expect(message).toBeVisible();
  const text = await message.inputValue();
  const link = text.match(/https?:\/\/\S+\/consent\/n\/[A-Za-z0-9_-]+/)?.[0];
  expect(link).toBeTruthy();
  expect(text).toContain(jobTitle);

  // HR2 still cannot see who it is
  await gary.goto("/recruiter/network");
  await expect(gary.getByText(name)).toHaveCount(0);

  // the candidate answers without an account
  const cand = await (await browser.newContext()).newPage();
  await cand.goto(new URL(link!).pathname);
  await expect(cand.getByRole("heading", { name: "Can we share your resume?" })).toBeVisible();
  await expect(cand.getByText(jobTitle)).toBeVisible();
  await cand.getByRole("button", { name: "Yes, share my resume" }).click();
  await expect(cand.getByRole("heading", { name: /Your resume has been shared/ })).toBeVisible();
  // single use
  await cand.goto(new URL(link!).pathname);
  await expect(cand.getByText(/already said yes/)).toBeVisible();

  // HR2 now sees the person and can say thank you
  await gary.goto("/recruiter/network");
  await gary.getByRole("link", { name: "View profile and resume" }).first().click();
  await expect(gary.getByText(name)).toBeVisible();
  await expect(gary.getByText(email)).toBeVisible();
  await expect(gary.getByRole("link", { name: "Download resume" })).toBeVisible();
  await gary.getByRole("button", { name: "Say thank you" }).click();
  await expect(gary.getByText("Thank-you sent.")).toBeVisible();
});
