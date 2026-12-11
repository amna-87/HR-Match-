import { redirect } from "next/navigation";

// Introductions moved to the Recruiter Network inbox (D-044). Old accepted
// introductions stay readable at /recruiter/introductions/[id].
export default function IntroductionsMoved() {
  redirect("/recruiter/network");
}
