// Feature pack §2 (D-047): the badge always equals the job's real source.
import { describe, expect, it } from "vitest";
import { TRUST_BADGE_LABEL, trustBadge } from "@/lib/jobs/source-rules";

describe("trustBadge", () => {
  it("employer jobs are 'verified' only when the company is", () => {
    expect(trustBadge({ source_type: "verified", company_verified: true })).toBe("employer_verified");
    expect(trustBadge({ source_type: "verified", company_verified: false })).toBe("employer");
    expect(trustBadge({ source_type: "verified" })).toBe("employer");
  });
  it("sourced jobs say where they came from, never 'verified'", () => {
    expect(
      trustBadge({
        source_type: "sourced",
        origin: "api_feed",
        source_name: "GitLab careers page",
        company_verified: true,
      }),
    ).toBe("career_page");
    expect(trustBadge({ source_type: "sourced", origin: "api_feed", source_name: "Remotive" })).toBe("job_board");
    expect(trustBadge({ source_type: "sourced", origin: "community" })).toBe("community");
    expect(trustBadge({ source_type: "sourced", origin: "pasted", source_name: "Northwind careers page" })).toBe(
      "sourced",
    );
    expect(trustBadge({ source_type: "sourced", origin: "pasted" })).toBe("not_specified");
    expect(TRUST_BADGE_LABEL.not_specified).toBe("Source not specified");
  });
});
