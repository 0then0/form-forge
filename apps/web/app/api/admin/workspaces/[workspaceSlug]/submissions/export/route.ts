import { apiError } from "@/lib/api";
import { AppError } from "@/lib/errors";
import { submissionExportQuerySchema as querySchema } from "@/lib/submission-filters";
import { exportSubmissionsCsv } from "@/services/submissions";

export const GET = async (
  request: Request,
  context: { params: Promise<{ workspaceSlug: string }> },
) => {
  try {
    const { workspaceSlug } = await context.params;
    const params = new URL(request.url).searchParams;
    const selecting = params.has("mode") || params.has("columns");
    if (
      selecting &&
      (params.getAll("formId").length !== 1 ||
        params.getAll("mode").length !== 1)
    ) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Specify one form and one export mode",
        422,
      );
    }
    const query = querySchema.parse({
      ...Object.fromEntries(params),
      ...(selecting ? { columns: params.getAll("columns") } : {}),
    });
    const csvStream = await exportSubmissionsCsv(workspaceSlug, query);
    return new Response(csvStream, {
      headers: {
        "Content-Disposition": `attachment; filename="form-forge-submissions-${new Date().toISOString().slice(0, 10)}.csv"`,
        "Content-Type": "text/csv; charset=utf-8",
      },
    });
  } catch (error) {
    return apiError(error);
  }
};
