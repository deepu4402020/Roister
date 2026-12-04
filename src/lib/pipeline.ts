import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { campaigns, companies, leads, type Campaign } from "@/db/schema";
import { cleanCompanyName, cleanFirstName } from "./cleaning";
import {
  extractPdfText,
  generatePromptsFromIcp,
  runWithConcurrency,
  scoreCompanyBatch,
  scoreTitleBatch,
  type CompanyScoringInput,
  type TitleScoringInput,
} from "./llm";
import { evaluatePostFitEmailChecks } from "./post-fit";
import { parseAndPreprocessCsv } from "./preprocessing";

const DB_INSERT_CHUNK_SIZE = 400;
const COMPANIES_PER_STEP = 80; // 4 batches of 20 companies in parallel per step call
const COMPANY_BATCH_SIZE = 20;
const TITLES_PER_STEP = 160; // 4 batches of 40 unique titles in parallel per step call
const TITLE_BATCH_SIZE = 40;

function chunkArray<T>(arr: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}

function buildCompanyKey(
  companyDomain: string,
  companyName: string,
  rowNumber: number
): string {
  if (companyDomain) return `dom:${companyDomain.toLowerCase()}`;
  const norm = companyName.trim().toLowerCase().replace(/\s+/g, " ");
  if (norm) return `name:${norm}`;
  return `row:${rowNumber}`;
}

export interface CreateCampaignInput {
  name: string;
  csvFilename: string;
  csvText: string;
  icpFilename: string;
  icpBuffer: ArrayBuffer;
}

/**
 * Create a campaign, run preprocessing, deduplicate companies, bulk-insert into Postgres,
 * extract ICP PDF text, and generate Company-Fit & Title-Fit prompts.
 */
export async function createAndInitializeCampaign(
  input: CreateCampaignInput
): Promise<Campaign> {
  const db = getDb();

  // 1. Parse and preprocess CSV
  const summary = parseAndPreprocessCsv(input.csvText);

  // 2. Extract ICP PDF text and generate prompts
  const icpText = await extractPdfText(input.icpBuffer);
  if (!icpText) {
    throw new Error("Could not extract text from the uploaded ICP PDF.");
  }
  const prompts = await generatePromptsFromIcp(icpText);

  // 3. Deduplicate companies for leads that passed preprocessing
  const uniqueCompaniesMap = new Map<
    string,
    {
      companyKey: string;
      name: string;
      cleanedName: string;
      website: string;
      domain: string;
      industry: string;
      industryTags: string;
      employeeCount: string;
      companySize: string;
      location: string;
      country: string;
      description: string;
      productsServices: string;
    }
  >();

  for (const lead of summary.leads) {
    if (lead.preprocessingStatus !== "passed") continue;
    const key = buildCompanyKey(
      lead.companyDomain,
      lead.companyName || lead.organization,
      lead.rowNumber
    );
    if (!uniqueCompaniesMap.has(key)) {
      const rawCompName = lead.companyName || lead.organization;
      uniqueCompaniesMap.set(key, {
        companyKey: key,
        name: rawCompName,
        cleanedName: cleanCompanyName(rawCompName),
        website: lead.companyWebsite,
        domain: lead.companyDomain,
        industry: lead.companyIndustry,
        industryTags: lead.companyIndustryTags,
        employeeCount: lead.companyEmployeeCount,
        companySize: lead.companySize,
        location: lead.companyLocation,
        country: lead.companyCountry || lead.country,
        description: lead.companyDescription,
        productsServices: lead.companyProductsServices,
      });
    }
  }

  const uniqueCompanies = Array.from(uniqueCompaniesMap.values());

  // 4. Create campaign row
  const [campaign] = await db
    .insert(campaigns)
    .values({
      name: input.name,
      status: uniqueCompanies.length > 0 ? "company_fit" : "completed",
      currentStep: uniqueCompanies.length > 0 ? "company_fit" : "finalize",
      progressPercent: uniqueCompanies.length > 0 ? 15 : 100,
      csvFilename: input.csvFilename,
      icpFilename: input.icpFilename,
      icpText,
      companyFitPrompt: prompts.companyFitPrompt,
      titleFitPrompt: prompts.titleFitPrompt,
      totalImported: summary.totalImported,
      parseErrors: summary.parseErrors,
      droppedBlankEmail: summary.droppedBlankEmail,
      droppedMalformedEmail: summary.droppedMalformedEmail,
      droppedDuplicateEmail: summary.droppedDuplicateEmail,
      remainingAfterPreprocessing: summary.remainingAfterPreprocessing,
      totalUniqueCompanies: uniqueCompanies.length,
    })
    .returning();

  // 5. Bulk insert companies and map key -> id
  const companyIdByKey = new Map<string, string>();
  for (const chunk of chunkArray(uniqueCompanies, DB_INSERT_CHUNK_SIZE)) {
    const inserted = await db
      .insert(companies)
      .values(
        chunk.map((c) => ({
          campaignId: campaign.id,
          ...c,
          fitStatus: "pending",
        }))
      )
      .returning({ id: companies.id, companyKey: companies.companyKey });

    for (const row of inserted) {
      companyIdByKey.set(row.companyKey, row.id);
    }
  }

  // 6. Bulk insert leads in chunks
  const leadValues = summary.leads.map((lead) => {
    const passed = lead.preprocessingStatus === "passed";
    const key = passed
      ? buildCompanyKey(
          lead.companyDomain,
          lead.companyName || lead.organization,
          lead.rowNumber
        )
      : "";
    const rawCompName = lead.companyName || lead.organization;

    return {
      campaignId: campaign.id,
      companyId: passed ? (companyIdByKey.get(key) ?? null) : null,
      rowNumber: lead.rowNumber,
      firstName: lead.firstName,
      lastName: lead.lastName,
      fullName: lead.fullName,
      cleanedFirstName: cleanFirstName(lead.firstName),
      title: lead.title,
      email: lead.email,
      emailDomain: lead.emailDomain,
      organization: lead.organization,
      companyName: rawCompName,
      cleanedCompanyName: cleanCompanyName(rawCompName),
      companyDomain: lead.companyDomain,
      seniority: lead.seniority,
      department: lead.department,
      linkedin: lead.linkedin,
      country: lead.country,
      city: lead.city,
      rawData: lead.rawData,
      preprocessingStatus: lead.preprocessingStatus,
      companyFit: passed ? "pending" : "skipped",
      titleFit: passed ? "pending" : "skipped",
      postFitStatus: passed ? "pending" : "skipped",
      finalQualified: false,
    };
  });

  for (const chunk of chunkArray(leadValues, DB_INSERT_CHUNK_SIZE)) {
    await db.insert(leads).values(chunk);
  }

  return campaign;
}

