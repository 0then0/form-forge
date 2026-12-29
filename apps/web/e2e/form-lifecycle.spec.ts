import {
  createFormTemplate,
  defaultFormSchema,
  type FormSchemaV1,
} from "@form-forge/form-schema";
import { expect, test, type Page } from "@playwright/test";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { fileURLToPath } from "node:url";

const databaseUrl = process.env.TEST_DATABASE_URL;
const pipelineToken = process.env.E2E_PIPELINE_TOKEN;
if (!databaseUrl) {
  throw new Error(
    "TEST_DATABASE_URL must point to a dedicated disposable PostgreSQL database",
  );
}
if (!pipelineToken) throw new Error("E2E_PIPELINE_TOKEN was not configured");

const pool = new Pool({ connectionString: databaseUrl });
const database = drizzle(pool);
const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));
const sessionToken = crypto.randomUUID();
const workspaceSlug = `e2e-${crypto.randomUUID()}`;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await migrate(database, { migrationsFolder });
  await pool.query(
    "truncate table usage_buckets, outbox_events, users, workspaces cascade",
  );
  const user = await pool.query<{ id: string }>(
    `insert into users (email, name)
     values ($1, 'Playwright user')
     returning id`,
    [`e2e-${crypto.randomUUID()}@example.com`],
  );
  const userId = user.rows[0]?.id;
  if (!userId) throw new Error("Could not create the e2e user");
  const workspace = await pool.query<{ id: string }>(
    `insert into workspaces (name, slug)
     values ('Playwright workspace', $1)
     returning id`,
    [workspaceSlug],
  );
  const workspaceId = workspace.rows[0]?.id;
  if (!workspaceId) throw new Error("Could not create the e2e workspace");
  await pool.query(
    `insert into memberships (workspace_id, user_id, role)
     values ($1, $2, 'owner')`,
    [workspaceId, userId],
  );
  await pool.query(
    `insert into sessions (session_token, user_id, expires)
     values ($1, $2, now() + interval '1 hour')`,
    [sessionToken, userId],
  );
});

test.afterAll(async () => {
  await pool.query(
    "truncate table usage_buckets, outbox_events, users, workspaces cascade",
  );
  await pool.end();
});

test("keeps both home actions visible and keyboard accessible in both themes", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const repository = "https://github.com/0then0/form-forge";
  const workspaceLink = page.getByRole("link", { name: "Open workspace" });
  const githubLink = page.getByRole("link", { name: "View on GitHub" });
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await page.evaluate(() => document.fonts.ready);
    for (const theme of ["Light theme", "Dark theme", "System theme"]) {
      await page.getByRole("button", { name: theme }).click();
      await expect(page.getByRole("button", { name: theme })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      for (const action of [workspaceLink, githubLink]) {
        await expect(action).toBeVisible();
        const bounds = await action.boundingBox();
        if (!bounds) throw new Error("Home action must have visible bounds");
        expect(bounds.x).toBeGreaterThanOrEqual(0);
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
  }
  await expect(workspaceLink).toHaveAttribute("href", "/login");
  await expect(githubLink).toHaveAttribute("href", repository);
  await page.getByRole("button", { name: "Dark theme" }).focus();
  await page.keyboard.press("Tab");
  await expect(workspaceLink).toBeFocused();
  expect(
    await workspaceLink.evaluate((link) => link.matches(":focus-visible")),
  ).toBe(true);
  await page.keyboard.press("Tab");
  await expect(githubLink).toBeFocused();
  expect(
    await githubLink.evaluate((link) => link.matches(":focus-visible")),
  ).toBe(true);
  await page.route(repository, (route) =>
    route.fulfill({ body: "GitHub destination" }),
  );
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(repository);

  await page.context().addCookies([
    {
      domain: "localhost",
      httpOnly: true,
      name: "next-auth.session-token",
      path: "/",
      sameSite: "Lax",
      secure: false,
      value: sessionToken,
    },
  ]);
  await page.goto("/");
  await expect(workspaceLink).toHaveAttribute("href", "/app");
  await page.getByRole("button", { name: "Dark theme" }).focus();
  await page.keyboard.press("Tab");
  await expect(workspaceLink).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`/app/${workspaceSlug}/forms`, {
    timeout: 20_000,
  });
});

test("switches home and workspace to each supported interface language", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.context().addCookies([
    {
      domain: "localhost",
      httpOnly: true,
      name: "next-auth.session-token",
      path: "/",
      sameSite: "Lax",
      secure: false,
      value: sessionToken,
    },
  ]);
  const headings = {
    ru: ["Создавайте формы и собирайте ответы", "Формы"],
    es: ["Crea formularios y recopila respuestas", "Formularios"],
    de: ["Formulare erstellen und Antworten sammeln", "Formulare"],
    fr: ["Créez des formulaires et recueillez des réponses", "Formulaires"],
    ja: ["フォームを作成して回答を集める", "フォーム"],
    "pt-BR": ["Crie formulários e colete respostas", "Formulários"],
  } as const;
  await page.setViewportSize({ width: 320, height: 800 });
  for (const [locale, [home, forms]] of Object.entries(headings)) {
    await page.goto("/");
    await page.getByRole("combobox").selectOption(locale);
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    await expect(
      page.getByRole("heading", { name: home, level: 1 }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(320);
    await page.locator("main a[href='/app']").click();
    await expect(
      page.getByRole("heading", { name: forms, level: 1 }),
    ).toBeVisible({ timeout: 20_000 });
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(320);
  }
});

test("creates, publishes, submits, fails, retries, and succeeds", async ({
  page,
}) => {
  test.slow();
  await page.context().addCookies([
    {
      domain: "localhost",
      expires: Math.floor(Date.now() / 1_000) + 3_600,
      httpOnly: true,
      name: "next-auth.session-token",
      path: "/",
      sameSite: "Lax",
      secure: false,
      value: sessionToken,
    },
  ]);

  const name = `Playwright form ${Date.now()}`;
  await page.goto(`/app/${workspaceSlug}/forms`);
  await page.getByRole("button", { name: "New form" }).first().click();
  await page.getByLabel("Name").fill(name);
  const createdResponsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().endsWith(`/api/admin/workspaces/${workspaceSlug}/forms`),
  );
  await page.getByRole("button", { name: "Create form" }).click();
  const createdResponse = await createdResponsePromise;
  expect(createdResponse.status()).toBe(201);
  // The development server compiles the editor route on its first visit.
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible({
    timeout: 15_000,
  });
  const formId = page.url().split("/forms/")[1];
  if (!formId) throw new Error("Editor URL did not contain the form ID");

  await page.getByRole("button", { name: "Add field" }).click();
  await page.getByLabel("Label").fill("Name");
  await page.getByLabel("Key", { exact: true }).fill("name");
  await page.getByLabel("Required").check();
  page.once("dialog", (dialog) => dialog.accept());
  const publishedResponsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().endsWith(`/forms/${formId}/publish`),
  );
  await page.getByRole("button", { name: "Publish" }).click();
  const publishedResponse = await publishedResponsePromise;
  expect(publishedResponse.status()).toBe(201);
  const published = (await publishedResponse.json()) as {
    data: { id: string };
  };
  const formRow = await pool.query<{ slug: string }>(
    "select slug from forms where id = $1",
    [formId],
  );
  const formSlug = formRow.rows[0]?.slug;
  if (!formSlug) throw new Error("Published form slug was not found");

  // Exercise the JSONB -> parsed draft -> editor boundary, not identical fixtures.
  await page.reload();
  await expect(page.getByRole("button", { name: "Publish" })).toBeDisabled();
  await expect(page.getByText("unsaved", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Inspect" }).click();
  await expect(
    page.getByText(/0 added, 0 changed, 0 removed fields/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close dialog" }).click();

  const endpointResponse = await page.request.post(
    "/api/internal/e2e/pipeline",
    {
      data: { action: "create-endpoint", formId },
      headers: { "x-form-forge-e2e-token": pipelineToken },
    },
  );
  expect(endpointResponse.status()).toBe(201);

  await page.goto(`/f/${formSlug}`);
  await page.getByRole("textbox", { name: "Name" }).fill("Ada Lovelace");
  const submissionResponsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().includes(`/api/forms/${formSlug}/submit`),
  );
  await page.getByRole("button", { name: "Submit" }).click();
  const submissionResponse = await submissionResponsePromise;
  expect(submissionResponse.status()).toBe(201);
  await expect(submissionResponse.json()).resolves.toMatchObject({
    data: { submissionId: expect.any(String) },
  });
  await expect(page.getByRole("status")).toBeVisible();

  const originalId = (await submissionResponse.json()).data.submissionId;
  // The after() path must finish its failed ingestion attempt before the
  // fixture advances persisted scheduling and takes over as the test scheduler.
  await expect
    .poll(
      async () =>
        (
          await pool.query<{ status: string }>(
            "select status from outbox_events where aggregate_id = $1",
            [originalId],
          )
        ).rows[0]?.status,
      { timeout: 20_000 },
    )
    .toBe("failed");
  const processSubmission = await page.request.post(
    "/api/internal/e2e/pipeline",
    {
      data: { action: "process-next", advanceDue: true, outcome: "failure" },
      headers: { "x-form-forge-e2e-token": pipelineToken },
    },
  );
  expect(processSubmission.status()).toBe(200);
  await expect(processSubmission.json()).resolves.toMatchObject({
    data: { processedType: "form-forge/submission.received", sent: 1 },
  });
  const processFailure = await page.request.post("/api/internal/e2e/pipeline", {
    data: { action: "process-next", outcome: "failure" },
    headers: { "x-form-forge-e2e-token": pipelineToken },
  });
  expect(processFailure.status()).toBe(200);
  const failure = (await processFailure.json()) as {
    data: { deliveryId: string; processedType: string; sent: number };
  };
  expect(failure.data).toMatchObject({
    processedType: "form-forge/delivery.requested",
    sent: 1,
  });
  const deliveryId = failure.data.deliveryId;
  for (let attempt = 2; attempt <= 5; attempt += 1) {
    const retryFailure = await page.request.post("/api/internal/e2e/pipeline", {
      data: {
        action: "process-next",
        advanceDue: true,
        outcome: "failure",
      },
      headers: { "x-form-forge-e2e-token": pipelineToken },
    });
    expect(retryFailure.status()).toBe(200);
    await expect(retryFailure.json()).resolves.toMatchObject({
      data: {
        deliveryId,
        processedType: "form-forge/delivery.requested",
        sent: 1,
      },
    });
  }

  await page.goto(`/app/${workspaceSlug}/deliveries`);
  const row = page.getByRole("row").filter({ hasText: name });
  await expect(row).toContainText("failed");
  await row.getByRole("link", { name }).click();
  await expect(page.getByText("upstream unavailable").first()).toBeVisible();
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("pending")).toBeVisible();

  const processSuccess = await page.request.post("/api/internal/e2e/pipeline", {
    data: { action: "process-next", outcome: "success" },
    headers: { "x-form-forge-e2e-token": pipelineToken },
  });
  expect(processSuccess.status()).toBe(200);
  await expect(processSuccess.json()).resolves.toMatchObject({
    data: {
      deliveryId,
      processedType: "form-forge/delivery.requested",
      sent: 1,
    },
  });
  await page.reload();
  await expect(page.getByText("succeeded").first()).toBeVisible();

  const settings = `/app/${workspaceSlug}/forms/${formId}/webhooks`;
  await page.goto(settings);
  const boxes = page.getByRole("checkbox", {
    name: "Send registration cancellations",
  });
  const subscription = boxes.first();
  await expect(boxes).toHaveCount(2);
  await expect(subscription).not.toBeChecked();
  for (const [width, checked] of [
    [1280, true],
    [375, false],
    [375, true],
  ] as const) {
    await page.setViewportSize({ width, height: 812 });
    await subscription.scrollIntoViewIfNeeded();
    await expect(subscription).toBeInViewport();
    await subscription.setChecked(checked);
    const saved = page.waitForResponse(
      (response) =>
        response.request().method() === "PATCH" &&
        response.url().includes("/webhooks/"),
    );
    await page.getByRole("button", { name: "Save", exact: true }).click();
    expect((await saved).ok()).toBe(true);
    await page.reload();
    await expect(subscription).toBeChecked({ checked });
    await expect(boxes.last()).not.toBeChecked();
  }
  await page.goto(`/app/${workspaceSlug}/submissions/${originalId}`);
  await page.getByRole("button", { name: "Cancel registration" }).click();
  await page.getByRole("button", { name: "Confirm cancellation" }).click();
  await expect(page.getByText("Registration cancelled")).toBeVisible();
  await expect
    .poll(
      async () =>
        (
          await pool.query(
            `select e.status from outbox_events e join webhook_deliveries d on d.id=e.aggregate_id
             where d.submission_id=$1 and d.event_type='submission.cancelled'`,
            [originalId],
          )
        ).rows[0]?.status,
      { timeout: 20_000 },
    )
    .toBe("failed");
  const delivered = await page.request.post("/api/internal/e2e/pipeline", {
    data: { action: "process-next", advanceDue: true, outcome: "success" },
    headers: { "x-form-forge-e2e-token": pipelineToken },
  });
  expect(delivered.status()).toBe(200);
  await page.reload();
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 812 });
    for (const type of ["submission.created", "submission.cancelled"]) {
      const history = page.getByRole("article").filter({ hasText: type });
      const event = history.getByText(type, { exact: true });
      await expect(event).toBeVisible();
      await event.scrollIntoViewIfNeeded();
      await expect(event).toBeInViewport({ ratio: 1 });
      await expect(history).toContainText("HTTP 204");
      if (type === "submission.created")
        await expect(history).toContainText("HTTP 503");
      await expect(history.getByRole("button", { name: "Retry" })).toBeEnabled({
        enabled: type === "submission.cancelled",
      });
    }
  }

  const duplicate = await page.request.post(`/api/forms/${formSlug}/submit`, {
    data: { values: { name: "Ada Lovelace" }, versionId: published.data.id },
    headers: { "Idempotency-Key": "playwright-duplicate" },
  });
  expect(duplicate.status()).toBe(201);
  const repeated = await page.request.post(`/api/forms/${formSlug}/submit`, {
    data: { values: { name: "Ada Lovelace" }, versionId: published.data.id },
    headers: { "Idempotency-Key": "playwright-duplicate" },
  });
  expect(repeated.status()).toBe(200);
  await expect(repeated.json()).resolves.toMatchObject({
    data: { duplicate: true },
  });
});

