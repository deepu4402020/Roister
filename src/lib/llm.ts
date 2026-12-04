import { GoogleGenAI, Type } from "@google/genai";
import { extractText } from "unpdf";

const DEFAULT_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY environment variable is not set. Please add it to your .env.local or deployment environment."
    );
  }
  return new GoogleGenAI({ apiKey });
}

async function withRetry<T>(fn: () => Promise<T>, retries = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        const delayMs = 800 * Math.pow(2, attempt) + Math.random() * 300;
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }
  throw lastError;
}

export async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIndex = 0;

  async function runWorker() {
    while (nextIndex < items.length) {
      const current = nextIndex++;
      results[current] = await worker(items[current], current);
    }
  }

  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    () => runWorker()
  );
  await Promise.all(workers);
  return results;
}

export async function extractPdfText(pdfBuffer: ArrayBuffer): Promise<string> {
  const result = await extractText(new Uint8Array(pdfBuffer), {
    mergePages: true,
  });
  return (result.text || "").trim();
}

export interface GeneratedPrompts {
  companyFitPrompt: string;
  titleFitPrompt: string;
}

/**
 * Generate Company-Fit and Title-Fit evaluation prompts from the extracted ICP PDF text.
 */
export async function generatePromptsFromIcp(
  icpText: string
): Promise<GeneratedPrompts> {
  const ai = getClient();

  const response = await withRetry(() =>
    ai.models.generateContent({
      model: DEFAULT_MODEL,
      contents: `You are an expert B2B outbound sales strategist at Roister.
Analyze the following Ideal Customer Profile (ICP) document and generate two clear, structured evaluation prompts:

1. "companyFitPrompt": Instructions for an AI evaluator to classify whether a company is a "fit" or "no_fit" based on its name, industry, industry tags, employee count/size, location/country, description, and products/services. Include target segments, headcount ranges, target geographies, positive signals, and disqualifying signals from the ICP.

2. "titleFitPrompt": Instructions for an AI evaluator to classify whether a contact's job title (along with seniority and department if provided) is a "fit" or "no_fit" based on the target decision-makers (primary and secondary buyer titles) defined in the ICP. Include guidance on equivalent/closely related titles vs irrelevant roles.

ICP DOCUMENT:
"""
${icpText.slice(0, 24000)}
"""`,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            companyFitPrompt: { type: Type.STRING },
            titleFitPrompt: { type: Type.STRING },
          },
          required: ["companyFitPrompt", "titleFitPrompt"],
        },
        temperature: 0.2,
      },
    })
  );

  const text = response.text || "{}";
  const parsed = JSON.parse(text) as Partial<GeneratedPrompts>;
  if (!parsed.companyFitPrompt || !parsed.titleFitPrompt) {
    throw new Error("Failed to generate valid prompts from the ICP PDF.");
  }

  return {
    companyFitPrompt: parsed.companyFitPrompt.trim(),
    titleFitPrompt: parsed.titleFitPrompt.trim(),
  };
}

export interface CompanyScoringInput {
  id: string;
  name: string;
  industry: string;
  industryTags: string;
  employeeCount: string;
  companySize: string;
  location: string;
  country: string;
  description: string;
  productsServices: string;
}

export interface CompanyScoringResult {
  id: string;
  fit: "fit" | "no_fit";
  reason: string;
}

/**
 * Score a batch of companies (recommended 15-25 per batch) against the companyFitPrompt.
 */
export async function scoreCompanyBatch(
  companies: CompanyScoringInput[],
  companyFitPrompt: string
): Promise<CompanyScoringResult[]> {
  if (companies.length === 0) return [];
  const ai = getClient();

  const compactCompanies = companies.map((c) => ({
    id: c.id,
    name: c.name,
    industry: c.industry,
    tags: c.industryTags.slice(0, 250),
    employees: c.employeeCount || c.companySize,
    location: c.country || c.location,
    description: c.description.slice(0, 600),
    products: c.productsServices.slice(0, 250),
  }));

  const response = await withRetry(() =>
    ai.models.generateContent({
      model: DEFAULT_MODEL,
      contents: `Evaluate each company below against the Company-Fit criteria.
Return a JSON array with one entry per company containing:
- "id": exact id from input
- "fit": "fit" or "no_fit"
- "reason": brief 1-sentence justification

COMPANY-FIT CRITERIA:
${companyFitPrompt}

COMPANIES TO EVALUATE:
${JSON.stringify(compactCompanies)}`,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              fit: { type: Type.STRING, enum: ["fit", "no_fit"] },
              reason: { type: Type.STRING },
            },
            required: ["id", "fit", "reason"],
          },
        },
        temperature: 0.1,
      },
    })
  );

  const text = response.text || "[]";
  const parsed = JSON.parse(text) as Array<{
    id: string;
    fit: string;
    reason?: string;
  }>;

  const byId = new Map<string, CompanyScoringResult>();
  for (const item of parsed) {
    byId.set(item.id, {
      id: item.id,
      fit: item.fit === "fit" ? "fit" : "no_fit",
      reason: item.reason || "",
    });
  }

  return companies.map(
    (c) =>
      byId.get(c.id) ?? {
        id: c.id,
        fit: "no_fit",
        reason: "Not returned by model",
      }
  );
}

export interface TitleScoringInput {
  key: string;
  title: string;
  seniority: string;
  department: string;
}

export interface TitleScoringResult {
  key: string;
  fit: "fit" | "no_fit";
}

/**
 * Score a batch of unique job titles (recommended 30-50 per batch) against the titleFitPrompt.
 */
export async function scoreTitleBatch(
  titles: TitleScoringInput[],
  titleFitPrompt: string
): Promise<TitleScoringResult[]> {
  if (titles.length === 0) return [];
  const ai = getClient();

  const response = await withRetry(() =>
    ai.models.generateContent({
      model: DEFAULT_MODEL,
      contents: `Evaluate each job title below against the Title-Fit criteria.
Return a JSON array with one entry per item containing:
- "key": exact key from input
- "fit": "fit" or "no_fit"

TITLE-FIT CRITERIA:
${titleFitPrompt}

JOB TITLES TO EVALUATE:
${JSON.stringify(titles)}`,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              key: { type: Type.STRING },
              fit: { type: Type.STRING, enum: ["fit", "no_fit"] },
            },
            required: ["key", "fit"],
          },
        },
        temperature: 0.1,
      },
    })
  );

  const text = response.text || "[]";
  const parsed = JSON.parse(text) as Array<{ key: string; fit: string }>;

  const byKey = new Map<string, "fit" | "no_fit">();
  for (const item of parsed) {
    byKey.set(item.key, item.fit === "fit" ? "fit" : "no_fit");
  }

  return titles.map((t) => ({
    key: t.key,
    fit: byKey.get(t.key) ?? "no_fit",
  }));
}
