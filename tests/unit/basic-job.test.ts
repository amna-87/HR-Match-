import { describe, expect, it } from "vitest";
import { basicParseJob } from "@/lib/parsing/basic-job";

const S: Record<string, string> = {
  linkedin: `🚀 We're Hiring! 🚀

Brivonic is looking for a talented Business Developer to join our team in Lahore.

📍 Location: Lahore (On-site)
💼 Position: Business Developer
🕒 Job Type: Full-time
💰 Salary: PKR 80,000 - 120,000

Requirements:
- 2-3 years of experience in B2B sales
- Excellent communication skills
- Experience with CRM tools

📩 Send your CV to careers@brivonic.com with the subject "Business Developer"

#hiring #businessdevelopment #lahorejobs`,
  whatsapp: `*URGENT HIRING*
*Accountant Required*
Company: Al-Noor Traders
Location: Karachi, Pakistan
Experience: 1 to 3 years
Salary: Rs. 45k - 60k
Qualification: B.Com / ACCA part qualified
Interested candidates WhatsApp CV on 0321-4567890`,
  email: `Subject: Job Opening - Senior React Developer (Remote)

Hi all,

Northwind Labs is hiring a Senior React Developer. You will build our customer dashboard using React, TypeScript and Node.js.

Requirements: 5+ years with React, strong TypeScript, REST APIs
Compensation: $3,000 - $4,500 per month
Apply here: https://northwind.example.com/careers/react-dev`,
  plain: `Graphic Designer
We need a creative graphic designer for our marketing team in Islamabad. Hybrid, part time.
Skills: Photoshop, Illustrator, Canva
Apply at jobs@pixelhouse.pk`,
};

describe("offline job-post reader", () => {
  it("reads a typical WhatsApp post", () => {
    const j = basicParseJob(`📌 We're Hiring: Digital Marketing Executive
Company: Brightside Foods
Location: Lahore
Experience: 2+ years in Meta Ads and SEO
Full time, on-site
Interested candidates can WhatsApp their CV at +92 300 1234567`);
    expect(j.title).toBe("Digital Marketing Executive");
    expect(j.company_name).toBe("Brightside Foods");
    expect(j.location).toBe("Lahore");
    expect(j.apply_method).toBe("whatsapp");
    expect(j.apply_target).toBe("+92 300 1234567");
    expect(j.min_exp).toBe(2);
    expect(j.required_skills).toEqual(expect.arrayContaining(["meta ads", "seo"]));
    expect(j.employment_type).toBe("full_time");
    expect(j.description_summary).not.toContain("1234567");
  });

  it("prefers email, then link; detects remote and internships", () => {
    const j = basicParseJob("Acme is hiring a Remote Content Intern\nSend CV to jobs@acme.com\nhttps://acme.com/apply");
    expect(j.company_name).toBe("Acme");
    expect(j.apply_method).toBe("email");
    expect(j.apply_target).toBe("jobs@acme.com");
    expect(j.work_mode).toBe("remote");
    expect(j.employment_type).toBe("internship");
    const k = basicParseJob("Accountant\nApply here: https://careers.example.com/jobs/12.");
    expect(k).toMatchObject({ apply_method: "link", apply_target: "https://careers.example.com/jobs/12" });
  });

  it("reads a LinkedIn post with emoji labels, salary and a sentence title", () => {
    expect(basicParseJob(S.linkedin)).toMatchObject({
      title: "Business Developer",
      company_name: "Brivonic",
      location: "Lahore",
      work_mode: "onsite",
      employment_type: "full_time",
      min_exp: 2,
      max_exp: 3,
      salary_min: 80000,
      salary_max: 120000,
      salary_currency: "PKR",
      apply_method: "email",
      apply_target: "careers@brivonic.com",
    });
    const j = basicParseJob(S.linkedin);
    expect(j.description_summary).not.toMatch(/#hiring|careers@|Location:/);
    expect(j.required_skills).toEqual(expect.arrayContaining(["sales", "crm"]));
  });

  it("reads a WhatsApp post: 'Required' titles, Rs. 45k salaries, local numbers", () => {
    expect(basicParseJob(S.whatsapp)).toMatchObject({
      title: "Accountant",
      company_name: "Al-Noor Traders",
      location: "Karachi, Pakistan",
      min_exp: 1,
      max_exp: 3,
      salary_min: 45000,
      salary_max: 60000,
      salary_currency: "PKR",
      apply_method: "whatsapp",
      apply_target: "0321-4567890",
    });
  });

  it("reads an email: skips subject and greeting, finds remote, USD and the apply link", () => {
    const j = basicParseJob(S.email);
    expect(j).toMatchObject({
      title: "Senior React Developer",
      company_name: "Northwind Labs",
      work_mode: "remote",
      location: "Remote",
      min_exp: 5,
      salary_min: 3000,
      salary_max: 4500,
      salary_currency: "USD",
      apply_method: "link",
    });
    expect(j.description_summary).not.toMatch(/Subject|Hi all/);
    expect(j.required_skills).toEqual(expect.arrayContaining(["react", "typescript"]));
  });

  it("reads a plain post and takes the company from a company email domain", () => {
    expect(basicParseJob(S.plain)).toMatchObject({
      title: "Graphic Designer",
      company_name: "Pixelhouse",
      location: "Islamabad",
      work_mode: "hybrid",
      employment_type: "part_time",
      apply_target: "jobs@pixelhouse.pk",
    });
  });

  it("does not read salary figures as phone numbers", () => {
    const j = basicParseJob("Sales Officer\nSalary: 80,000 - 120,000 per month\nApply: https://jobs.example.com/1");
    expect(j.apply_method).toBe("link");
  });
});
