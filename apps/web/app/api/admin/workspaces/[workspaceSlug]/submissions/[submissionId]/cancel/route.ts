import { NextResponse } from "next/server";

import { apiError } from "@/lib/api";
import { cancelRegistration } from "@/services/submissions";

export const POST = async (
  _request: Request,
  context: { params: Promise<{ submissionId: string; workspaceSlug: string }> },
) => {
  try {
    const { submissionId, workspaceSlug } = await context.params;
    return NextResponse.json({
      data: await cancelRegistration(workspaceSlug, submissionId),
    });
  } catch (error) {
    return apiError(error);
  }
};
