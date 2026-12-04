import { desc } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { campaigns } from "@/db/schema";
import { createAndInitializeCampaign } from "@/lib/pipeline";

export async function GET() {
  try {
    const db = getDb();
    const list = await db
      .select({
        id: campaigns.id,
        name: campaigns.name,
        status: campaigns.status,
        currentStep: campaigns.currentStep,
        progressPercent: campaigns.progressPercent,
        totalImported: campaigns.totalImported,
        remainingAfterPreprocessing: campaigns.remainingAfterPreprocessing,
        finalQualifiedCount: campaigns.finalQualifiedCount,
        csvFilename: campaigns.csvFilename,
        icpFilename: campaigns.icpFilename,
        createdAt: campaigns.createdAt,
      })
      .from(campaigns)
      .orderBy(desc(campaigns.createdAt));

    return NextResponse.json({ campaigns: list });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load campaigns";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    const name = String(formData.get("name") || "").trim();
    const csvFile = formData.get("csvFile") as File | null;
    const icpFile = formData.get("icpFile") as File | null;

    if (!name) {
      return NextResponse.json(
        { error: "Campaign name is required." },
        { status: 400 }
      );
    }
    if (!csvFile) {
      return NextResponse.json(
        { error: "Leads CSV file is required." },
        { status: 400 }
      );
    }
    if (!icpFile) {
      return NextResponse.json(
        { error: "ICP PDF file is required." },
        { status: 400 }
      );
    }

    const csvText = await csvFile.text();
    const icpBuffer = await icpFile.arrayBuffer();

    const campaign = await createAndInitializeCampaign({
      name,
      csvFilename: csvFile.name,
      csvText,
      icpFilename: icpFile.name,
      icpBuffer,
    });

    return NextResponse.json({ campaign }, { status: 201 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to create campaign";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
