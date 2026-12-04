import { getUiTranslation } from "@/lib/i18n/server";
import type {
  FormSchemaV1,
  NormalizedSubmissionValue,
} from "@form-forge/form-schema";

import { formatUtcDateTime } from "@/lib/date-time";

export const SubmissionPrintDocument = async ({
  schema,
  submission: { createdAt, id, receivedValues, versionNumber },
}: {
  schema: FormSchemaV1;
  submission: {
    createdAt: Date;
    id: string;
    receivedValues: Record<string, NormalizedSubmissionValue>;
    versionNumber: number;
  };
}) => {
  const { t } = await getUiTranslation();
  const answeredFields = schema.fields.filter((field) =>
    Object.hasOwn(receivedValues, field.key),
  );

  return (
    <article
      aria-labelledby="submission-print-title"
      className="submission-print hidden print:block"
    >
      {/* Page margins allow browsers to add headers. The article supplies padding on every page. */}
      <style media="print">{"@page { margin: 0; }"}</style>
      <header className="mb-6">
        <h1 className="text-2xl font-semibold" id="submission-print-title">
          {schema.title}
        </h1>
        <dl className="mt-3 grid grid-cols-[max-content_1fr] gap-x-3 gap-y-1">
          <dt className="font-medium">{t("Published version")}</dt>
          <dd>{versionNumber}</dd>
          <dt className="font-medium">{t("Submitted at")}</dt>
          <dd>
            <time dateTime={createdAt.toISOString()}>
              {formatUtcDateTime(createdAt)}
            </time>
          </dd>
          <dt className="font-medium">{t("Submission ID")}</dt>
          <dd>{id}</dd>
        </dl>
      </header>

      <section aria-labelledby="submission-print-answers">
        <h2
          className="mb-2 break-after-avoid text-lg font-semibold"
          id="submission-print-answers"
        >
          {t("Answers")}
        </h2>
        {answeredFields.length === 0 ? (
          <p>{t("No answers were submitted.")}</p>
        ) : (
          <dl className="space-y-3">
            {answeredFields.map((field) => {
              const value = receivedValues[field.key];
              const optionLabel =
                field.type === "select"
                  ? field.options.find((option) => option.value === value)
                      ?.label
                  : undefined;

              return (
                <div
                  className={
                    field.type === "longText" ? undefined : "break-inside-avoid"
                  }
                  key={field.key}
                >
                  <dt className="break-after-avoid font-semibold">
                    {field.label}
                  </dt>
                  <dd className="whitespace-pre-wrap">
                    {optionLabel ?? String(value)}
                  </dd>
                </div>
              );
            })}
          </dl>
        )}
      </section>
    </article>
  );
};
