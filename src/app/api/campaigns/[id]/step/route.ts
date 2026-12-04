import { NextResponse } from "next/server";
import { advanceCampaignStep } from "@/lib/pipeline";

export const maxDuration = 60;

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const campaign = await advanceCampaignStep(id);
    return NextResponse.json({ campaign });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to advance campaign step";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