const signIn = async (page: import("@playwright/test").Page) =>
  page.context().addCookies([
    {
      domain: "localhost",
      httpOnly: true,
      name: "next-auth.session-token",
      path: "/",
      sameSite: "Lax",
      secure: false,
      value: sessionToken,
    },
  ]);
const createPublishedFixture = async (
  page: import("@playwright/test").Page,
  fields?: FormSchemaV1["fields"],
) => {
  await signIn(page);
  const created = await page.request.post(
    `/api/admin/workspaces/${workspaceSlug}/forms`,
    { data: { name: `Product ${crypto.randomUUID()}` } },
  );
  expect(created.status()).toBe(201);
  const form = (await created.json()).data as {
    id: string;
    slug: string;
    updatedAt: string;
    name: string;
  };
  const schema: FormSchemaV1 = {
    ...defaultFormSchema(),
    title: form.name,
    fields: fields ?? [
      {
        id: crypto.randomUUID(),
        key: "name",
        label: "Name",
        type: "shortText",
        required: true,
        width: "full",
      },
    ],
  };
  const published = await page.request.post(
    `/api/admin/workspaces/${workspaceSlug}/forms/${form.id}/publish`,
    { data: { expectedRevision: form.updatedAt, schema } },
  );
  expect(published.status()).toBe(201);
  const version = (await published.json()).data as {
    id: string;
    draftRevision: string;
  };
  return {
    form,
    schema,
    versionId: version.id,
    draftRevision: version.draftRevision,
  };
};

test("prints one response using the published version it answered", async ({
  page,
}, testInfo) => {
  test.slow();
  const field = { required: false, width: "full" } as const;
  const originalOption = { label: "Morning session", value: "morning" };
  const track = {
    ...field,
    id: crypto.randomUUID(),
    key: "track",
    type: "select",
    label: "Which session can you attend?",
    options: [originalOption],
  } satisfies FormSchemaV1["fields"][number];
  const { form, schema, versionId, draftRevision } =
    await createPublishedFixture(page, [
      track,
      {
        ...field,
        id: crypto.randomUUID(),
        key: "notes",
        type: "longText",
        label: "Coordinator notes",
      },
      {
        ...field,
        id: crypto.randomUUID(),
        key: "confirmed",
        type: "checkbox",
        label: "Already confirmed",
      },
      {
        ...field,
        id: crypto.randomUUID(),
        key: "quantity",
        type: "number",
        label: "Additional guests",
      },
    ]);

  const referrer = "https://example.com/private-source";
  await pool.query("update forms set collect_metadata = true where id = $1", [
    form.id,
  ]);
  const notes = [
    "Начало подробного ответа.",
    "",
    ...Array.from(
      { length: 112 },
      (_, index) => `Строка ${index + 1}. Детали для координатора встречи.`,
    ),
    "",
    "Окончание длинного ответа.",
  ].join("\n");
  const submitted = await page.request.post(`/api/forms/${form.slug}/submit`, {
    data: {
      versionId,
      values: {
        track: originalOption.value,
        notes,
        confirmed: false,
        quantity: 0,
      },
      context: {
        referrer,
        utm: { utm_source: "private-campaign" },
        visitorId: "private-visitor",
      },
    },
    headers: { "Idempotency-Key": crypto.randomUUID() },
  });
  expect(submitted.status()).toBe(201);
  const submissionId = (await submitted.json()).data.submissionId as string;
  const {
    rows: [stored],
  } = await pool.query<{ created_at: Date; fingerprint_hash: string }>(
    "select created_at, fingerprint_hash from submissions where id = $1",
    [submissionId],
  );
  if (!stored) throw new Error("Missing submitted response");

  const revisedTitle = "Revised coordination form";
  const revised = await page.request.post(
    `/api/admin/workspaces/${workspaceSlug}/forms/${form.id}/publish`,
    {
      data: {
        expectedRevision: draftRevision,
        schema: {
          ...schema,
          title: revisedTitle,
          fields: [
            ...schema.fields.slice(1).reverse(),
            {
              ...track,
              label: "Which session do you prefer now?",
              options: [{ ...originalOption, label: "Afternoon session" }],
            },
          ],
        },
      },
    },
  );
  expect(revised.status()).toBe(201);
  await expect(revised.json()).resolves.toMatchObject({
    data: { versionNumber: 2 },
  });

  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(`/app/${workspaceSlug}/submissions`);
  await page.getByRole("link", { name: revisedTitle, exact: true }).click();
  await expect(
    page.getByRole("heading", { name: `${revisedTitle} submission` }),
  ).toBeVisible();
  await expect(
    page.getByText("Delivery history", { exact: true }),
  ).toBeVisible();
  for (const privateValue of [
    referrer,
    "private-campaign",
    stored.fingerprint_hash,
  ]) {
    await expect(page.getByText(privateValue)).toBeVisible();
  }
  const printout = page.getByRole("article", { name: form.name, exact: true });
  await expect(printout).toHaveCount(0);

  const print = page.getByRole("button", { name: "Print / Save as PDF" });
  await page.setViewportSize({ width: 320, height: 900 });
  await expect(print).toBeVisible();
  await page.evaluate(() => {
    window.print = () => document.body.setAttribute("data-print-requested", "");
  });
  await print.press("Enter");
  await expect(page.locator("body")).toHaveAttribute(
    "data-print-requested",
    "",
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ media: "print" });

  await expect(printout.getByRole("heading", { level: 1 })).toHaveText(
    form.name,
  );
  await expect(printout.locator("header dt")).toHaveText([
    "Published version",
    "Submitted at",
    "Submission ID",
  ]);
  await expect(printout.locator("header dd")).toHaveText([
    "1",
    / UTC$/,
    submissionId,
  ]);
  await expect(printout.locator("time")).toHaveAttribute(
    "datetime",
    stored.created_at.toISOString(),
  );
  const answers = printout.getByRole("region", { name: "Answers" });
  await expect(answers.locator("dt")).toHaveText(
    schema.fields.map(({ label }) => label),
  );
  const values = answers.locator("dd");
  expect(await values.allTextContents()).toEqual([
    originalOption.label,
    notes,
    "false",
    "0",
  ]);
  await expect(values.nth(1)).toHaveCSS("white-space", "pre-wrap");
  // biome-ignore lint/performance/useDomNodeTextContent: Compare only text rendered by the print stylesheet.
  const printedText = await printout.innerText();
  await expect(page.locator("body")).toHaveText(printedText, {
    useInnerText: true,
  });
  await expect(page.getByRole("button")).toHaveCount(0);
  await expect(page.getByRole("navigation")).toHaveCount(0);
  await page.pdf({
    path: testInfo.outputPath("printed-submission.pdf"),
    format: "A4",
    preferCSSPageSize: true,
    displayHeaderFooter: true,
  });

  await page.emulateMedia({ media: "screen" });
  await expect(print).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Mark as processed" }),
  ).toBeVisible();

  const otherWorkspaceSlug = `e2e-${crypto.randomUUID()}`;
  await pool.query(
    `with other_workspace as (
       insert into workspaces (name, slug)
       values ('Other Playwright workspace', $1) returning id
     )
     insert into memberships (workspace_id, user_id, role)
     select other_workspace.id, sessions.user_id, 'viewer'
     from other_workspace cross join sessions where sessions.session_token = $2`,
    [otherWorkspaceSlug, sessionToken],
  );
  const deniedPath = `/${otherWorkspaceSlug}/submissions/${submissionId}`;
  const denied = await page.request.get(`/api/admin/workspaces${deniedPath}`);
  expect(denied.status()).toBe(404);
  await page.goto(`/app${deniedPath}`);
  await expect(
    page.getByRole("heading", { name: "Submissions unavailable" }),
  ).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "Workspace" }),
  ).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(printout).toHaveCount(0);

  // Current submissions validate option codes; seed the older stored shape.
  const legacyOption = "legacy-session-code";
  const {
    rows: [legacy],
  } = await pool.query<{ id: string }>(
    `insert into submissions (form_id, form_version_id, received_values, normalized_values, utm, idempotency_key)
     values ($1, $2, jsonb_build_object('track', $3::text), jsonb_build_object('track', $3::text), '{}', $4)
     returning id`,
    [form.id, versionId, legacyOption, crypto.randomUUID()],
  );
  if (!legacy) throw new Error("Missing legacy response");
  await page.goto(`/app/${workspaceSlug}/submissions/${legacy.id}`);
  await expect(answers.locator("dd")).toHaveText([legacyOption]);
});

