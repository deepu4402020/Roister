import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { cleanFirstName, cleanCompanyName } from "../cleaning";
import { evaluatePostFitEmailChecks } from "../post-fit";
import { parseAndPreprocessCsv } from "../preprocessing";

describe("Name Cleaning", () => {
  it("cleans first names with prefixes and emojis", () => {
    expect(cleanFirstName("Dr. Mary Ann")).toBe("Mary");
    expect(cleanFirstName("Jane Smith")).toBe("Jane Smith");
    expect(cleanFirstName("Dr. Jane")).toBe("Jane");
    expect(cleanFirstName("Prof. John")).toBe("John");
    expect(cleanFirstName("Professor Alice Bob")).toBe("Alice");
    expect(cleanFirstName("Mr. Tom")).toBe("Tom");
    expect(cleanFirstName("Mrs Sarah Lee")).toBe("Sarah");
    expect(cleanFirstName("Ms. Emily")).toBe("Emily");
    expect(cleanFirstName("Miss Clara")).toBe("Clara");
    expect(cleanFirstName("Sir Arthur Conan")).toBe("Arthur");
    expect(cleanFirstName("🚀 Jane Smith")).toBe("Jane");
  });

  it("cleans company names, suffixes, and headlines", () => {
    expect(cleanCompanyName("Forceget Supply Chain Logistics - Powered by AI")).toBe(
      "Forceget Supply Chain Logistics"
    );
    expect(cleanCompanyName("TFWW, Inc (TForce Worldwide)")).toBe("TForce Worldwide");
    expect(cleanCompanyName("Acme Inc")).toBe("Acme");
    expect(cleanCompanyName("Northwind LLC")).toBe("Northwind");
    expect(cleanCompanyName("Example Ltd.")).toBe("Example");
    expect(cleanCompanyName("Apex Pte. Ltd.")).toBe("Apex");
    expect(cleanCompanyName("Global Co., Ltd.")).toBe("Global");
    expect(cleanCompanyName("Beta LLP")).toBe("Beta");
  });
});

describe("Post-Fit Email Checks", () => {
  it("handles personal email providers and domain matching", () => {
    expect(evaluatePostFitEmailChecks("gmail.com", "acme.com")).toBe(
      "dropped_personal_email"
    );
    expect(evaluatePostFitEmailChecks("gmail.com", "gmail.com")).toBe("passed");
    expect(evaluatePostFitEmailChecks("otherco.com", "acme.com")).toBe(
      "dropped_domain_mismatch"
    );
    expect(evaluatePostFitEmailChecks("acme.io", "acme.com")).toBe("passed");
    expect(evaluatePostFitEmailChecks("acme.com", "acme.com")).toBe("passed");
    expect(evaluatePostFitEmailChecks("mail.acme.co.uk", "acme.com")).toBe("passed");
    expect(evaluatePostFitEmailChecks("proton.me", "acme.com")).toBe(
      "dropped_personal_email"
    );
  });
});

describe("CSV Preprocessing", () => {
  it("detects blank, malformed, and duplicate emails", () => {
    const csv = [
      "First Name,Last Name,Email,Company Name,Company Website,Title",
      "John,Doe,john@acme.com,Acme Inc,https://acme.com,CTO",
      "Jane,Doe,,Acme Inc,https://acme.com,CEO",
      "Bad,Email,not-an-email,Acme Inc,https://acme.com,VP",
      "Dup,Email,JOHN@acme.com,Acme Inc,https://acme.com,Manager",
    ].join("\n");

    const summary = parseAndPreprocessCsv(csv);
    expect(summary.totalImported).toBe(4);
    expect(summary.droppedBlankEmail).toBe(1);
    expect(summary.droppedMalformedEmail).toBe(1);
    expect(summary.droppedDuplicateEmail).toBe(1);
    expect(summary.remainingAfterPreprocessing).toBe(1);
  });

  it("parses the provided sample_leads.csv without crashing", () => {
    const samplePath = path.resolve(process.cwd(), "samples/sample_leads.csv");
    if (!fs.existsSync(samplePath)) return;
    const csvText = fs.readFileSync(samplePath, "utf8");
    const summary = parseAndPreprocessCsv(csvText);
    expect(summary.totalImported).toBeGreaterThan(50);
    expect(summary.remainingAfterPreprocessing).toBeGreaterThan(0);
    console.log("Sample CSV preprocessing stats:", {
      totalImported: summary.totalImported,
      parseErrors: summary.parseErrors,
      droppedBlankEmail: summary.droppedBlankEmail,
      droppedMalformedEmail: summary.droppedMalformedEmail,
      droppedDuplicateEmail: summary.droppedDuplicateEmail,
      remainingAfterPreprocessing: summary.remainingAfterPreprocessing,
    });
  });
});
