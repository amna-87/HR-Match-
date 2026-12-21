// Feature pack §1 (D-048): candidate-facing statuses and neutral closing wording.
import { describe, expect, it } from "vitest";
import { candidateStatus, closedReasonText, STAGE_VALUES } from "@/lib/applications/status";
import { RESPONSE_BADGE_CONFIG } from "@/lib/matching/config";

const isResponsive = (n: number, r: number) =>
  n >= RESPONSE_BADGE_CONFIG.minApplications && r / n >= RESPONSE_BADGE_CONFIG.minShare;

describe("application status", () => {
  it("maps every stage to what candidates see", () => {
    expect(STAGE_VALUES.map(candidateStatus)).toEqual([
      "Received",
      "Viewed",
      "Viewed",
      "Shortlisted",
      "Interview",
      "Offer",
      "Hired",
      "Closed",
      "Closed",
    ]);
  });
  it("closing reasons are neutral and never mention notes", () => {
    expect(closedReasonText("position_filled")).toBe("The position has been filled.");
    expect(closedReasonText("not_a_fit")).not.toMatch(/weak|poor|bad|reject/i);
    expect(closedReasonText(null)).toBe("The employer closed this application.");
  });
  it("the responsiveness badge needs enough applications and a high reply share", () => {
    expect(isResponsive(9, 9)).toBe(false);
    expect(isResponsive(10, 7)).toBe(true);
    expect(isResponsive(10, 6)).toBe(false);
  });
});