test("manages intake, private metadata, processing, columns, filtered CSV and confirmed deletion", async ({
  page,
}) => {
  test.slow();
  const { form, versionId } = await createPublishedFixture(page);
  const oldTab = await page.context().newPage();
  await oldTab.goto(`/f/${form.slug}`);
  await page.goto(`/app/${workspaceSlug}/forms/${form.id}`);
  await expect(
    page.getByLabel("Collect optional source metadata"),
  ).not.toBeChecked();
  await page.getByLabel("Pause responses").check();
  await page.getByLabel("Closed intake message").fill("Intake paused by owner");
  await saveIntakeSettings(page);
  await oldTab
    .getByRole("textbox", { name: "Name", exact: true })
    .fill("Ada private");
  await oldTab.getByRole("button", { name: "Submit", exact: true }).click();
  await expect(oldTab.getByText("Intake paused by owner")).toBeVisible();
  await page.getByLabel("Pause responses").uncheck();
  await page.getByLabel("Maximum places").fill("1");
  await saveIntakeSettings(page);
  const accepted = oldTab.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().includes(`/api/forms/${form.slug}/submit`),
  );
  await oldTab.getByRole("button", { name: "Submit", exact: true }).click();
  const response = await accepted;
  expect(response.status()).toBe(201);
  const submissionId = (await response.json()).data.submissionId as string;
  const submittedRequest = response.request();
  expect(submittedRequest.postDataJSON()).not.toHaveProperty("context");
  expect(
    await oldTab.evaluate(() => localStorage.getItem("form-forge-visitor-id")),
  ).toBeNull();
  const original = await pool.query("select * from submissions where id = $1", [
    submissionId,
  ]);
  expect(original.rows[0]).toMatchObject({
    utm: {},
    fingerprint_hash: null,
    user_agent: null,
    referrer: null,
  });
  const intake = await page.request.get(`/api/forms/${form.slug}`);
  expect((await intake.json()).data.intake.closed).toBe(true);
  const repeated = await page.request.post(`/api/forms/${form.slug}/submit`, {
    headers: {
      "Idempotency-Key":
        submittedRequest.headers()["idempotency-key"] ?? "missing",
    },
    data: { versionId, values: { name: "Ada private" } },
  });
  expect(repeated.status()).toBe(200);
  // Populate the shared query cache, then keep it through client navigation.
  // Full page.goto navigation would conceal stale data after either mutation.
  await page.goto(`/app/${workspaceSlug}/submissions`);
  await page.getByRole("link", { name: form.name, exact: true }).click();
  await page.getByRole("button", { name: "Mark as processed" }).click();
  await expect(page.getByText("Processed", { exact: true })).toBeVisible();
  expect(
    (
      await pool.query("select * from submissions where id = $1", [
        submissionId,
      ])
    ).rows[0],
  ).toEqual({ ...original.rows[0], processing_status: "processed" });
  await page
    .getByRole("navigation", { name: "Workspace" })
    .getByRole("link", { name: "Submissions", exact: true })
    .click();
  const updatedRow = page.getByRole("row").filter({ hasText: form.name });
  await expect(
    updatedRow.getByRole("cell", { name: "Processed", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Filter by form").selectOption(form.id);
  await page
    .getByLabel("Filter by processing status")
    .selectOption("processed");
  await page.getByLabel("Search answer words").fill("Ada");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(
    page.getByRole("link", { name: form.name, exact: true }),
  ).toBeVisible();
  await page.getByText("Displayed columns", { exact: true }).click();
  await page.getByRole("checkbox", { name: "Values", exact: true }).uncheck();
  await page
    .getByRole("checkbox", { name: "Answer: name", exact: true })
    .check();
  await expect(
    page.getByRole("columnheader", { name: "Values", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("columnheader", { name: "name", exact: true }),
  ).toBeVisible();
  const href = await page
    .getByRole("link", { name: "Export CSV" })
    .getAttribute("href");
  if (!href) throw new Error("Missing export link");
  const csv = await page.request.get(href);
  expect(csv.status()).toBe(200);
  expect(await csv.text()).toContain(submissionId);
  await page.getByRole("link", { name: form.name, exact: true }).click();
  await expect
    .poll(
      async () =>
        (
          await pool.query<{ status: string }>(
            "select status from outbox_events where aggregate_id = $1",
            [submissionId],
          )
        ).rows[0]?.status,
      { timeout: 20_000 },
    )
    .toBe("failed");
  await page
    .getByRole("button", { name: "Delete response", exact: true })
    .click();
  const deleteButton = page.getByRole("button", {
    name: "Permanently delete response",
    exact: true,
  });
  await expect(deleteButton).toBeDisabled();
  await expect(
    page.getByText(/Backup copies and data already received/),
  ).toBeVisible();
  await page
    .getByLabel(`Type submission ID ${submissionId} to confirm`)
    .fill(submissionId);
  await deleteButton.click();
  await expect(page).toHaveURL(`/app/${workspaceSlug}/submissions`);
  await expect(
    page.getByRole("link", { name: form.name, exact: true }),
  ).toHaveCount(0);
  await page.getByLabel("Filter by form").selectOption(form.id);
  await page
    .getByLabel("Filter by processing status")
    .selectOption("processed");
  await page.getByLabel("Search answer words").fill("Ada");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(
    page.getByRole("heading", { name: "No submissions", exact: true }),
  ).toBeVisible();
  expect(
    (
      await pool.query("select accepted_count from forms where id = $1", [
        form.id,
      ])
    ).rows[0]?.accepted_count,
  ).toBe(1);
  const deletedReplay = await page.request.post(
    `/api/forms/${form.slug}/submit`,
    {
      headers: {
        "Idempotency-Key":
          submittedRequest.headers()["idempotency-key"] ?? "missing",
      },
      data: { versionId, values: { name: "Ada private" } },
    },
  );
  expect(deletedReplay.status()).toBe(409);
  await oldTab.close();
});

test("marks selected New responses on one page and recovers when a selection is deleted", async ({
  page,
}) => {
  test.slow();
  const { form, versionId } = await createPublishedFixture(page);
  const responses = await pool.query<{ id: string; idempotency_key: string }>(
    `insert into submissions
       (form_id, form_version_id, received_values, normalized_values, utm, idempotency_key, created_at)
     select $1, $2, answer, answer, '{}', 'batch-' || n,
       timestamptz '2026-10-10 00:00:00+00' + n * interval '1 microsecond'
     from generate_series(1, 27) as n
     cross join lateral (select jsonb_build_object('name', 'Response ' || n) as answer) fixture
     returning id, idempotency_key`,
    [form.id, versionId],
  );
  const idFor = (n: number) => {
    const row = responses.rows.find(
      (response) => response.idempotency_key === `batch-${n}`,
    );
    if (!row) throw new Error(`Missing fixture response ${n}`);
    return row.id;
  };
  const listPath = `/api/admin/workspaces/${workspaceSlug}/submissions`;
  const checkbox = (n: number) =>
    page.getByRole("checkbox", {
      name: `Select response ${idFor(n)}`,
      exact: true,
    });
  const markSelected = async (count: number) => {
    const result = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        response.url().endsWith(`${listPath}/mark-processed`),
    );
    await page
      .getByRole("button", {
        name: `Mark as processed (${count})`,
        exact: true,
      })
      .click();
    return result;
  };
  const processedKeys = async () =>
    (
      await pool.query<{ idempotency_key: string }>(
        "select idempotency_key from submissions where form_id = $1 and processing_status = 'processed' order by idempotency_key",
        [form.id],
      )
    ).rows.map((row) => row.idempotency_key);

  await page.goto(`/app/${workspaceSlug}/submissions`);
  await page.getByLabel("Filter by form").selectOption(form.id);
  const processing = page.getByLabel("Filter by processing status");
  await processing.selectOption("new");
  await checkbox(27).check();
  await expect(
    page.getByRole("button", { name: "Mark as processed (1)" }),
  ).toBeEnabled();
  await page.setViewportSize({ width: 320, height: 900 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(320);
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(checkbox(27)).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Mark as processed (0)" }),
  ).toBeDisabled();

  await checkbox(2).press("Space");
  await expect(checkbox(2)).toBeChecked();
  expect((await markSelected(1)).status()).toBe(200);
  await expect(checkbox(2)).toHaveCount(0);
  await expect(checkbox(1)).toBeVisible();
  await expect(processing).toHaveValue("new");
  expect(await processedKeys()).toEqual(["batch-2"]);

  await page
    .getByRole("checkbox", { name: "Select this page", exact: true })
    .check();
  expect((await markSelected(1)).status()).toBe(200);
  await expect(checkbox(27)).toBeVisible();
  await expect(checkbox(27)).not.toBeChecked();
  await expect(checkbox(1)).toHaveCount(0);
  await expect(processing).toHaveValue("new");
  expect(await processedKeys()).toEqual(["batch-1", "batch-2"]);

  await checkbox(27).check();
  await checkbox(26).check();
  const deletedId = idFor(26);
  const deletion = await page.request.delete(`${listPath}/${deletedId}`, {
    data: { confirmation: deletedId },
  });
  expect(deletion.status()).toBe(200);
  expect((await markSelected(2)).status()).toBe(409);
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: /list has changed.+review your selection/i }),
  ).toBeVisible();
  await expect(checkbox(26)).toHaveCount(0);
  await expect(checkbox(27)).not.toBeChecked();
  expect(await processedKeys()).toEqual(["batch-1", "batch-2"]);
});

test("downloads visible columns across registration versions and pages without hidden answers", async ({
  page,
}) => {
  test.slow();
  const field = (key: string, label: string) =>
    ({
      id: crypto.randomUUID(),
      key,
      label,
      type: "shortText",
      required: true,
      width: "full",
    }) as const;
  const { form, schema, versionId, draftRevision } =
    await createPublishedFixture(page, [
      field("name", "Имя"),
      field("phone", "Телефон"),
      field("comment", "Комментарий"),
    ]);
  const title = "Регистрация волонтёров";
  const revised = await page.request.post(
    `/api/admin/workspaces/${workspaceSlug}/forms/${form.id}/publish`,
    {
      data: {
        expectedRevision: draftRevision,
        schema: {
          ...schema,
          title,
          fields: [field("shift", "Смена"), ...schema.fields],
        },
      },
    },
  );
  expect(revised.status()).toBe(201);
  const second = (await revised.json()).data;
  expect(second.versionNumber).toBe(2);

  await pool.query(
    `insert into submissions
      (form_id, form_version_id, received_values, normalized_values, utm, idempotency_key, created_at, processing_status)
     select $1, case when n <= 3 then $2::uuid else $3::uuid end, answers, answers, '{}',
       'registration-' || n, now() - (28 - n) * interval '1 minute',
       case when n = 28 then 'new' else 'processed' end
     from generate_series(1, 28) n
     cross join lateral (select jsonb_strip_nulls(jsonb_build_object(
       'name', 'Волонтёр ' || n, 'phone', 'private-phone-' || n,
       'comment', 'private-comment-' || n, 'shift', case when n > 3 then 'Смена ' || n end
     )) as answers) fixture`,
    [form.id, versionId, second.id],
  );
  await page.goto(`/app/${workspaceSlug}/submissions`);
  const visible = "Export visible columns";
  await expect(page.getByRole("link", { name: visible })).toHaveCount(0);
  await page.getByLabel("Filter by form").selectOption(form.id);
  await page.getByText("Displayed columns", { exact: true }).click();
  const checkbox = (name: string) =>
    page.getByRole("checkbox", { name, exact: true });
  for (const key of ["phone", "comment", "shift", "name"]) {
    await checkbox(`Answer: ${key}`).check();
  }
  for (const column of [
    "Answer: phone",
    "Answer: comment",
    "Values",
    "Delivery",
    "Received",
  ]) {
    await checkbox(column).uncheck();
  }
  await page
    .getByLabel("Filter by processing status")
    .selectOption("processed");
  await expect(page.getByRole("columnheader")).toHaveText([
    "Select this page",
    "Form",
    "Version",
    "shift",
    "name",
    "Processing",
  ]);
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await checkbox("Select this page").check();

  const downloadCsv = async (name: string) => {
    const download = page.waitForEvent("download");
    await page.getByRole("link", { name, exact: true }).click();
    const raw = await readFile(await (await download).path(), "utf8");
    // All fixture cells are quoted and contain no embedded quotes or newlines.
    return raw
      .trimEnd()
      .split("\r\n")
      .map((line) => line.slice(1, -1).split('","'));
  };
  const expected = Array.from({ length: 27 }, (_, i) => 27 - i);
  const selected = await downloadCsv(visible);
  expect(selected).toEqual([
    ["form", "version", "shift", "name", "processing_status"],
    ...expected.map((n) => [
      title,
      n <= 3 ? "1" : "2",
      n <= 3 ? "" : `Смена ${n}`,
      `Волонтёр ${n}`,
      "processed",
    ]),
  ]);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("link", { name: visible })).toBeVisible();
  const [headers, ...rows] = await downloadCsv("Export CSV");
  expect(headers).toEqual([
    "submission_id",
    "form",
    "version",
    "received_at",
    "delivery_status",
    "comment",
    "name",
    "phone",
    "shift",
    "processing_status",
  ]);
  expect(rows.map((row) => row.slice(5))).toEqual(
    expected.map((n) => [
      `private-comment-${n}`,
      `Волонтёр ${n}`,
      `private-phone-${n}`,
      n <= 3 ? "" : `Смена ${n}`,
      "processed",
    ]),
  );
});

