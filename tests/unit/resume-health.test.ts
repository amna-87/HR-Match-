// Feature pack §7 (D-052): rule checks give specific tips, never invent experience, and only
// mention personal details to suggest removing them.
import { describe, expect, it } from "vitest";
import { healthScore, orderTips, ruleTips, type ResumeFacts } from "@/lib/resume-health/rules";

const base: ResumeFacts = {
  text: "",
  hasEmail: true,
  hasPhone: true,
  headline: "Accountant",
  summary: "Accountant with five years in audit and month-end close for retail and manufacturing companies.",
  skills: ["excel", "audit", "month-end close", "quickbooks", "reconciliation", "ifrs"],
  experiences: [
    {
      title: "Accountant",
      company: "A",
      start_date: "2021-01",
      end_date: null,
      is_current: true,
      description:
        "Led month-end close for 3 entities.\nReduced audit findings by 40%.\nBuilt reconciliation templates in Excel.",
    },
    {
      title: "Junior Accountant",
      company: "B",
      start_date: "2018-01",
      end_date: "2020-12",
      is_current: false,
      description: "Prepared audit schedules for 12 clients using IFRS and QuickBooks.",
    },
  ],
  target: null,
};

describe("resume health rules", () => {
  it("a complete, specific resume gets few or no tips and a high score", () => {
    const tips = ruleTips(base);
    expect(tips).toEqual([]);
    expect(healthScore(tips)).toBe(100);
  });
  it("flags missing contact, dates, results and weak openers", () => {
    const tips = ruleTips({
      ...base,
      hasEmail: false,
      summary: null,
      experiences: [
        {
          title: "Clerk",
          company: "C",
          start_date: null,
          end_date: null,
          is_current: false,
          description: "Responsible for filing.\nResponsible for data entry.\nDuties included answering calls.",
        },
      ],
    });
    const text = tips.map((t) => t.tip).join(" | ");
    expect(text).toMatch(/Add an email address/);
    expect(text).toMatch(/Add start and end dates/);
    expect(text).toMatch(/action verbs/);
    expect(text).toMatch(/numbers/);
    expect(text).toMatch(/summary/);
    expect(healthScore(tips)).toBeLessThan(70);
  });
  it("names missing target-role skills as 'if you have used', never as something to claim", () => {
    const tips = ruleTips({
      ...base,
      target: { label: "Financial Analyst", skills: ["Excel", "Power BI", "Forecasting"] },
    });
    const t = tips.find((x) => x.category === "skills")!;
    expect(t.tip).toContain("Power BI, forecasting".toLowerCase().replace("power bi", "power bi"));
    expect(t.tip).toMatch(/If you have used any of these/);
    expect(t.tip).toMatch(/Don't add skills you don't have/);
    expect(t.tip).not.toMatch(/\bexcel\b/);
  });
  it("suggests removing date of birth, ID number, marital status and religion, and only in the safety section", () => {
    const tips = ruleTips({
      ...base,
      text:
        "Date of Birth: 01-02-1990\nCNIC: 35202-1234567-1\nMarital Status: Married\nReligion: Islam\n" +
        "word ".repeat(300),
    });
    const safety = tips.filter((t) => t.category === "safety");
    expect(safety).toHaveLength(1);
    expect(safety[0].tip).toMatch(/date of birth, your national ID number, your marital status and your religion/);
    expect(safety[0].tip).toMatch(/^Consider removing/);
    const others = tips
      .filter((t) => t.category !== "safety")
      .map((t) => t.tip)
      .join(" ");
    expect(others).not.toMatch(/\b(age|gender|religion|married|nationality|photo)\b/i);
  });
  it("orders by priority and drops duplicates", () => {
    const o = orderTips([
      { category: "readability", priority: "low", tip: "A" },
      { category: "content", priority: "high", tip: "Show results with numbers." },
      { category: "content", priority: "high", tip: "Show results with numbers!" },
    ]);
    expect(o.map((t) => t.priority)).toEqual(["high", "low"]);
  });
});
