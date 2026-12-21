"use client";
import { useState } from "react";
import { Copy, Download } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Copy the tips, or save the report as a PDF through the browser's print dialog. */
export function ReportTools({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-wrap gap-2 print:hidden">
      <Button
        variant="outline"
        size="sm"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
          } catch {
            setCopied(false);
          }
        }}
      >
        <Copy className="h-4 w-4" aria-hidden /> {copied ? "Copied" : "Copy the tips"}
      </Button>
      <Button variant="outline" size="sm" onClick={() => window.print()}>
        <Download className="h-4 w-4" aria-hidden /> Save as PDF
      </Button>
    </div>
  );
}
