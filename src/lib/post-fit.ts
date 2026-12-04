export const PUBLIC_EMAIL_PROVIDERS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "ymail.com",
  "hotmail.com",
  "outlook.com",
  "live.com",
  "msn.com",
  "icloud.com",
  "me.com",
  "aol.com",
  "protonmail.com",
  "proton.me",
]);

const MULTI_PART_TLDS = new Set([
  "co.uk",
  "org.uk",
  "ac.uk",
  "com.au",
  "net.au",
  "co.in",
  "co.jp",
  "co.nz",
  "com.br",
  "com.sg",
  "co.za",
  "com.mx",
  "co.il",
]);

/**
 * Extract the registrable domain (e.g. "mail.acme.co.uk" -> "acme.co.uk")
 * and the brand/SLD label (e.g. "acme.io" -> "acme").
 */
export function parseDomainParts(domain: string): {
  registrable: string;
  brandLabel: string;
} {
  const clean = domain.trim().toLowerCase().replace(/^www\./, "");
  if (!clean) return { registrable: "", brandLabel: "" };

  const parts = clean.split(".").filter(Boolean);
  if (parts.length < 2) {
    return { registrable: clean, brandLabel: clean };
  }

  const lastTwo = `${parts[parts.length - 2]}.${parts[parts.length - 1]}`;
  if (parts.length >= 3 && MULTI_PART_TLDS.has(lastTwo)) {
    const registrable = `${parts[parts.length - 3]}.${lastTwo}`;
    return { registrable, brandLabel: parts[parts.length - 3] };
  }

  const registrable = lastTwo;
  return { registrable, brandLabel: parts[parts.length - 2] };
}

/**
 * Check whether an email domain is a personal/public mailbox provider.
 * Exception: if the company domain itself is that same provider (e.g. jane@gmail.com at gmail.com).
 */
export function isPersonalEmailDisqualified(
  emailDomain: string,
  companyDomain: string
): boolean {
  const eDomain = emailDomain.trim().toLowerCase();
  const cDomain = companyDomain.trim().toLowerCase();

  if (!eDomain) return true;
  if (!PUBLIC_EMAIL_PROVIDERS.has(eDomain)) return false;

  // Exception: company domain is the same as the email provider
  if (cDomain && (cDomain === eDomain || parseDomainParts(cDomain).registrable === eDomain)) {
    return false;
  }

  return true;
}

/**
 * Check whether the email domain belongs to the company.
 * Allows reasonable domain variations, including different TLDs for the same company
 * (e.g. pat@acme.io with company acme.com -> true) and subdomains (e.g. mail.acme.com -> true).
 */
export function isEmailDomainMatchingCompany(
  emailDomain: string,
  companyDomain: string
): boolean {
  const eDomain = emailDomain.trim().toLowerCase();
  const cDomain = companyDomain.trim().toLowerCase();

  if (!eDomain) return false;
  // If no company domain is provided in the CSV, we cannot flag a domain mismatch
  if (!cDomain) return true;

  const eParts = parseDomainParts(eDomain);
  const cParts = parseDomainParts(cDomain);

  if (eParts.registrable === cParts.registrable) {
    return true;
  }

  // Allow different TLDs for the same company brand label (e.g. acme.io vs acme.com)
  if (eParts.brandLabel && eParts.brandLabel === cParts.brandLabel) {
    return true;
  }

  return false;
}

export type PostFitCheckResult =
  | "passed"
  | "dropped_personal_email"
  | "dropped_domain_mismatch";

export function evaluatePostFitEmailChecks(
  emailDomain: string,
  companyDomain: string
): PostFitCheckResult {
  if (isPersonalEmailDisqualified(emailDomain, companyDomain)) {
    return "dropped_personal_email";
  }
  if (!isEmailDomainMatchingCompany(emailDomain, companyDomain)) {
    return "dropped_domain_mismatch";
  }
  return "passed";
}