test("auto-resizes multiple cross-origin embeds and ignores forged messages while preserving plain iframes", async ({
  page,
}) => {
  test.slow();
  const { form } = await createPublishedFixture(page, [
    {
      id: crypto.randomUUID(),
      key: "name",
      label: "Name",
      type: "shortText",
      required: true,
      width: "full",
      validation: { minLength: 3 },
    },
    {
      id: crypto.randomUUID(),
      key: "more",
      label: "More details",
      type: "checkbox",
      required: false,
      width: "full",
    },
    {
      id: crypto.randomUUID(),
      key: "details",
      label: "Details",
      type: "longText",
      required: false,
      width: "full",
      visibility: { fieldKey: "more", operator: "equals", value: true },
    },
  ]);
  // Use an actual loopback document. A fulfilled synthetic document has an
  // unknown address space in Chromium and blocks local-network child frames.
  await page.goto("http://127.0.0.1:3000/");
  await page.evaluate((slug) => {
    const events: Array<{ type: string; keys: string[]; frame: string }> = [];
    (window as unknown as { embedEvents: typeof events }).embedEvents = events;
    for (const type of ["ready", "submitted"])
      window.addEventListener(`formforge:${type}`, (event) => {
        events.push({
          type,
          keys: Object.keys((event as CustomEvent).detail),
          frame: (event.target as HTMLIFrameElement).id,
        });
      });
    for (const id of ["first", "second", "plain"]) {
      const frame = document.createElement("iframe");
      frame.id = id;
      if (id !== "plain") frame.setAttribute("data-form-forge", "");
      frame.src = `http://localhost:3000/f/${slug}?embed=1`;
      frame.width = "600";
      frame.height = "640";
      document.body.append(frame);
    }
  }, form.slug);
  await page.addScriptTag({ url: "/embed.js" });
  const first = page.frameLocator("#first");
  await expect(
    first.getByRole("textbox", { name: "Name", exact: true }),
  ).toBeVisible();
  await expect
    .poll(() => page.locator("#first").evaluate((node) => node.style.height))
    .not.toBe("");
  await expect
    .poll(() => page.locator("#second").evaluate((node) => node.style.height))
    .not.toBe("");
  const height = () =>
    page
      .locator("#first")
      .evaluate((node) => Number.parseInt(node.style.height, 10));
  const initialHeight = await height();
  const secondHeight = await page
    .locator("#second")
    .evaluate((node) => node.style.height);
  await page.evaluate(() => {
    const element = document.querySelector<HTMLIFrameElement>("#first");
    const second = document.querySelector<HTMLIFrameElement>("#second");
    if (!element || !second) throw new Error("Missing frames");
    const channel = new URL(element.src).searchParams.get("ff_embed_id");
    for (const [origin, source, patch] of [
      ["https://attacker.example", element.contentWindow, {}],
      ["http://localhost:3000", window, {}],
      ["http://localhost:3000", second.contentWindow, {}],
      ["http://localhost:3000", element.contentWindow, { channel: "wrong" }],
      ["http://localhost:3000", element.contentWindow, { height: "9999" }],
    ] as const)
      window.dispatchEvent(
        new MessageEvent("message", {
          origin,
          source,
          data: {
            protocol: "form-forge/embed",
            version: 1,
            channel,
            type: "resize",
            height: 9999,
            ...patch,
          },
        }),
      );
  });
  expect(await height()).toBe(initialHeight);
  await first.getByRole("textbox", { name: "Name", exact: true }).fill("a");
  await first.getByRole("button", { name: "Submit", exact: true }).click();
  await expect(
    first
      .locator('p[role="alert"]')
      .filter({ hasText: "Must contain at least 3 characters" }),
  ).toBeVisible();
  await expect.poll(height).toBeGreaterThan(initialHeight);
  const errorHeight = await height();
  await first.getByLabel("More details").check();
  await expect(first.getByLabel("Details", { exact: true })).toBeVisible();
  await expect.poll(height).toBeGreaterThan(errorHeight);
  const expandedHeight = await height();
  await first
    .getByRole("textbox", { name: "Name", exact: true })
    .fill("Ada embed");
  await first.getByRole("button", { name: "Submit", exact: true }).click();
  await expect(first.getByRole("status")).toBeVisible();
  await expect.poll(height).toBeLessThan(expandedHeight);
  expect(
    await page.locator("#second").evaluate((node) => node.style.height),
  ).toBe(secondHeight);
  await expect(
    page
      .frameLocator("#plain")
      .getByRole("textbox", { name: "Name", exact: true }),
  ).toBeVisible();
  expect(
    await page.locator("#plain").evaluate((node) => node.style.height),
  ).toBe("");
  expect(await page.locator("#plain").getAttribute("height")).toBe("640");
  const events = await page.evaluate(
    () =>
      (
        window as unknown as {
          embedEvents: Array<{ type: string; keys: string[]; frame: string }>;
        }
      ).embedEvents,
  );
  expect(
    events.some((event) => event.type === "ready" && event.frame === "first"),
  ).toBe(true);
  expect(
    events.some((event) => event.type === "ready" && event.frame === "second"),
  ).toBe(true);
  expect(events.filter((event) => event.type === "submitted")).toEqual([
    { type: "submitted", keys: ["iframe"], frame: "first" },
  ]);
  await page.evaluate(() =>
    (
      window as unknown as { FormForgeEmbed: { destroyAll: () => void } }
    ).FormForgeEmbed.destroyAll(),
  );
});

