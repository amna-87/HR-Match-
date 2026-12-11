import { describe, expect, it } from "vitest";
import { buildAnonymousSummary, cityOnly, experienceRange, scrubText } from "@/lib/network/summary";

const person = {
  full_name: "Ayesha Khan",
  headline: "Senior Sales Executive at Nestlé Pakistan",
  latest_title: "Senior Sales Executive",
  latest_employer: "Nestlé Pakistan",
  location: "House 12, Street 4, DHA Phase 5, Lahore, Pakistan",
  experience_years: 6,
  skills: [
    "field sales",
    "fmcg",
    "crm",
    "negotiation",
    "excel",
    "b2b sales",
    "team leadership",
    "forecasting",
    "extra",
  ],
  languages: ["English", "Urdu"],
  experiences: [
    { title: "Sales Executive", company: "Unilever" },
    { title: "Senior Sales Executive", company: "Nestlé Pakistan" },
  ],
  education: [{ institution: "LUMS", degree: "MBA", field: "Marketing" }],
};

describe("network anonymous summary (spec section 5)", () => {
  it("scrubs names, employers, universities, emails, phones and links from free text", () => {
    const t = scrubText(
      "Ayesha Khan led FMCG sales at Unilever and Nestlé Pakistan; MBA from LUMS. ayesha@mail.com +92 300 1234567 linkedin.com/in/ayesha",
      person,
    );
    for (const banned of ["Ayesha", "Khan", "Unilever", "Nestlé", "LUMS", "@", "1234567", "linkedin"])
      expect(t).not.toContain(banned);
    expect(t).toMatch(/FMCG sales/);
  });

  it("shows only coarse facts: title without employer, experience range, 8 skills, level, city", () => {
    const s = buildAnonymousSummary(person, "Matched on field sales, fmcg; 6 years experience at Unilever");
    expect(s).toMatchObject({
      title: "Senior Sales Executive",
      experience: "5-8 years",
      education: "Master's degree",
      city: "Lahore",
      languages: ["English", "Urdu"],
    });
    expect(s.skills).toHaveLength(8);
    expect(s.reason).not.toContain("Unilever");
    expect(s.reason).toContain("5-8 years experience");
    expect(s.reason).not.toMatch(/\b6 years/);
    expect(JSON.stringify(s)).not.toMatch(/Ayesha|Khan|Nestl|LUMS|House 12|Street 4|DHA/);
  });

  it("city only, never a street; experience ranges", () => {
    expect(cityOnly("Karachi, Pakistan")).toBe("Karachi");
    expect(cityOnly("Flat 3, Block B, Gulshan, Karachi, Pakistan")).toBe("Karachi");
    expect(cityOnly(null)).toBeNull();
    expect(experienceRange(0.5)).toBe("Under 1 year");
    expect(experienceRange(2)).toBe("1-3 years");
    expect(experienceRange(15)).toBe("12+ years");
  });
});
