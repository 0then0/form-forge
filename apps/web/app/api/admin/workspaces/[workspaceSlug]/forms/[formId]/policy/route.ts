import { NextResponse } from "next/server";
import { apiError, MAX_FORM_POLICY_BODY_BYTES, parseJsonBody } from "@/lib/api";
import { updateFormPolicy } from "@/services/forms";

export const PUT = async (
  request: Request,
  context: { params: Promise<{ formId: string; workspaceSlug: string }> },
) => {
  try {
    const { formId, workspaceSlug } = await context.params;
    return NextResponse.json({
      data: await updateFormPolicy(
        workspaceSlug,
        formId,
        await parseJsonBody(request, MAX_FORM_POLICY_BODY_BYTES),
      ),
    });
  } catch (error) {
    return apiError(error);
  }
};