/**
 * Advance the qualification pipeline by one chunk/step.
 * Designed to be fast (<10s per call) so it never hits serverless timeouts even on large CSVs.
 */
export async function advanceCampaignStep(campaignId: string): Promise<Campaign> {
  const db = getDb();
  const [campaign] = await db
    .select()
    .from(campaigns)
    .where(eq(campaigns.id, campaignId));

  if (!campaign) {
    throw new Error("Campaign not found");
  }

  if (campaign.status === "completed" || campaign.status === "failed") {
    return campaign;
  }

  try {
    // PHASE 1: COMPANY FIT
    if (campaign.status === "company_fit") {
      const pendingCompanies = await db
        .select()
        .from(companies)
        .where(
          and(
            eq(companies.campaignId, campaignId),
            eq(companies.fitStatus, "pending")
          )
        )
        .limit(COMPANIES_PER_STEP);

      if (pendingCompanies.length > 0) {
        const batches = chunkArray(pendingCompanies, COMPANY_BATCH_SIZE);
        const prompt = campaign.companyFitPrompt || "";

        const batchResults = await runWithConcurrency(batches, 4, async (batch) => {
          const inputs: CompanyScoringInput[] = batch.map((c) => ({
            id: c.id,
            name: c.name || "",
            industry: c.industry || "",
            industryTags: c.industryTags || "",
            employeeCount: c.employeeCount || "",
            companySize: c.companySize || "",
            location: c.location || "",
            country: c.country || "",
            description: c.description || "",
            productsServices: c.productsServices || "",
          }));
          return scoreCompanyBatch(inputs, prompt);
        });

        const flatResults = batchResults.flat();
        const fitIds: string[] = [];
        const noFitIds: string[] = [];

        for (const res of flatResults) {
          if (res.fit === "fit") fitIds.push(res.id);
          else noFitIds.push(res.id);
        }

        // Update companies & propagate to leads in bulk
        await Promise.all(
          flatResults.map((res) =>
            db
              .update(companies)
              .set({ fitStatus: res.fit, fitReason: res.reason })
              .where(eq(companies.id, res.id))
          )
        );

        if (fitIds.length > 0) {
          await db
            .update(leads)
            .set({ companyFit: "fit" })
            .where(
              and(
                eq(leads.campaignId, campaignId),
                inArray(leads.companyId, fitIds)
              )
            );
        }
        if (noFitIds.length > 0) {
          await db
            .update(leads)
            .set({
              companyFit: "no_fit",
              titleFit: "skipped",
              postFitStatus: "skipped",
            })
            .where(
              and(
                eq(leads.campaignId, campaignId),
                inArray(leads.companyId, noFitIds)
              )
            );
        }

        const newCompaniesScored =
          campaign.companiesScored + flatResults.length;
        const pct =
          campaign.totalUniqueCompanies > 0
            ? 15 +
              Math.round(
                (newCompaniesScored / campaign.totalUniqueCompanies) * 40
              )
            : 55;

        const [updated] = await db
          .update(campaigns)
          .set({
            companiesScored: newCompaniesScored,
            progressPercent: Math.min(55, pct),
            updatedAt: new Date(),
          })
          .where(eq(campaigns.id, campaignId))
          .returning();

        return updated;
      }

      // No more pending companies -> compute companyFitCount / companyNoFitCount and move to title_fit
      const [{ fitCount, noFitCount }] = await db
        .select({
          fitCount: sql<number>`count(*) filter (where ${leads.companyFit} = 'fit')::int`,
          noFitCount: sql<number>`count(*) filter (where ${leads.companyFit} = 'no_fit')::int`,
        })
        .from(leads)
        .where(eq(leads.campaignId, campaignId));

      const nextStatus = fitCount > 0 ? "title_fit" : "post_fit";
      const nextStep = fitCount > 0 ? "title_fit" : "finalize";

      const [updated] = await db
        .update(campaigns)
        .set({
          status: nextStatus,
          currentStep: nextStep,
          companyFitCount: fitCount,
          companyNoFitCount: noFitCount,
          totalTitlesToScore: fitCount,
          progressPercent: fitCount > 0 ? 55 : 90,
          updatedAt: new Date(),
        })
        .where(eq(campaigns.id, campaignId))
        .returning();

      return updated;
    }

    // PHASE 2: TITLE FIT
    if (campaign.status === "title_fit") {
      const pendingLeads = await db
        .select({
          id: leads.id,
          title: leads.title,
          seniority: leads.seniority,
          department: leads.department,
        })
        .from(leads)
        .where(
          and(
            eq(leads.campaignId, campaignId),
            eq(leads.companyFit, "fit"),
            eq(leads.titleFit, "pending")
          )
        )
        .limit(TITLES_PER_STEP * 2);

      if (pendingLeads.length > 0) {
        // Deduplicate by (title, seniority, department) within this chunk for speed
        const uniqueMap = new Map<
          string,
          { input: TitleScoringInput; leadIds: string[] }
        >();

        for (const l of pendingLeads) {
          const t = (l.title || "").trim();
          const s = (l.seniority || "").trim();
          const d = (l.department || "").trim();
          const key = `${t.toLowerCase()}||${s.toLowerCase()}||${d.toLowerCase()}`;
          const existing = uniqueMap.get(key);
          if (existing) {
            existing.leadIds.push(l.id);
          } else {
            uniqueMap.set(key, {
              input: { key, title: t, seniority: s, department: d },
              leadIds: [l.id],
            });
          }
        }

        const uniqueEntries = Array.from(uniqueMap.values());
        const batches = chunkArray(
          uniqueEntries.map((u) => u.input),
          TITLE_BATCH_SIZE
        );
        const prompt = campaign.titleFitPrompt || "";

        const batchResults = await runWithConcurrency(batches, 4, async (batch) =>
          scoreTitleBatch(batch, prompt)
        );

        const fitLeadIds: string[] = [];
        const noFitLeadIds: string[] = [];

        for (const res of batchResults.flat()) {
          const entry = uniqueMap.get(res.key);
          if (!entry) continue;
          if (res.fit === "fit") {
            fitLeadIds.push(...entry.leadIds);
          } else {
            noFitLeadIds.push(...entry.leadIds);
          }
        }

        if (fitLeadIds.length > 0) {
          await db
            .update(leads)
            .set({ titleFit: "fit" })
            .where(inArray(leads.id, fitLeadIds));
        }
        if (noFitLeadIds.length > 0) {
          await db
            .update(leads)
            .set({ titleFit: "no_fit", postFitStatus: "skipped" })
            .where(inArray(leads.id, noFitLeadIds));
        }

        const newTitlesScored = campaign.titlesScored + pendingLeads.length;
        const pct =
          campaign.totalTitlesToScore > 0
            ? 55 +
              Math.round(
                (newTitlesScored / campaign.totalTitlesToScore) * 35
              )
            : 90;

        const [updated] = await db
          .update(campaigns)
          .set({
            titlesScored: newTitlesScored,
            progressPercent: Math.min(90, pct),
            updatedAt: new Date(),
          })
          .where(eq(campaigns.id, campaignId))
          .returning();

        return updated;
      }

      // Compute title fit counts and move to post_fit
      const [{ tFit, tNoFit }] = await db
        .select({
          tFit: sql<number>`count(*) filter (where ${leads.titleFit} = 'fit')::int`,
          tNoFit: sql<number>`count(*) filter (where ${leads.titleFit} = 'no_fit')::int`,
        })
        .from(leads)
        .where(eq(leads.campaignId, campaignId));

      const [updated] = await db
        .update(campaigns)
        .set({
          status: "post_fit",
          currentStep: "finalize",
          titleFitCount: tFit,
          titleNoFitCount: tNoFit,
          progressPercent: 92,
          updatedAt: new Date(),
        })
        .where(eq(campaigns.id, campaignId))
        .returning();

      return updated;
    }

    // PHASE 3: POST-FIT CHECKS, NAME CLEANING & FINALIZE
    if (campaign.status === "post_fit") {
      const candidateLeads = await db
        .select({
          id: leads.id,
          emailDomain: leads.emailDomain,
          companyDomain: leads.companyDomain,
        })
        .from(leads)
        .where(
          and(
            eq(leads.campaignId, campaignId),
            eq(leads.companyFit, "fit"),
            eq(leads.titleFit, "fit")
          )
        );

      const passedIds: string[] = [];
      const personalEmailIds: string[] = [];
      const domainMismatchIds: string[] = [];

      for (const l of candidateLeads) {
        const result = evaluatePostFitEmailChecks(
          l.emailDomain || "",
          l.companyDomain || ""
        );
        if (result === "passed") passedIds.push(l.id);
        else if (result === "dropped_personal_email") personalEmailIds.push(l.id);
        else domainMismatchIds.push(l.id);
      }

      for (const chunk of chunkArray(passedIds, DB_INSERT_CHUNK_SIZE)) {
        await db
          .update(leads)
          .set({ postFitStatus: "passed", finalQualified: true })
          .where(inArray(leads.id, chunk));
      }
      for (const chunk of chunkArray(personalEmailIds, DB_INSERT_CHUNK_SIZE)) {
        await db
          .update(leads)
          .set({
            postFitStatus: "dropped_personal_email",
            finalQualified: false,
          })
          .where(inArray(leads.id, chunk));
      }
      for (const chunk of chunkArray(domainMismatchIds, DB_INSERT_CHUNK_SIZE)) {
        await db
          .update(leads)
          .set({
            postFitStatus: "dropped_domain_mismatch",
            finalQualified: false,
          })
          .where(inArray(leads.id, chunk));
      }

      const [updated] = await db
        .update(campaigns)
        .set({
          status: "completed",
          currentStep: "finalize",
          progressPercent: 100,
          droppedPersonalEmail: personalEmailIds.length,
          droppedDomainMismatch: domainMismatchIds.length,
          finalQualifiedCount: passedIds.length,
          updatedAt: new Date(),
        })
        .where(eq(campaigns.id, campaignId))
        .returning();

      return updated;
    }

    return campaign;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Pipeline step failed";
    const [failed] = await db
      .update(campaigns)
      .set({
        status: "failed",
        errorMessage: message,
        updatedAt: new Date(),
      })
      .where(eq(campaigns.id, campaignId))
      .returning();
    return failed;
  }
}
