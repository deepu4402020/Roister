import { and, asc, eq } from "drizzle-orm";
import Papa from "papaparse";
import { getDb } from "@/db";
import { campaigns, leads } from "@/db/schema";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const db = getDb();

    const [campaign] = await db
      .select({ name: campaigns.name })
      .from(campaigns)
      .where(eq(campaigns.id, id));

    if (!campaign) {
      return new Response("Campaign not found", { status: 404 });
    }

    const qualifiedLeads = await db
      .select()
      .from(leads)
      .where(and(eq(leads.campaignId, id), eq(leads.finalQualified, true)))
      .orderBy(asc(leads.rowNumber));

    const exportRows = qualifiedLeads.map((lead) => {
      const raw = lead.rawData || {};
      return {
        ...raw,
        "First Name": lead.cleanedFirstName || lead.firstName || "",
        "Last Name": lead.lastName || "",
        "Title": lead.title || "",
        "Email": lead.email || "",
        "Company Name": lead.cleanedCompanyName || lead.companyName || "",
        "Company Website": raw["Company Website"] || lead.companyDomain || "",
        "Company Fit": lead.companyFit,
        "Title Fit": lead.titleFit,
      };
    });

    const csv = Papa.unparse(exportRows);
    const safeName = campaign.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");

    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${safeName || "qualified"}-leads.csv"`,
      },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to export CSV";
    return new Response(message, { status: 500 });
  }
}
