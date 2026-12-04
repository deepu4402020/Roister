import { and, asc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { leads } from "@/db/schema";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const { searchParams } = new URL(request.url);

    const page = Math.max(1, Number(searchParams.get("page") || "1"));
    const pageSize = Math.min(
      100,
      Math.max(10, Number(searchParams.get("pageSize") || "50"))
    );
    const companyFit = searchParams.get("companyFit") || "all";
    const titleFit = searchParams.get("titleFit") || "all";
    const status = searchParams.get("status") || "all";
    const search = (searchParams.get("search") || "").trim();

    const conditions: SQL[] = [eq(leads.campaignId, id)];

    if (companyFit !== "all") {
      conditions.push(eq(leads.companyFit, companyFit));
    }
    if (titleFit !== "all") {
      conditions.push(eq(leads.titleFit, titleFit));
    }
    if (status === "qualified") {
      conditions.push(eq(leads.finalQualified, true));
    } else if (status === "dropped_preprocessing") {
      conditions.push(
        sql`${leads.preprocessingStatus} <> 'passed'`
      );
    } else if (status === "dropped_post_fit") {
      conditions.push(
        or(
          eq(leads.postFitStatus, "dropped_personal_email"),
          eq(leads.postFitStatus, "dropped_domain_mismatch")
        )!
      );
    }

    if (search) {
      const pattern = `%${search}%`;
      conditions.push(
        or(
          ilike(leads.email, pattern),
          ilike(leads.cleanedFirstName, pattern),
          ilike(leads.cleanedCompanyName, pattern),
          ilike(leads.title, pattern)
        )!
      );
    }

    const whereClause = and(...conditions);
    const db = getDb();

    const [{ total }] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(leads)
      .where(whereClause);

    const rows = await db
      .select({
        id: leads.id,
        rowNumber: leads.rowNumber,
        email: leads.email,
        firstName: leads.firstName,
        cleanedFirstName: leads.cleanedFirstName,
        lastName: leads.lastName,
        title: leads.title,
        companyName: leads.companyName,
        cleanedCompanyName: leads.cleanedCompanyName,
        companyDomain: leads.companyDomain,
        preprocessingStatus: leads.preprocessingStatus,
        companyFit: leads.companyFit,
        titleFit: leads.titleFit,
        postFitStatus: leads.postFitStatus,
        finalQualified: leads.finalQualified,
      })
      .from(leads)
      .where(whereClause)
      .orderBy(asc(leads.rowNumber))
      .limit(pageSize)
      .offset((page - 1) * pageSize);

    return NextResponse.json({
      leads: rows,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load leads";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
