// Feature pack §4 (D-046): WhatsApp share and apply links.
import { describe, expect, it } from "vitest";
import { whatsappShareHref } from "../../src/lib/jobs/share";
import { applyHref } from "../../src/lib/jobs/contact";

describe("WhatsApp links", () => {
  it("share carries title, location and the public URL only", () => {
    const h = whatsappShareHref("Accountant", "Lahore, Pakistan", "https://vouch-jobs.com/jobs/accountant-12");
    expect(h.startsWith("https://wa.me/?text=")).toBe(true);
    expect(decodeURIComponent(h.split("text=")[1])).toBe(
      "Accountant · Lahore, Pakistan\nhttps://vouch-jobs.com/jobs/accountant-12",
    );
    expect(decodeURIComponent(whatsappShareHref("Accountant", null, "https://x.test/j").split("text=")[1])).toBe(
      "Accountant\nhttps://x.test/j",
    );
  });
  it("apply opens a chat with the pre-filled message", () => {
    const h = applyHref("whatsapp", "+92 300 765-4321", "Sales Executive")!;
    expect(h.startsWith("https://wa.me/923007654321?text=")).toBe(true);
    expect(decodeURIComponent(h.split("text=")[1])).toBe(
      "Hello, I saw this job on Vouch: Sales Executive. I'd like to apply.",
    );
  });
});