const saveIntakeSettings = async (page: Page) => {
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === "PUT" &&
      response.url().endsWith("/policy"),
  );
  await page.getByRole("button", { name: "Save intake settings" }).click();
  const response = await saved;
  expect(response.status()).toBe(200);
  await expect(
    page.getByText("Intake settings saved", { exact: true }),
  ).toBeVisible();
  return response;
};

const openForms = async (page: Page) => {
  await page.context().addCookies([
    {
      domain: "localhost",
      httpOnly: true,
      name: "next-auth.session-token",
      path: "/",
      value: sessionToken,
    },
  ]);
  await page.goto(`/app/${workspaceSlug}/forms`);
};

const publishFromEditor = async (page: Page) => {
  page.once("dialog", (dialog) => dialog.accept());
  const publish = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().endsWith("/publish"),
    { timeout: 15_000 },
  );
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  expect((await publish).status()).toBe(201);
  const path = await page
    .getByRole("link", { name: "Open form" })
    .getAttribute("href");
  if (!path) throw new Error("The editor did not link to the published form");
  return path;
};

const openEmbeddedForm = async (page: Page, path: string) => {
  await page.goto("http://127.0.0.1:3000/");
  await page.evaluate((path) => {
    const frame = document.createElement("iframe");
    const url = new URL(path, "http://localhost:3000");
    url.searchParams.set("embed", "1");
    frame.title = "Test form";
    frame.src = url.href;
    frame.width = "600";
    frame.height = "700";
    document.body.append(frame);
  }, path);
  return page.frameLocator('iframe[title="Test form"]');
};

const registrationFields = (): FormSchemaV1["fields"] => [
  {
    id: crypto.randomUUID(),
    key: "name",
    label: "Name",
    type: "shortText",
    required: true,
    width: "full",
  },
  {
    id: crypto.randomUUID(),
    key: "shift",
    label: "Shift",
    type: "select",
    required: true,
    width: "full",
    allowPrefill: true,
    options: [
      { label: "Morning", value: "am" },
      { label: "Evening", value: "pm" },
    ],
  },
];

test("cancels a registration from the first version and admits one replacement across versions", async ({
  page,
  browser,
}) => {
  test.slow();
  const { form, versionId, schema, draftRevision } =
    await createPublishedFixture(page, registrationFields());
  const path = `/f/${form.slug}`;
  const editor = `/app/${workspaceSlug}/forms/${form.id}`;
  await page.goto(editor);
  await page.getByLabel("Maximum places").fill("3");
  await page.getByLabel("Limit places by option").selectOption("shift");
  await page.getByLabel("Morning (am)").fill("2");
  await page.getByLabel("Evening (pm)").fill("1");
  await saveIntakeSettings(page);

  const state = async () =>
    (
      await pool.query(
        `
    select accepted_count, occupied_count, option_seats->'options' as options,
      (select count from usage_buckets where key='submissions:' || f.workspace_id) as quota,
      (select count(*)::int from submissions where form_id=f.id) as responses,
      (select count(*)::int from outbox_events e join submissions s on s.id=e.aggregate_id
       where s.form_id=f.id and e.type='submission.received') as events
    from forms f where id=$1`,
        [form.id],
      )
    ).rows[0];
  const baseline = (await state()).quota ?? 0;
  const guest = await browser.newPage();
  const host = await browser.newPage();
  const send = (
    visitor: Page,
    name: string,
    shift = "am",
    version = versionId,
  ) =>
    visitor.request.post(`/api/forms/${form.slug}/submit`, {
      headers: { "Idempotency-Key": name },
      data: { versionId: version, values: { name, shift } },
    });
  try {
    const original = await send(guest, "Ada");
    expect(original.status()).toBe(201);
    const id = (await original.json()).data.submissionId;
    // Keep the detail open while other guests take the remaining places.
    await page.goto(`/app/${workspaceSlug}/submissions/${id}`);
    const cancel = page.getByRole("button", { name: "Cancel registration" });
    await expect(cancel).toBeVisible();
    expect((await send(guest, "Ben")).status()).toBe(201);
    expect((await send(guest, "Cam", "pm")).status()).toBe(201);
    const shift = schema.fields.find((field) => field.key === "shift");
    if (shift?.type !== "select" || !shift.options[0])
      throw new Error("Missing morning shift");
    shift.options[0].label = "Early shift";
    const published = await page.request.post(
      `/api/admin/workspaces/${workspaceSlug}/forms/${form.id}/publish`,
      {
        data: { expectedRevision: draftRevision, schema },
      },
    );
    expect(published.status()).toBe(201);
    const latest = (await published.json()).data.id;
    await guest.goto(path);
    const frame = await openEmbeddedForm(host, path);
    for (const surface of [guest, frame])
      await expect(
        surface.getByText("This form is no longer accepting responses."),
      ).toBeVisible();

    await cancel.click();
    const widths = [1280, 375];
    for (const width of widths) {
      await page.setViewportSize({ width, height: 812 });
      await expect(
        page.getByText("Release one place for Morning (am)."),
      ).toBeVisible();
      await expect(page.getByText("Places taken: 3 → 2 / 3")).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Confirm cancellation" }),
      ).toBeInViewport();
    }
    await page.getByRole("button", { name: "Confirm cancellation" }).click();
    const status = page
      .getByRole("status")
      .filter({ hasText: "Registration cancelled" });
    await expect(status).toBeVisible();
    const timestamp = await status.locator("time").getAttribute("datetime");
    expect(timestamp).toBeTruthy();
    await page.reload();
    await expect(status).toContainText("Playwright user");
    await expect(status.locator("time")).toHaveAttribute(
      "datetime",
      String(timestamp),
    );
    await expect(cancel).toHaveCount(0);
    await expect(
      page.getByRole("definition").filter({ hasText: /^Ada$/ }),
    ).toBeVisible();
    await expect(
      page.getByRole("definition").filter({ hasText: /^am$/ }),
    ).toBeVisible();
    expect(await state()).toMatchObject({
      accepted_count: 3,
      occupied_count: 2,
      quota: baseline + 3,
      responses: 3,
      events: 3,
      options: [
        { value: "am", occupiedCount: 1, limit: 2 },
        { value: "pm", occupiedCount: 1, limit: 1 },
      ],
    });
    await page.setViewportSize({ width: 1280, height: 812 });
    await page.goto(editor);
    await expect(
      page
        .getByRole("main")
        .getByText(/Places taken: 2.*Responses accepted so far: 3/),
    ).toBeVisible();
    await expect(
      page.getByLabel("Early shift (am)"),
    ).toHaveAccessibleDescription("Places taken: 1");
    await expect(page.getByLabel("Evening (pm)")).toHaveAccessibleDescription(
      "Places taken: 1",
    );
    await page.goto(`/app/${workspaceSlug}/submissions`);
    await expect(
      page.getByRole("link", {
        name: `${form.name} Registration cancelled`,
        exact: true,
      }),
    ).toHaveAttribute("href", `/app/${workspaceSlug}/submissions/${id}`);
    const iframe = host.locator('iframe[title="Test form"]');
    for (const width of widths) {
      await guest.setViewportSize({ width, height: 812 });
      await host.setViewportSize({ width, height: 812 });
      await guest.reload();
      await iframe.evaluate((node, width) => {
        node.setAttribute("width", String(width));
        node.setAttribute("src", node.getAttribute("src") ?? "");
      }, width);
      for (const surface of [guest, frame]) {
        const dropdown = surface.getByLabel("Shift");
        await expect(
          dropdown.getByRole("option", { name: "Evening (full)" }),
        ).toBeDisabled();
        await dropdown.selectOption({ label: "Early shift" });
        await expect(dropdown).toHaveValue("am");
      }
    }
    const race = await Promise.all([
      send(guest, "Dan"),
      send(host, "Eve", "am", latest),
    ]);
    expect(race.map((result) => result.status()).sort()).toEqual([201, 409]);
    const replay = await send(guest, "Ada");
    expect(replay.status()).toBe(200);
    expect((await replay.json()).data).toEqual({
      duplicate: true,
      status: "accepted",
      submissionId: id,
    });
    expect(await state()).toMatchObject({
      accepted_count: 4,
      occupied_count: 3,
      quota: baseline + 4,
      responses: 4,
      events: 4,
      options: [
        { value: "am", occupiedCount: 2, acceptedCount: 3 },
        { value: "pm", occupiedCount: 1, acceptedCount: 1 },
      ],
    });
  } finally {
    await guest.close();
    await host.close();
  }
});

