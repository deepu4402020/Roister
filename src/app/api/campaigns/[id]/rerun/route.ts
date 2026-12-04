import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { campaigns, companies, leads } from "@/db/schema";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const db = getDb();

    const [campaign] = await db
      .select()
      .from(campaigns)
      .where(eq(campaigns.id, id));

    if (!campaign) {
      return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
    }

    // Reset companies to pending
    await db
      .update(companies)
      .set({ fitStatus: "pending", fitReason: null })
      .where(eq(companies.campaignId, id));

    // Reset preprocessed-passed leads to pending
    await db
      .update(leads)
      .set({
        companyFit: "pending",
        titleFit: "pending",
        postFitStatus: "pending",
        finalQualified: false,
      })
      .where(
        and(eq(leads.campaignId, id), eq(leads.preprocessingStatus, "passed"))
      );

    // Reset campaign progress and counters
    const [updated] = await db
      .update(campaigns)
      .set({
        status: campaign.totalUniqueCompanies > 0 ? "company_fit" : "completed",
        currentStep: campaign.totalUniqueCompanies > 0 ? "company_fit" : "finalize",
        progressPercent: campaign.totalUniqueCompanies > 0 ? 15 : 100,
        errorMessage: null,
        companyFitCount: 0,
        companyNoFitCount: 0,
        titleFitCount: 0,
        titleNoFitCount: 0,
        droppedPersonalEmail: 0,
        droppedDomainMismatch: 0,
        finalQualifiedCount: 0,
        companiesScored: 0,
        titlesScored: 0,
        totalTitlesToScore: 0,
        updatedAt: new Date(),
      })
      .where(eq(campaigns.id, id))
      .returning();

    return NextResponse.json({ campaign: updated });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to rerun campaign";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
