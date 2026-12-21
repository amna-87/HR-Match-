import Link from "next/link";
import { Share2 } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { SubmitJobForm } from "./submit-form";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Share a job",
  description: "Seen a job opening? Share it on Vouch so job seekers can find it. No account needed.",
};

export default function SubmitJobPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        crumbs={[{ label: "Jobs", href: "/jobs" }, { label: "Share a job" }]}
        icon={Share2}
        title="Share a job"
        description="Seen an opening, or hiring yourself? Share it here so people can find it. No account needed."
      />
      <SubmitJobForm started={Date.now()} />
      <ul className="text-muted-foreground mx-auto max-w-2xl list-disc space-y-1 pl-5 text-sm">
        <li>
          Shared jobs show a &ldquo;Submitted by community&rdquo; label. People apply directly, not through Vouch.
        </li>
        <li>Never share a job that asks people to pay a fee. Those are held for review.</li>
        <li>
          Is one of your listings here without permission?{" "}
          <Link href="/takedown" className="text-primary underline">
            Ask us to remove it
          </Link>
          .
        </li>
      </ul>
    </div>
  );
}
