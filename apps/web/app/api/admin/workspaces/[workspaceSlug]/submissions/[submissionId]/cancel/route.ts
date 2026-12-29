import { after, NextResponse } from "next/server";

import { apiError } from "@/lib/api";
import { dispatchSubmissionOutbox } from "@/services/outbox";
import { cancelRegistration } from "@/services/submissions";

export const POST = async (
  _request: Request,
  context: { params: Promise<{ submissionId: string; workspaceSlug: string }> },
) => {
  try {
    const { submissionId, workspaceSlug } = await context.params;
    const data = await cancelRegistration(workspaceSlug, submissionId);
    try {
      after(async () => {
        await dispatchSubmissionOutbox(data.id);
      });
    } catch {
      // Cron recovers committed work on adapters without after/waitUntil.
    }
    return NextResponse.json({ data });
  } catch (error) {
    return apiError(error);
  }
};
