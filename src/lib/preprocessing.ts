import Papa from "papaparse";

export interface ParsedLeadRow {
  rowNumber: number;
  firstName: string;
  lastName: string;
  fullName: string;
  title: string;
  email: string;
  organization: string;
  companyName: string;
  companyWebsite: string;
  companyDomain: string;
  companyIndustry: string;
  companyIndustryTags: string;
  companyEmployeeCount: string;
  companySize: string;
  companyLocation: string;
  companyCountry: string;
  companyDescription: string;
  companyProductsServices: string;
  seniority: string;
  department: string;
  linkedin: string;
  country: string;
  city: string;
  rawData: Record<string, string>;
}

export type PreprocessingStatus =
  | "passed"
  | "dropped_blank_email"
  | "dropped_malformed_email"
  | "dropped_duplicate_email"
  | "parse_error";

export interface PreprocessedLead extends ParsedLeadRow {
  emailDomain: string;
  preprocessingStatus: PreprocessingStatus;
}

export interface PreprocessingSummary {
  totalImported: number;
  parseErrors: number;
  droppedBlankEmail: number;
  droppedMalformedEmail: number;
  droppedDuplicateEmail: number;
  remainingAfterPreprocessing: number;
  leads: PreprocessedLead[];
}

const EMAIL_RE =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

export function isValidEmail(email: string): boolean {
  const trimmed = email.trim();
  if (!trimmed || trimmed.length > 254) return false;
  return EMAIL_RE.test(trimmed);
}

export function extractDomainFromEmail(email: string): string {
  const idx = email.lastIndexOf("@");
  if (idx === -1) return "";
  return email.slice(idx + 1).trim().toLowerCase();
}

export function extractDomainFromUrl(urlOrDomain: string | null | undefined): string {
  if (!urlOrDomain) return "";
  let s = urlOrDomain.trim().toLowerCase();
  if (!s) return "";
  // Add protocol if missing so URL() parses it
  if (!/^https?:\/\//i.test(s)) {
    s = `https://${s}`;
  }
  try {
    const parsed = new URL(s);
    return parsed.hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return urlOrDomain
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .split("/")[0]
      .split("?")[0];
  }
}

function getField(row: Record<string, string>, ...candidates: string[]): string {
  for (const key of candidates) {
    if (row[key] !== undefined && row[key] !== null) {
      return String(row[key]).trim();
    }
  }
  // Case-insensitive fallback
  const lowerMap = new Map<string, string>();
  for (const [k, v] of Object.entries(row)) {
    lowerMap.set(k.trim().toLowerCase(), v);
  }
  for (const key of candidates) {
    const val = lowerMap.get(key.toLowerCase());
    if (val !== undefined && val !== null) {
      return String(val).trim();
    }
  }
  return "";
}

/**
 * Parse and preprocess a leads CSV string.
 * - Handles BOM, quoted multiline cells, and malformed rows gracefully.
 * - Checks blank emails, malformed emails, and duplicate emails (case-insensitive).
 */
export function parseAndPreprocessCsv(csvText: string): PreprocessingSummary {
  const cleanCsv = csvText.replace(/^\uFEFF/, "");

  const parsed = Papa.parse<Record<string, string>>(cleanCsv, {
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: (h) => h.trim(),
  });

  // Track row indices with structural parse errors
  const errorRowIndices = new Set<number>();
  for (const err of parsed.errors) {
    if (typeof err.row === "number") {
      errorRowIndices.add(err.row);
    }
  }

  const seenEmails = new Set<string>();
  const leads: PreprocessedLead[] = [];

  let totalImported = 0;
  let parseErrors = 0;
  let droppedBlankEmail = 0;
  let droppedMalformedEmail = 0;
  let droppedDuplicateEmail = 0;
  let remainingAfterPreprocessing = 0;

  for (let i = 0; i < parsed.data.length; i++) {
    const row = parsed.data[i];
    if (!row || typeof row !== "object") {
      totalImported++;
      parseErrors++;
      continue;
    }

    totalImported++;
    const rowNumber = i + 1;

    if (errorRowIndices.has(i) && !getField(row, "Email", "email")) {
      parseErrors++;
      leads.push({
        rowNumber,
        firstName: "",
        lastName: "",
        fullName: "",
        title: "",
        email: "",
        emailDomain: "",
        organization: "",
        companyName: "",
        companyWebsite: "",
        companyDomain: "",
        companyIndustry: "",
        companyIndustryTags: "",
        companyEmployeeCount: "",
        companySize: "",
        companyLocation: "",
        companyCountry: "",
        companyDescription: "",
        companyProductsServices: "",
        seniority: "",
        department: "",
        linkedin: "",
        country: "",
        city: "",
        rawData: row,
        preprocessingStatus: "parse_error",
      });
      continue;
    }

    const emailRaw = getField(row, "Email", "email", "Email Address", "Work Email");
    const email = emailRaw.trim();
    const emailNormalized = email.toLowerCase();

    const companyWebsite = getField(row, "Company Website", "Website", "Company Domain", "Domain");
    const companyDomain = extractDomainFromUrl(companyWebsite);
    const companyName = getField(row, "Company Name", "Organization", "Company", "Company Name for Emails");

    const baseLead: ParsedLeadRow = {
      rowNumber,
      firstName: getField(row, "First Name", "firstName", "FirstName"),
      lastName: getField(row, "Last Name", "lastName", "LastName"),
      fullName: getField(row, "Full Name", "fullName", "Name"),
      title: getField(row, "Title", "Job Title", "title"),
      email,
      organization: getField(row, "Organization", "Company Name", "Company"),
      companyName,
      companyWebsite,
      companyDomain,
      companyIndustry: getField(row, "Company Industry", "Industry"),
      companyIndustryTags: getField(row, "Company Industry Tags", "Industry Tags"),
      companyEmployeeCount: getField(row, "Company Employee Count", "Employee Count", "Employees"),
      companySize: getField(row, "Company Size", "Size"),
      companyLocation: getField(row, "Company Location", "Location"),
      companyCountry: getField(row, "Company Country"),
      companyDescription: getField(row, "Company Description", "Description", "Company SEO Description"),
      companyProductsServices: getField(row, "Company Product and Services", "Products and Services"),
      seniority: getField(row, "Seniority"),
      department: getField(row, "Department"),
      linkedin: getField(row, "LinkedIn", "LinkedIn URL"),
      country: getField(row, "Country"),
      city: getField(row, "City"),
      rawData: row,
    };

    let status: PreprocessingStatus = "passed";
    if (!email) {
      status = "dropped_blank_email";
      droppedBlankEmail++;
    } else if (!isValidEmail(email)) {
      status = "dropped_malformed_email";
      droppedMalformedEmail++;
    } else if (seenEmails.has(emailNormalized)) {
      status = "dropped_duplicate_email";
      droppedDuplicateEmail++;
    } else {
      seenEmails.add(emailNormalized);
      remainingAfterPreprocessing++;
    }

    leads.push({
      ...baseLead,
      emailDomain: status === "passed" ? extractDomainFromEmail(email) : "",
      preprocessingStatus: status,
    });
  }

  return {
    totalImported,
    parseErrors,
    droppedBlankEmail,
    droppedMalformedEmail,
    droppedDuplicateEmail,
    remainingAfterPreprocessing,
    leads,
  };
}
