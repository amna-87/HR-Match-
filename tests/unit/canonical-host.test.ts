import { describe, expect, it } from "vitest";
import { canonicalRedirect } from "@/lib/canonical-host";

describe("old addresses redirect to the main domain", () => {
  const app = "https://vouch-jobs.com";
  it("sends visitors on the old vercel.app address to vouch-jobs.com, keeping path and query", () => {
    expect(canonicalRedirect("vouch-jobs.vercel.app", "/jobs?q=sales", app)).toBe(
      "https://vouch-jobs.com/jobs?q=sales",
    );
    expect(canonicalRedirect("hr-match-gamma.vercel.app", "/", app)).toBe("https://vouch-jobs.com/");
  });
  it("leaves API calls, the main domain, previews and local runs alone", () => {
    expect(canonicalRedirect("vouch-jobs.vercel.app", "/api/pool/process", app)).toBeNull();
    expect(canonicalRedirect("vouch-jobs.com", "/jobs", app)).toBeNull();
    expect(canonicalRedirect("hr-match-git-x.vercel.app", "/", app)).toBeNull();
    expect(canonicalRedirect("localhost:3000", "/", "http://localhost:3000")).toBeNull();
    expect(canonicalRedirect("vouch-jobs.vercel.app", "/", "https://vouch-jobs.vercel.app")).toBeNull();
  });
});