for (const frozen of [false, true]) {
  test(`recovers from a full shift with a saved ${frozen ? "frozen retry" : "open response"}`, async ({
    page,
    browser,
  }) => {
    test.slow();
    const { form } = await createPublishedFixture(page, registrationFields());
    const path = `/f/${form.slug}`;
    const submitPath = `/api/forms/${form.slug}/submit`;
    await page.goto(`/app/${workspaceSlug}/forms/${form.id}`);
    await page.getByLabel("Limit places by option").selectOption("shift");
    const morning = page.getByLabel("Morning (am)");
    await morning.fill("1");
    await page.getByLabel("Evening (pm)").fill("15");
    await saveIntakeSettings(page);

    const winner = await page.context().newPage();
    const other = await browser.newContext({
      viewport: { width: 375, height: 812 },
    });
    try {
      const host = await other.newPage();
      await winner.goto(path);
      const loser = frozen ? await openEmbeddedForm(host, path) : host;
      if (frozen) {
        // Wait for the cross-origin frame to hydrate before enabling local saves.
        const iframe = host.locator('iframe[title="Test form"]');
        await iframe.evaluate((node) =>
          node.setAttribute("data-form-forge", ""),
        );
        await host.addScriptTag({ url: "/embed.js" });
        await expect
          .poll(() =>
            iframe.evaluate((node) => Number.parseInt(node.style.height, 10)),
          )
          .toBeGreaterThan(0);
      } else await host.goto(path);
      const shift = loser.getByLabel("Shift");
      const name = loser.getByLabel("Name");
      const submit = loser.getByRole("button", { name: "Submit", exact: true });
      const retry = loser.getByRole("button", {
        name: "Retry original attempt",
      });
      await loser.getByLabel("Save answers on this device").check();
      await name.fill("Grace");
      await shift.selectOption("am");
      await expect(loser.getByText(/^Saved on this device at/)).toBeVisible();
      let frozenKey: string | undefined;
      if (frozen) {
        await host.route(submitPath, (route) => route.abort(), { times: 1 });
        const original = host.waitForRequest(submitPath);
        await submit.click();
        frozenKey = (await original).headers()["idempotency-key"];
        await expect(retry).toBeVisible();
      }
      await winner.getByLabel("Save answers on this device").check();
      await winner.getByLabel("Name").fill("Ada");
      await winner.getByLabel("Shift").selectOption("am");
      await winner.route(
        submitPath,
        async (route) => {
          expect((await route.fetch()).status()).toBe(201);
          await route.abort();
        },
        { times: 1 },
      );
      await winner.getByRole("button", { name: "Submit", exact: true }).click();
      if (frozen) {
        await expect(
          winner.getByRole("button", { name: "Retry original attempt" }),
        ).toBeVisible();
        await winner.reload();
        await winner
          .getByRole("button", { name: "Resume", exact: true })
          .click();
        await expect(winner.getByLabel("Name")).toHaveValue("Ada");
        await expect(winner.getByLabel("Shift")).toHaveValue("");
      }
      const replay = winner.waitForResponse(submitPath);
      await winner
        .getByRole("button", { name: "Retry original attempt" })
        .click();
      expect((await replay).status()).toBe(200);
      await expect(winner.getByText("Thank you")).toBeVisible();

      const rejected = host.waitForResponse(submitPath);
      await (frozen ? retry : submit).click();
      const conflict = await rejected;
      expect(conflict.status()).toBe(409);
      if (frozen)
        expect(conflict.request().headers()["idempotency-key"]).toBe(frozenKey);
      expect(await conflict.json()).toMatchObject({
        error: {
          code: "OPTION_FULL",
          fullOptions: { fieldKey: "shift", values: ["am"] },
        },
      });
      await expect(shift).toHaveAccessibleDescription(
        "This option is full. Choose another option.",
      );
      await expect(shift).toHaveValue("");
      await expect(
        shift.getByRole("option", { name: "Morning (full)" }),
      ).toBeDisabled();
      await expect(name).toHaveValue("Grace");
      await expect(retry).toHaveCount(0);
      if (!frozen) {
        await host.reload();
        await loser
          .getByRole("button", { name: "Resume", exact: true })
          .click();
        await expect(name).toHaveValue("Grace");
        await expect(retry).toHaveCount(0);
      }
      await shift.selectOption("pm");
      const corrected = host.waitForResponse(submitPath);
      await submit.click();
      const accepted = await corrected;
      expect(accepted.status()).toBe(201);
      expect(accepted.request().postDataJSON().values).toEqual({
        name: "Grace",
        shift: "pm",
      });
      expect(accepted.request().headers()["idempotency-key"]).not.toBe(
        conflict.request().headers()["idempotency-key"],
      );
      await expect(loser.getByText("Thank you")).toBeVisible();
      await winner.goto(`${path}?prefill=shift:am`);
      await expect(winner.getByLabel("Shift")).toHaveValue("");
      await expect(
        winner.getByRole("option", { name: "Morning (full)" }),
      ).toBeDisabled();
      await page.reload();
      await expect(morning).toHaveAccessibleDescription("Places taken: 1");
      await expect(page.getByLabel("Evening (pm)")).toHaveAccessibleDescription(
        "Places taken: 1",
      );
      await expect(page.getByLabel("Limit places by option")).toBeDisabled();
    } finally {
      await other.close();
    }
  });
}

const selectTemplate = (page: Page, raw: string) =>
  page.getByLabel("Template file").setInputFiles({
    name: "registration.form-template.json",
    mimeType: "application/json",
    buffer: Buffer.from(raw),
  });

