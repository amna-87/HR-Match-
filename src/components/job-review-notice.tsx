import { Alert } from "@/components/ui/alert";

/** Shown to a job's own workspace when it is hidden from the public board pending review (§2). */
export function JobReviewNotice({ hiddenReason }: { hiddenReason: string | null | undefined }) {
  if (!hiddenReason) return null;
  return (
    <Alert tone="warning">
      <strong>Hidden while we review it.</strong>{" "}
      {hiddenReason === "scam_check"
        ? "The text seems to ask applicants to pay (for example a registration fee or deposit). Vouch holds these for a quick check. If applicants never pay anything, we'll put it back; you can also edit the wording."
        : "Several people reported this job. It's off the public board until a Vouch admin checks it."}
    </Alert>
  );
}
