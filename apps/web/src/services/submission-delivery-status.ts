import "server-only";

import { eq } from "drizzle-orm";

import type { db } from "@/db/client";
import { submissions, webhookDeliveries } from "@/db/schema";
import { deriveDeliveryStatus } from "@/lib/delivery-status";

type Executor = Pick<typeof db, "select" | "update">;

export const reconcileSubmissionDeliveryStatus = async (
  executor: Executor,
  submissionId: string,
  creationWithoutEndpoints = false,
) => {
  // Serialize the read and update with cancellation and creation, which
  // already hold this row. NO KEY UPDATE allows concurrent FK inserts.
  const [submission] = await executor
    .select({ status: submissions.deliveryStatus })
    .from(submissions)
    .where(eq(submissions.id, submissionId))
    .for("no key update");
  const deliveries = await executor
    .select({
      status: webhookDeliveries.status,
      eventType: webhookDeliveries.eventType,
    })
    .from(webhookDeliveries)
    .where(eq(webhookDeliveries.submissionId, submissionId));
  // A cancellation can finish before submission.received is consumed.
  // Keep the creation consumer and its recovery job eligible until then.
  if (
    !creationWithoutEndpoints &&
    submission?.status === "pending" &&
    !deliveries.some(({ eventType }) => eventType === "submission.created")
  )
    return;
  await executor
    .update(submissions)
    .set({
      deliveryStatus: deriveDeliveryStatus(
        deliveries.map((delivery) => delivery.status),
      ),
    })
    .where(eq(submissions.id, submissionId));
};