test("shows each published version's next action only after acceptance on the page and in an iframe", async ({
  page,
  context,
}) => {
  test.slow();
  const origin = "https://schedule.example.test";
  const morning = {
    label: "Choose an interview time in the morning",
    url: `${origin}/morning?slot=09%3A30#calendar`,
  };
  const afternoon = {
    label: "Choose an interview time in the afternoon",
    url: `${origin}/afternoon?slot=14%3A00#calendar`,
  };
  await context.route(`${origin}/**`, (route) =>
    route.fulfill({ contentType: "text/plain", body: "Interview calendar" }),
  );

  await openForms(page);
  await page.getByRole("button", { name: "New form" }).first().click();
  await page.getByLabel("Name").fill("Interview application");
  await page.getByRole("button", { name: "Create form" }).click();
  await page.getByRole("button", { name: "Add field", exact: true }).click();
  await page.getByLabel("Label", { exact: true }).fill("Candidate name");
  await page.getByLabel("Key", { exact: true }).fill("name");
  await page.getByLabel("Required", { exact: true }).check();
  const addAction = page.getByRole("button", { name: "Add next action" });
  const publish = page.getByRole("button", { name: "Publish", exact: true });
  const label = page.getByLabel("Next action label");
  const url = page.getByLabel("Next action URL");
  await addAction.click();
  await expect(publish).toBeDisabled();
  await page.getByRole("button", { name: "Remove next action" }).click();
  await expect(label).toHaveCount(0);
  await expect(publish).toBeEnabled();
  await addAction.click();
  await label.fill(morning.label);
  await url.fill(morning.url.replace("https:", "http:"));
  await expect(publish).toBeDisabled();
  await url.fill(morning.url);
  const path = await publishFromEditor(page);
  const publicApiPath = path.replace("/f/", "/api/forms/");
  const submitPath = `${publicApiPath}/submit`;

  const openVersion = async (versionNumber: number, action: typeof morning) => {
    const response = await page.request.get(publicApiPath);
    expect(response.ok()).toBe(true);
    const published = (await response.json()) as {
      data: { versionId: string };
    };
    expect(published).toMatchObject({
      data: { versionNumber, schema: { settings: { successAction: action } } },
    });

    const hosted = await context.newPage();
    await hosted.setViewportSize({ width: 320, height: 900 });
    await hosted.goto(path);
    const host = await context.newPage();
    const frame = await openEmbeddedForm(host, path);
    const iframe = host.locator('iframe[title="Test form"]');
    await iframe.evaluate((node) => {
      node.setAttribute("data-form-forge", "");
      node.dataset.submissions = "0";
      node.addEventListener("formforge:ready", () => {
        node.dataset.ready = "true";
      });
      node.addEventListener("formforge:submitted", () => {
        node.dataset.submissions = String(Number(node.dataset.submissions) + 1);
      });
    });
    await host.addScriptTag({ url: "/embed.js" });
    await expect(iframe).toHaveAttribute("data-ready", "true");
    for (const surface of [hosted, frame]) {
      await expect(surface.getByLabel("Candidate name")).toBeVisible();
      await expect(
        surface.getByRole("link", { name: /^Choose an interview time/ }),
      ).toHaveCount(0);
    }
    return { hosted, host, iframe, frame, versionId: published.data.versionId };
  };

  const v1 = await openVersion(1, morning);
  await expect(label).toHaveValue(morning.label);
  await expect(url).toHaveValue(morning.url);
  await label.fill(afternoon.label);
  await url.fill(afternoon.url);
  await page.getByRole("button", { name: "Inspect", exact: true }).click();
  const comparison = page.getByRole("dialog");
  for (const text of [
    "Next action label",
    "Next action URL",
    morning.label,
    morning.url,
    afternoon.label,
    afternoon.url,
  ]) {
    await expect(comparison.getByText(text, { exact: true })).toBeVisible();
  }
  await comparison.getByRole("button", { name: "Close dialog" }).click();
  await publishFromEditor(page);
  const v2 = await openVersion(2, afternoon);

  for (const [tab, surface] of [
    [v1.hosted, v1.hosted],
    [v1.host, v1.frame],
  ] as const) {
    await tab.route(
      `**${submitPath}`,
      (route) =>
        route.continue({
          postData: JSON.stringify({
            ...route.request().postDataJSON(),
            values: { name: "" },
          }),
        }),
      { times: 1 },
    );
    await surface.getByLabel("Candidate name").fill("Rejected candidate");
    const rejected = tab.waitForResponse((response) =>
      response.url().endsWith(submitPath),
    );
    await surface.getByRole("button", { name: "Submit", exact: true }).click();
    expect((await rejected).status()).toBe(422);
    await expect(
      surface.getByLabel("Candidate name"),
    ).toHaveAccessibleDescription("This field is required");
    await expect(
      surface.getByRole("link", { name: /^Choose an interview time/ }),
    ).toHaveCount(0);
  }
  await expect(v1.iframe).toHaveAttribute("data-submissions", "0");

  for (const [version, action] of [
    [v1, morning],
    [v2, afternoon],
  ] as const) {
    const hostUrl = version.host.url();
    for (const [tab, surface] of [
      [version.hosted, version.hosted],
      [version.host, version.frame],
    ] as const) {
      await surface.getByLabel("Candidate name").fill("Accepted candidate");
      const submitted = tab.waitForResponse((response) =>
        response.url().endsWith(submitPath),
      );
      await surface
        .getByRole("button", { name: "Submit", exact: true })
        .click();
      const response = await submitted;
      expect(response.status()).toBe(201);
      expect(response.request().postDataJSON().versionId).toBe(
        version.versionId,
      );
      expect(await response.json()).toMatchObject({
        data: { status: "accepted" },
      });

      const link = surface.getByRole("link", {
        name: action.label,
        exact: true,
      });
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute("href", action.url);
      const destinationRequest = context.waitForEvent(
        "request",
        (request) =>
          request.isNavigationRequest() &&
          request.url().startsWith(`${origin}/`),
      );
      const opened = context.waitForEvent("page");
      if (surface === version.hosted) {
        expect(
          await tab.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(320);
        await link.press("Enter");
      } else {
        await expect(version.iframe).toHaveAttribute("data-submissions", "1");
        await link.click();
      }
      const destination = await opened;
      await expect(destination.getByText("Interview calendar")).toBeVisible();
      await expect(destination).toHaveURL(action.url);
      expect(
        (await (await destinationRequest).allHeaders()).referer,
      ).toBeUndefined();
      await expect(link).toBeVisible();
      await destination.close();
    }
    await expect(version.host).toHaveURL(hostUrl);
    await expect(version.iframe).toHaveAttribute("data-submissions", "1");
  }
});

test("copies a prefilled link from the published version and honors edits and drafts on public forms", async ({
  page,
  context,
}) => {
  test.slow();
  const workshop = "Встреча 🗓 + Q&A #1: утро";
  await openForms(page);
  await page.getByRole("button", { name: "New form" }).first().click();
  await page.getByLabel("Name").fill("Meeting registration");
  await page.getByRole("button", { name: "Create form" }).click();

  await page.getByRole("button", { name: "Add field", exact: true }).click();
  await page.getByLabel("Type", { exact: true }).selectOption("select");
  await page.getByLabel("Label", { exact: true }).fill("Meeting");
  await page.getByLabel("Key", { exact: true }).fill("meeting");
  await page.getByLabel("Option 1 label").fill("Workshop");
  await page.getByLabel("Option 1 value").fill(workshop);
  await page.getByRole("button", { name: "Add option", exact: true }).click();
  await page.getByLabel("Option 2 label").fill("Evening meeting");
  await page.getByLabel("Option 2 value").fill("evening");
  const allowPrefill = page.getByLabel("Allow prefilling from a link");
  await allowPrefill.check();
  await page.getByRole("button", { name: "Add field after field 1" }).click();
  await page.getByLabel("Label", { exact: true }).nth(1).fill("Workshop topic");
  await page.getByLabel("Required", { exact: true }).nth(1).check();
  await page.getByLabel("Visibility source field").selectOption("meeting");
  await page.getByLabel("Visibility comparison value").selectOption(workshop);
  const path = await publishFromEditor(page);

  await allowPrefill.uncheck();
  await page.getByLabel("Option 1 label").fill("Revised workshop");
  await page.getByLabel("Option 1 value").fill("revised");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Draft saved", { exact: true })).toBeVisible();
  await page.reload();
  await expect(allowPrefill).not.toBeChecked();
  const publishedOption = page.getByLabel("Meeting option", { exact: true });
  await expect(
    publishedOption.getByRole("option", { name: "Workshop", exact: true }),
  ).toHaveCount(1);
  await expect(
    publishedOption.getByRole("option", { name: "Revised workshop" }),
  ).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: "http://localhost:3000",
  });
  const copyLink = page.getByRole("button", { name: "Copy link", exact: true });
  await expect(async () => {
    await publishedOption.selectOption({ label: "Workshop" });
    await expect(copyLink).toBeEnabled({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await copyLink.click();
  await expect(page.getByText("Link copied", { exact: true })).toBeVisible();
  const link = new URL(
    await page.evaluate(() => navigator.clipboard.readText()),
  );
  expect(link.pathname).toBe(path);
  expect(link.searchParams.getAll("prefill")).toEqual([`meeting:${workshop}`]);

  const hosted = await context.newPage();
  await hosted.goto(link.href);
  const embedPage = await context.newPage();
  const frame = await openEmbeddedForm(embedPage, link.href);
  for (const [tab, surface] of [
    [hosted, hosted],
    [embedPage, frame],
  ] as const) {
    const meeting = surface.getByLabel("Meeting", { exact: true });
    const topic = surface.getByRole("textbox", { name: "Workshop topic" });
    await expect(meeting).toHaveValue(workshop);
    await expect(
      surface.getByText(/The value is visible in the URL/),
    ).toBeVisible();
    await expect(topic).toBeVisible();
    await topic.fill("Only for the workshop");
    await meeting.selectOption("evening");
    await expect(topic).toHaveCount(0);
    if (tab === hosted) {
      await hosted.evaluate(
        (path) => history.replaceState(null, "", path),
        path,
      );
      await expect(meeting).toHaveValue("evening");
    }
    const submitted = tab.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        response.url().endsWith("/submit"),
    );
    await surface.getByRole("button", { name: "Submit", exact: true }).click();
    const response = await submitted;
    expect(response.status()).toBe(201);
    expect(response.request().postDataJSON().values).toEqual({
      meeting: "evening",
    });
    await expect(
      surface.getByRole("heading", { name: "Thank you" }),
    ).toBeVisible();
  }

  const duplicated = new URL(link);
  duplicated.searchParams.append("prefill", `meeting:${workshop}`);
  await hosted.goto(duplicated.href);
  const meeting = hosted.getByLabel("Meeting", { exact: true });
  await expect(meeting).toHaveValue("");
  await expect(hosted.getByText(/The value is visible in the URL/)).toHaveCount(
    0,
  );

  await hosted.goto(link.href);
  await meeting.selectOption("evening");
  await hosted.getByLabel("Save answers on this device").check();
  await expect(hosted.getByText(/Saved on this device at/)).toBeVisible();
  await hosted.reload();
  await hosted.getByRole("button", { name: "Resume", exact: true }).click();
  await expect(meeting).toHaveValue("evening");
  await expect(
    hosted.getByRole("textbox", { name: "Workshop topic" }),
  ).toHaveCount(0);
  await meeting.selectOption("");
  await expect(hosted.getByText("Saving changes…")).toBeVisible();
  await expect(hosted.getByText(/Saved on this device at/)).toBeVisible();
  await hosted.reload();
  await expect(meeting).toHaveValue(workshop);
  await hosted.getByRole("button", { name: "Resume", exact: true }).click();
  await expect(meeting).toHaveValue("");
  await expect(hosted.getByText(/The value is visible in the URL/)).toHaveCount(
    0,
  );

  await allowPrefill.check();
  await publishFromEditor(page);
  await expect(
    publishedOption.getByRole("option", { name: "Revised workshop" }),
  ).toHaveCount(1);
  await hosted.reload();
  await expect(meeting).toHaveValue("");
  await expect(
    hosted.getByRole("textbox", { name: "Workshop topic" }),
  ).toHaveCount(0);

  await allowPrefill.uncheck();
  await publishFromEditor(page);
  await expect(
    page.getByRole("heading", { name: "Prefilled links" }),
  ).toHaveCount(0);
  const revised = new URL(link);
  revised.searchParams.set("prefill", "meeting:revised");
  await hosted.goto(revised.href);
  await expect(meeting).toHaveValue("");
});

test("publishes Russian system text on both surfaces and keeps the open version and retry bound together", async ({
  page,
  context,
}) => {
  test.slow();
  const title = "Регистрация / Workshop";
  const hint = "Как к вам обращаться?";
  const completion = "Your seat is reserved. До встречи!";
  await openForms(page);
  await page.getByRole("button", { name: "New form" }).first().click();
  await page.getByLabel("Name").fill(title);
  await page.getByRole("button", { name: "Create form" }).click();
  const language = page.getByLabel("Form language");
  await expect(language).toHaveValue("en");
  await language.selectOption({ label: "Русский" });
  await expect(page.getByLabel("Submit button")).toHaveValue("Submit");
  await expect(page.getByLabel("Success title")).toHaveValue("Thank you");
  await page.getByLabel("Success title").fill("Место за вами");
  await page.getByLabel("Success message").fill(completion);

  const addField = page.getByRole("button", { name: "Add field", exact: true });
  await addField.click();
  await page.getByLabel("Label", { exact: true }).fill("Ваше имя");
  await page.getByLabel("Key", { exact: true }).fill("name");
  await page.getByLabel("Required", { exact: true }).check();
  await page.getByLabel("Help text").fill(hint);
  await page.getByLabel("Minimum length").fill("3");
  await page.getByRole("button", { name: "Add field after field 1" }).click();
  await page.getByLabel("Type", { exact: true }).nth(1).selectOption("select");
  await page.getByLabel("Label", { exact: true }).nth(1).fill("Сеанс");
  await page.getByLabel("Key", { exact: true }).nth(1).fill("slot");
  await page.getByLabel("Option 1 label").fill("Saturday / Суббота");
  await page.getByLabel("Allow prefilling from a link").check();
  const path = await publishFromEditor(page);
  await page.reload();
  await expect(language).toHaveValue("ru");

  const hosted = await context.newPage();
  await hosted.setViewportSize({ width: 390, height: 844 });
  const prefilledPath = `${path}?prefill=slot%3Aoption_1`;
  await hosted.goto(prefilledPath);
  const embedPage = await context.newPage();
  const frame = await openEmbeddedForm(embedPage, prefilledPath);
  for (const surface of [hosted, frame]) {
    await expect(surface.getByRole("heading", { name: title })).toBeVisible();
    await expect(surface.locator("form")).toHaveAttribute("lang", "ru");
    await expect(
      surface.getByLabel("Сеанс").locator('option[value=""]'),
    ).toHaveText("Выберите вариант");
    await expect(
      surface.getByLabel("Сеанс").locator('option[value="option_1"]'),
    ).toHaveText("Saturday / Суббота");
    await expect(surface.getByLabel("Сеанс")).toHaveValue("option_1");
    await expect(surface.getByText(/Ответ подставлен из ссылки/)).toBeVisible();
    await expect(
      surface.getByLabel("Сохранять ответы на этом устройстве"),
    ).toBeVisible();
    await surface.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(surface.getByText("Исправьте ошибки:")).toBeVisible();
    await expect(surface.getByLabel("Ваше имя")).toHaveAccessibleDescription(
      `${hint} Заполните это поле`,
    );
  }
  expect(
    await hosted.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await frame.getByLabel("Ваше имя").fill("Анна");
  await frame.getByLabel("Сеанс").selectOption("option_1");
  await frame.getByRole("button", { name: "Submit", exact: true }).click();
  await expect(
    frame.getByRole("heading", { name: "Место за вами" }),
  ).toBeVisible();
  await expect(frame.getByText(completion)).toBeVisible();

  const apiPath = path.replace("/f/", "/api/forms/");
  const submitRoute = `**${apiPath}/submit`;
  const name = hosted.getByLabel("Ваше имя");
  await hosted.getByLabel("Сохранять ответы на этом устройстве").check();
  await name.fill("Алексей");
  await hosted.getByLabel("Сеанс").selectOption("option_1");
  await expect(hosted.getByText(/^Сохранено на этом устройстве/)).toBeVisible();
  await hosted.route(
    submitRoute,
    async (route) => {
      const body = route.request().postDataJSON();
      await route.continue({
        postData: JSON.stringify({
          ...body,
          values: { ...body.values, name: "А" },
        }),
      });
    },
    { times: 1 },
  );
  const rejected = hosted.waitForResponse((response) =>
    response.url().endsWith(`${apiPath}/submit`),
  );
  await hosted.getByRole("button", { name: "Submit", exact: true }).click();
  const failure = await rejected;
  expect(failure.status()).toBe(422);
  expect(await failure.json()).toMatchObject({
    error: {
      message: "One or more fields are invalid",
      fieldErrors: { name: ["Must contain at least 3 characters"] },
      fieldIssues: { name: [{ code: "MIN_LENGTH", params: { limit: 3 } }] },
    },
  });
  await expect(name).toHaveAccessibleDescription(
    `${hint} Минимальное число символов: 3`,
  );
  await expect(name).toHaveValue("Алексей");

  await hosted.reload();
  await expect(name).toHaveValue("");
  await hosted.getByRole("button", { name: "Восстановить черновик" }).click();
  await expect(name).toHaveValue("Алексей");
  await expect(hosted.getByLabel("Сеанс")).toHaveValue("option_1");
  let originalKey: string | undefined;
  let originalVersion: string | undefined;
  await hosted.route(
    submitRoute,
    async (route) => {
      originalKey = route.request().headers()["idempotency-key"];
      originalVersion = route.request().postDataJSON().versionId;
      const accepted = await route.fetch();
      expect(accepted.status()).toBe(201);
      await route.abort("failed");
    },
    { times: 1 },
  );
  await hosted.getByRole("button", { name: "Submit", exact: true }).click();
  const retry = hosted.getByRole("button", {
    name: "Повторить отправку прежних ответов",
  });
  await expect(retry).toBeVisible();
  await expect(
    hosted.getByText("Не удалось отправить ответ. Попробуйте ещё раз."),
  ).toBeVisible();

  await page.getByRole("button", { name: "Export", exact: true }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download saved draft" }).click();
  const raw = await readFile(await (await download).path(), "utf8");
  expect(JSON.parse(raw).form.fields[1]).toMatchObject({ allowPrefill: true });
  expect(JSON.parse(raw).form.settings).toMatchObject({
    language: "ru",
    successMessage: completion,
  });

  await language.selectOption({ label: "English" });
  await publishFromEditor(page);
  const latest = await context.newPage();
  await latest.goto(path);
  await expect(latest.locator("form")).toHaveAttribute("lang", "en");
  await expect(
    latest.getByLabel("Сеанс").locator('option[value=""]'),
  ).toHaveText("Select an option");
  await expect(
    latest.getByText(/Saved answers exist for a different published version/),
  ).toBeVisible();
  await expect(latest.getByLabel("Ваше имя")).toHaveValue("");
  await expect(
    latest.getByRole("button", { name: "Resume", exact: true }),
  ).toHaveCount(0);
  await expect(hosted.locator("form")).toHaveAttribute("lang", "ru");
  const replayed = hosted.waitForResponse((response) =>
    response.url().endsWith(`${apiPath}/submit`),
  );
  await retry.click();
  const replay = await replayed;
  expect(replay.status()).toBe(200);
  expect(await replay.json()).toMatchObject({ data: { duplicate: true } });
  expect(replay.request().headers()["idempotency-key"]).toBe(originalKey);
  expect(replay.request().postDataJSON().versionId).toBe(originalVersion);
  await expect(hosted.getByText(completion)).toBeVisible();

  await openForms(page);
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await selectTemplate(page, raw);
  await page.getByRole("button", { name: "Create draft" }).click();
  await expect(language).toHaveValue("ru");
  await expect(page.getByLabel("Allow prefilling from a link")).toBeChecked();
  const imported = await publishFromEditor(page);
  expect(imported).not.toBe(path);
  await hosted.goto(`${imported}?prefill=slot%3Aoption_1`);
  await expect(hosted.getByLabel("Сеанс")).toHaveValue("option_1");
  await expect(
    hosted.getByLabel("Сеанс").locator('option[value=""]'),
  ).toHaveText("Выберите вариант");

  await page.getByLabel("Pause responses").check();
  await saveIntakeSettings(page);
  await name.fill("Борис");
  const closedReply = hosted.waitForResponse((response) =>
    response.url().endsWith(`${imported.replace("/f/", "/api/forms/")}/submit`),
  );
  await hosted.getByRole("button", { name: "Submit", exact: true }).click();
  const closedResponse = await closedReply;
  expect(closedResponse.status()).toBe(409);
  expect(await closedResponse.json()).toMatchObject({
    error: {
      code: "CONFLICT",
      message: "This form is no longer accepting responses.",
      closedIntake: { customMessage: null },
    },
  });
  const closed = "Эта форма больше не принимает ответы.";
  await expect(hosted.getByText(closed)).toBeVisible();
  await hosted.reload();
  await expect(hosted.getByRole("main")).toHaveAttribute("lang", "ru");
  await expect(hosted.getByText(closed)).toBeVisible();
  const closedFrame = await openEmbeddedForm(embedPage, imported);
  await expect(closedFrame.getByText(closed)).toBeVisible();

  const customClosed = "This form is no longer accepting responses.";
  await page.getByLabel("Closed intake message").fill(customClosed);
  await saveIntakeSettings(page);
  await hosted.reload();
  await expect(hosted.getByText(customClosed)).toBeVisible();
});

test("rejects an unsupported template language and publishes older templates in English", async ({
  page,
}) => {
  const template = createFormTemplate({
    ...defaultFormSchema(),
    title: "Legacy language fixture",
    fields: [
      {
        type: "select",
        id: crypto.randomUUID(),
        key: "choice",
        label: "Choice",
        required: true,
        width: "full",
        options: [{ label: "Option", value: "option" }],
      },
    ],
  });
  const { language: _language, ...settings } = template.form.settings;
  await openForms(page);
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await selectTemplate(
    page,
    JSON.stringify({
      ...template,
      form: { ...template.form, settings: { ...settings, language: "it" } },
    }),
  );
  await expect(page.getByRole("alert")).toContainText("form.settings.language");
  await expect(
    page.getByRole("button", { name: "Create draft" }),
  ).toBeDisabled();
  await selectTemplate(
    page,
    JSON.stringify({ ...template, form: { ...template.form, settings } }),
  );
  await page.getByRole("button", { name: "Create draft" }).click();
  await expect(page.getByLabel("Form language")).toHaveValue("en");
  await expect(
    page.getByLabel("Allow prefilling from a link"),
  ).not.toBeChecked();
  const path = await publishFromEditor(page);
  await expect(
    page.getByRole("heading", { name: "Prefilled links" }),
  ).toHaveCount(0);
  await page.goto(`${path}?prefill=choice%3Aoption`);
  await expect(page.locator("form")).toHaveAttribute("lang", "en");
  await expect(page.getByLabel("Choice")).toHaveValue("");
  await expect(
    page.getByLabel("Choice").locator('option[value=""]'),
  ).toHaveText("Select an option");
});

test("publishes a scheduled form and opens the same hosted page and iframe at its deadline", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  await context.addCookies([
    {
      domain: "localhost",
      httpOnly: true,
      name: "next-auth.session-token",
      path: "/",
      sameSite: "Lax",
      secure: false,
      value: sessionToken,
    },
  ]);
  const name = "Inscription à l’atelier";
  const admin = `/api/admin/workspaces/${workspaceSlug}/forms`;
  const headers = { origin: "http://localhost:3000" };
  const create = await page.request.post(admin, { headers, data: { name } });
  expect(create.status()).toBe(201);
  const { data: form } = (await create.json()) as {
    data: { id: string; slug: string; updatedAt: string };
  };
  const sessionReady = page.waitForResponse((response) =>
    response.url().endsWith("/api/auth/session"),
  );
  await page.goto(`/app/${workspaceSlug}/forms/${form.id}`);
  await expect(page.getByLabel("Opening time (UTC)")).toBeVisible();
  await sessionReady;
  const schema = { ...defaultFormSchema(), title: name };
  schema.settings = {
    ...schema.settings,
    language: "fr",
    submitLabel: "Envoyer",
    successTitle: "Réponse reçue",
  };
  schema.fields = [
    {
      id: crypto.randomUUID(),
      key: "name",
      label: "Nom",
      required: true,
      type: "shortText",
      width: "full",
    },
  ];

  const dbClock = await pool.query<{ epoch_ms: string }>(
    "select extract(epoch from clock_timestamp()) * 1000 as epoch_ms",
  );
  const opensAt = new Date(
    Math.ceil((Number(dbClock.rows[0]?.epoch_ms) + 24_000) / 1000) * 1000 + 125,
  );
  await page
    .getByLabel("Opening time (UTC)")
    .fill(opensAt.toISOString().slice(0, -1));
  const saved = await saveIntakeSettings(page);
  expect(await saved.json()).toMatchObject({
    data: { opensAt: opensAt.toISOString() },
  });
  const publish = await page.request.post(`${admin}/${form.id}/publish`, {
    headers,
    data: { schema, expectedRevision: form.updatedAt },
  });
  expect(publish.status()).toBe(201);
  const { data: version } = (await publish.json()) as { data: { id: string } };
  const publicUrl = `/f/${form.slug}`;
  const embedPage = await context.newPage();
  const [, frame] = await Promise.all([
    page.goto(publicUrl),
    openEmbeddedForm(embedPage, publicUrl),
  ]);
  for (const surface of [page, frame]) {
    await expect(
      surface.getByText(/^Vous pourrez répondre.*,125 UTC\.$/),
    ).toBeVisible();
    await expect(surface.getByRole("button", { name: "Envoyer" })).toBeHidden();
  }
  const early = await page.request.post(`/api/forms/${form.slug}/submit`, {
    headers: { "Idempotency-Key": "scheduled-early" },
    data: { versionId: version.id, values: { name: "Ada" } },
  });
  expect(early.status()).toBe(409);
  expect(await early.json()).toMatchObject({
    error: { closedIntake: { opensAt: opensAt.toISOString() } },
  });

  await expect
    .poll(
      async () => {
        const result = await pool.query<{ opened: boolean }>(
          "select clock_timestamp() >= $1::timestamptz as opened",
          [opensAt.toISOString()],
        );
        return result.rows[0]?.opened;
      },
      { timeout: 32_000 },
    )
    .toBe(true);
  const embeddedForm = embedPage
    .frames()
    .find((child) => child.url().endsWith(`${publicUrl}?embed=1`));
  if (!embeddedForm) throw new Error("Missing embedded form");
  await Promise.all([page.reload(), embeddedForm.goto(embeddedForm.url())]);
  await expect(page.getByRole("button", { name: "Envoyer" })).toBeVisible();
  await expect(frame.getByRole("button", { name: "Envoyer" })).toBeVisible();
  await frame.getByLabel("Nom").fill("Ada");
  const accepted = embedPage.waitForResponse((response) =>
    response.url().endsWith(`/api/forms/${form.slug}/submit`),
  );
  await frame.getByRole("button", { name: "Envoyer" }).click();
  expect((await accepted).status()).toBe(201);
  await expect(
    frame.getByRole("heading", { name: "Réponse reçue" }),
  ).toBeVisible();
  const published = await page.request.get(`/api/forms/${form.slug}`);
  expect(await published.json()).toMatchObject({
    data: { versionId: version.id, intake: { closed: false } },
  });
});
