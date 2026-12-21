// Application statuses (feature pack §1, D-048): what candidates and recruiters see.
// Candidates: Received → Viewed → Shortlisted → Interview → Offer → Hired, or Closed (neutral reason).

export const RECRUITER_STAGES = [
  ["new", "Received"],
  ["viewed", "Viewed"],
  ["reviewed", "Reviewed"],
  ["shortlisted", "Shortlisted"],
  ["interview", "Interview"],
  ["offer", "Offer"],
  ["hired", "Hired"],
  ["rejected", "Closed"],
  ["redirected", "Redirected to another role"],
] as const;
export type Stage = (typeof RECRUITER_STAGES)[number][0];
export const STAGE_VALUES = RECRUITER_STAGES.map(([s]) => s) as readonly string[];

export const CLOSED_REASONS = [
  ["position_filled", "Position filled"],
  ["not_a_fit", "Not a fit this time"],
  ["no_response", "Candidate didn't respond"],
] as const;

/** Candidate-facing label: "reviewed" reads as Viewed; rejected/redirected read as Closed. */
export function candidateStatus(stage: string): string {
  switch (stage) {
    case "new":
      return "Received";
    case "viewed":
    case "reviewed":
      return "Viewed";
    case "shortlisted":
      return "Shortlisted";
    case "interview":
      return "Interview";
    case "offer":
      return "Offer";
    case "hired":
      return "Hired";
    default:
      return "Closed";
  }
}

export const CANDIDATE_STEPS = ["Received", "Viewed", "Shortlisted", "Interview", "Offer", "Hired"] as const;

/** Neutral wording for candidates. Never shows recruiter notes or feedback. */
export function closedReasonText(reason: string | null | undefined): string {
  switch (reason) {
    case "position_filled":
      return "The position has been filled.";
    case "not_a_fit":
      return "The employer decided to move forward with other candidates.";
    case "no_response":
      return "The employer closed this application.";
    default:
      return "The employer closed this application.";
  }
}

export function isClosedStage(stage: string) {
  return stage === "rejected" || stage === "redirected";
}

/** §1: after this long with no update, candidates see "No update yet" and can mark it closed. */
export const NO_UPDATE_DAYS = 21;
