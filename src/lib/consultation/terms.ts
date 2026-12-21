// Career consultation, phase 1 (feature pack §8, D-053). Wording the owner can edit here.
// Prices live in the database (admin → Consultations); these are the fixed texts.

export const HELP_OPTIONS = [
  ["skills", "Which skills to add or highlight on my resume"],
  ["courses", "Which skills or courses to take next"],
  ["positioning", "How to position myself for a target role"],
  ["offer", "A job offer I'm deciding on"],
  ["direction", "A change of career direction"],
  ["other", "Something else"],
] as const;
export type HelpOption = (typeof HELP_OPTIONS)[number][0];
export const HELP_LABEL = Object.fromEntries(HELP_OPTIONS) as Record<HelpOption, string>;

export const STATUSES = ["new", "contacted", "paid", "scheduled", "done", "cancelled"] as const;
export const STATUS_LABEL: Record<(typeof STATUSES)[number], string> = {
  new: "Received",
  contacted: "We've replied",
  paid: "Paid",
  scheduled: "Booked",
  done: "Done",
  cancelled: "Cancelled",
};

/** DRAFT: the owner must confirm this wording (refunds, what is and isn't guaranteed) before launch. */
export const CONSULTATION_TERMS_DRAFT = true;
export const CONSULTATION_TERMS = [
  "Consultations are optional. Asking for one, paying for one or not doing so never changes your job matches, your ranking or who sees your profile.",
  "Recruiters and companies are never told that you asked for or bought a consultation.",
  "You pay nothing until you've agreed a price and a time with us. We send payment details by email or WhatsApp.",
  "If you cancel at least 24 hours before your session, we refund you in full. After that, we'll offer another time.",
  "Advice is our honest opinion based on your resume and the job market. It is not a promise of interviews, a job or a salary.",
  "Your request and resume are seen only by you and the Vouch team member who advises you.",
];

/** Where new requests are emailed: the owner. Falls back to the support address. */
export function consultationInbox(): string | null {
  return process.env.CONSULTATION_EMAIL || process.env.SUPPORT_EMAIL || null;
}
