import { getUiTranslation } from "@/lib/i18n/server";
import { formSchemaV1Schema } from "@form-forge/form-schema";
import { Alert, Badge, Card, CardContent, CardHeader } from "@form-forge/ui";
import Link from "next/link";

import { canEdit, requireWorkspace } from "@/auth/permissions";
import { PrintSubmissionButton } from "@/components/submissions/print-submission-button";
import { SubmissionActions } from "@/components/submissions/submission-actions";
import { SubmissionPrintDocument } from "@/components/submissions/submission-print-document";
import { canRetryDelivery } from "@/lib/delivery-policy";
import { RetryButton } from "@/components/deliveries/retry-button";
import { LocalDateTime } from "@/components/local-date-time";
import { getSubmissionDetail } from "@/services/submissions";

const statusTone = {
  failed: "danger",
  pending: "warning",
  processing: "info",
  succeeded: "success",
} as const;

export default async function SubmissionDetailPage({
  params,
}: {
  params: Promise<{ submissionId: string; workspaceSlug: string }>;
}) {
  const { t } = await getUiTranslation();
  const { submissionId, workspaceSlug } = await params;
  const [workspace, detail] = await Promise.all([
    requireWorkspace(workspaceSlug),
    getSubmissionDetail(workspaceSlug, submissionId),
  ]);
  const schema = formSchemaV1Schema.parse(detail.submission.schema);
  const fieldLabels = new Map(
    schema.fields.map((field) => [field.key, field.label]),
  );
  const dispatchFailure = detail.events.find(
    (event) => event.type === "delivery.dispatch_failed",
  );

  return (
    <div className="submission-detail">
      <Link
        href={`/app/${workspaceSlug}/submissions`}
        className="text-sm text-slate-600 hover:text-slate-950"
      >
        {t("← Back to submissions")}
      </Link>
      <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {t("{name} submission", { name: detail.submission.formName })}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {t("Version {number}", { number: detail.submission.versionNumber })}{" "}
            · <LocalDateTime value={detail.submission.createdAt} />
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={statusTone[detail.submission.deliveryStatus]}>
            {t(detail.submission.deliveryStatus)}
          </Badge>
          <PrintSubmissionButton />
        </div>
      </div>

      {detail.submission.cancelledAt ? (
        <div
          className="mt-4 flex flex-wrap items-center gap-2 text-sm wrap-anywhere"
          role="status"
        >
          <Badge tone="warning">{t("Registration cancelled")}</Badge>
          <LocalDateTime value={detail.submission.cancelledAt} />
          <span>{detail.submission.cancelledByName}</span>
        </div>
      ) : null}
      <SubmissionActions
        workspaceSlug={workspaceSlug}
        submissionId={submissionId}
        processingStatus={detail.submission.processingStatus}
        cancelled={!!detail.submission.cancelledAt}
        option={detail.submission.option}
        occupiedCount={detail.submission.occupiedCount}
        maxAccepted={detail.submission.maxAccepted}
        canEdit={canEdit(workspace.role)}
        canDelete={workspace.role === "owner"}
      />
      {detail.historyTruncated ? (
        <Alert className="mt-4" tone="info">
          {t(
            "This submission has more than 200 history records. The newest records are shown.",
          )}
        </Alert>
      ) : null}
      {dispatchFailure ? (
        <Alert className="mt-4">
          {t(
            "The delivery dispatcher could not enqueue this submission after repeated attempts. It will continue retrying automatically.",
          )}
        </Alert>
      ) : null}

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <h2 className="font-semibold">{t("Values")}</h2>
            </CardHeader>
            <CardContent>
              <dl className="divide-y divide-slate-100">
                {Object.entries(detail.submission.receivedValues).map(
                  ([key, value]) => (
                    <div
                      key={key}
                      className="grid gap-1 py-3 sm:grid-cols-[180px_1fr]"
                    >
                      <dt className="text-sm font-medium text-slate-600">
                        {fieldLabels.get(key) ?? key}
                      </dt>
                      <dd className="text-sm break-words text-slate-950">
                        {String(value)}
                      </dd>
                    </div>
                  ),
                )}
              </dl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <h2 className="font-semibold">{t("Delivery history")}</h2>
            </CardHeader>
            <CardContent className="space-y-4">
              {detail.deliveries.length === 0 ? (
                <p className="text-sm text-slate-600">
                  {t("No endpoints were configured.")}
                </p>
              ) : (
                detail.deliveries.map((delivery) => {
                  const attempts = detail.attempts.filter(
                    (attempt) => attempt.deliveryId === delivery.id,
                  );
                  return (
                    <article
                      key={delivery.id}
                      className="rounded-lg border border-slate-200 p-4"
                    >
                      <div className="flex flex-wrap items-start gap-3">
                        <div className="min-w-0 basis-full sm:flex-1">
                          <code className="text-xs text-slate-600">
                            {delivery.eventType}
                          </code>
                          <p className="font-medium wrap-anywhere">
                            {delivery.endpointName}
                          </p>
                          <p className="mt-1 truncate text-xs text-slate-500">
                            {delivery.endpointUrl}
                          </p>
                        </div>
                        <Badge tone={statusTone[delivery.status]}>
                          {t(delivery.status)}
                        </Badge>
                        <RetryButton
                          deliveryId={delivery.id}
                          disabled={
                            !canEdit(workspace.role) ||
                            !canRetryDelivery(delivery) ||
                            !delivery.endpointEnabled ||
                            delivery.endpointArchivedAt !== null
                          }
                          workspaceSlug={workspaceSlug}
                        />
                      </div>
                      {delivery.lastError ? (
                        <p className="mt-2 text-sm wrap-anywhere text-red-700">
                          {t(delivery.lastError)}
                        </p>
                      ) : null}
                      {attempts.length === 0 ? null : (
                        <ol className="mt-4 space-y-2 border-l border-slate-200 pl-4">
                          {attempts.map((attempt) => (
                            <li key={attempt.id} className="text-sm">
                              <span className="font-medium">
                                {t("Attempt {number}", {
                                  number: attempt.attemptNumber,
                                })}
                              </span>{" "}
                              <span className="text-slate-600">
                                {t(attempt.status)} ·{" "}
                                {attempt.httpStatus
                                  ? `HTTP ${attempt.httpStatus}`
                                  : attempt.errorCode}{" "}
                                · {attempt.durationMs} ms
                              </span>
                              {attempt.requestUrl ? (
                                <p className="mt-1 truncate text-xs text-slate-500">
                                  {attempt.requestUrl}
                                </p>
                              ) : null}
                              {attempt.errorMessage ? (
                                <p className="mt-1 text-red-700">
                                  {attempt.errorMessage}
                                </p>
                              ) : null}
                              {attempt.responseExcerpt ? (
                                <pre className="mt-2 max-h-32 overflow-auto rounded bg-slate-100 p-2 text-xs whitespace-pre-wrap text-slate-700">
                                  {attempt.responseExcerpt}
                                </pre>
                              ) : null}
                            </li>
                          ))}
                        </ol>
                      )}
                    </article>
                  );
                })
              )}
            </CardContent>
          </Card>
        </div>

        <aside className="space-y-6">
          <Card>
            <CardHeader>
              <h2 className="font-semibold">{t("Metadata")}</h2>
            </CardHeader>
            <CardContent>
              <dl className="space-y-3 text-sm">
                <div>
                  <dt className="text-slate-500">{t("Submission ID")}</dt>
                  <dd className="mt-1 font-mono text-xs break-all">
                    {submissionId}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">{t("Version ID")}</dt>
                  <dd className="mt-1 font-mono text-xs break-all">
                    {detail.submission.versionId}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">{t("Referrer")}</dt>
                  <dd className="mt-1 break-all">
                    {detail.submission.referrer ?? "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">UTM</dt>
                  <dd className="mt-1 font-mono text-xs break-all">
                    {JSON.stringify(detail.submission.utm)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">{t("Fingerprint")}</dt>
                  <dd className="mt-1 font-mono text-xs break-all">
                    {detail.submission.fingerprintHash ?? "—"}
                  </dd>
                </div>
              </dl>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <h2 className="font-semibold">{t("Event timeline")}</h2>
            </CardHeader>
            <CardContent>
              <ol className="space-y-4 border-l border-slate-200 pl-4">
                {detail.events.map((event) => (
                  <li key={event.id}>
                    <p className="text-sm font-medium">{t(event.type)}</p>
                    <LocalDateTime
                      className="text-xs text-slate-500"
                      value={event.createdAt}
                    />
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </aside>
      </div>
      <SubmissionPrintDocument schema={schema} submission={detail.submission} />
    </div>
  );
}
