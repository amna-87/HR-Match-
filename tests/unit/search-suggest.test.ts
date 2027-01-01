// D-055: job-title suggestions for the search box.
import { describe, expect, it } from "vitest";
import { cleanQuery, COMMON_ROLES, rankSuggestions } from "@/lib/search/suggest";
import { MAX_SERVER_RESUME_BYTES, validateResumeFile } from "@/lib/parsing/extract-text";

describe("search suggestions", () => {
  it("offers common titles even when no live job matches", () => {
    expect(rankSuggestions("graph", []).map((s) => s.label)).toContain("Graphic Designer");
    expect(rankSuggestions("video", []).map((s) => s.label)).toEqual(["Video Editor", "Videographer"]);
  });

  it("puts live titles first, grouped case-insensitively with counts", () => {
    const out = rankSuggestions("designer", ["Graphic Designer", "graphic designer", "Product Designer", "Cook"]);
    expect(out[0]).toEqual({ label: "Graphic Designer", count: 2 });
    expect(out[1]).toEqual({ label: "Product Designer", count: 1 });
    // a common title already covered by a live one is not repeated
    expect(out.filter((s) => s.label === "Graphic Designer")).toHaveLength(1);
    expect(out.find((s) => s.label === "Interior Designer")?.count).toBe(0);
  });

  it("matches word starts and multi-word queries, not the middle of words", () => {
    expect(rankSuggestions("eng", ["Senior Software Engineer"])[0].label).toBe("Senior Software Engineer");
    expect(rankSuggestions("soft eng", ["Senior Software Engineer"])[0].label).toBe("Senior Software Engineer");
    expect(rankSuggestions("ngineer", ["Software Engineer"])).toEqual([]);
  });

  it("keeps room for common titles when many live titles match", () => {
    const live = Array.from({ length: 20 }, (_, i) => `Teacher Role ${i}`);
    const out = rankSuggestions("teach", live);
    expect(out).toHaveLength(8);
    expect(out.slice(-2).map((s) => s.label)).toEqual(["Teacher", "Teaching Assistant"]);
  });

  it("ignores very short queries and strips filter characters", () => {
    expect(rankSuggestions("a", ["Accountant"])).toEqual([]);
    expect(cleanQuery("graphic,designer(%*)")).toBe("graphic designer");
    expect(cleanQuery("C++ / C#")).toBe("C++ / C#");
    expect(COMMON_ROLES.length).toBeGreaterThan(50);
  });
});

describe("resume size on the server upload path", () => {
  it("caps candidate uploads at 4 MB, below Vercel's 4.5 MB request limit", () => {
    const pdf = new Uint8Array(MAX_SERVER_RESUME_BYTES + 1);
    pdf.set([0x25, 0x50, 0x44, 0x46]);
    expect(validateResumeFile("cv.pdf", pdf, MAX_SERVER_RESUME_BYTES)).toEqual({
      ok: false,
      error: "The file is larger than 4 MB.",
    });
    expect(validateResumeFile("cv.pdf", pdf).ok).toBe(true); // the 5 MB default still applies elsewhere
  });
});
