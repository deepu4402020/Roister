import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { campaigns } from "@/db/schema";

const UpdatePromptsSchema = z.object({
  companyFitPrompt: z.string().min(1, "Company-fit prompt cannot be empty"),
  titleFitPrompt: z.string().min(1, "Title-fit prompt cannot be empty"),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = UpdatePromptsSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid prompts" },
        { status: 400 }
      );
    }

    const db = getDb();
    const [updated] = await db
      .update(campaigns)
      .set({
        companyFitPrompt: parsed.data.companyFitPrompt.trim(),
        titleFitPrompt: parsed.data.titleFitPrompt.trim(),
        updatedAt: new Date(),
      })
      .where(eq(campaigns.id, id))
      .returning();

    if (!updated) {
      return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
    }

    return NextResponse.json({ campaign: updated });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to update prompts";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
