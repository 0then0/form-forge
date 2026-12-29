# Using Form Forge

[Project overview](../README.md) · [Documentation](../README.md#documentation)

This guide covers the administration interface: building and publishing forms,
controlling intake, managing responses and sharing a workspace.

## Forms and fields

The schema editor shows a live preview and uses the same validation as the
public form. Supported field types are short text, long text, email, number,
select, checkbox and date. Fields can be shown or hidden based on earlier
answers. Checkbox fields can include agreement links, each with its own link
text and an HTTP or HTTPS URL.

You edit a draft and publish it as an immutable version. You can compare
published versions and restore any of them into a new draft. Existing responses
always keep a reference to the version they were submitted against.

The interface supports system, light and dark themes. Choose an interface
language on the home page. The browser remembers the choice, and uses its
preferred supported language on the first visit.

### Form language

Choose **Form language** in the editor and publish the draft. English, Russian,
Spanish, German, French, Japanese and Brazilian Portuguese are available. This
setting controls the default select prompt, scheduling and submission messages,
validation, and save, resume and retry controls on the public page and in the
iframe. Definitions without a language use English. An open form keeps the
language of the version the visitor started filling in.

Questions, hints, option labels, button labels and completion text are shown as
saved. The editor starts with **Submit**, **Thank you** and an English success
message as editable form text. Replace these values in the editor when you want
different wording.

### Confirmation button

Choose **Add next action** under the success message to offer a next step, such
as booking an interview. Enter a button label and a full HTTPS URL without a
username or password, then publish the form. Choose **Remove next action** to
remove it from the next version.

After Form Forge accepts a response, the confirmation shows the button from the
version that the visitor opened. Clicking it opens the saved address in a new tab
without sending the referring page.

### Prefilled links

Use prefilled links to share one registration form for several meetings. In
the editor, select **Allow prefilling from a link** on a select field and publish
the form. The field must be visible when the form opens with no answers.

In **Prefilled links**, choose an option, then select **Copy link**. If several
fields allow prefilling, choose the field first. The choices come from the
published version, even while you edit or save a different draft. Create one
link per meeting. The option value is visible in the URL, so use public values
such as meeting names or codes. Respondents can change the answer before
submitting.

A new visit uses the current published version. If the field key changes,
prefilling is disabled, or the option value is removed, the old link opens the
form with an empty selection. If a respondent chooses **Resume**, their saved
answers replace the initial selection, including an empty saved selection.

To construct a link, set one `prefill` query parameter to the field key, a
colon, and the saved option value. For example,
`/f/registration?prefill=meeting%3Aworkshop` selects the option with value
`workshop` in the field with key `meeting`. Use `URLSearchParams` to encode the
parameter, including Unicode and characters such as `+`, `&` and `#`. The first
colon separates the key from the value. The decoded key and value can be up to
64 and 120 UTF-16 code units respectively. Duplicate or invalid parameters are
ignored. For iframe links, add `embed=1` as a separate parameter.

## Form templates

A form template is a JSON file that carries a form definition to another
workspace or another Form Forge installation.

To export, open the form and choose **Export → Download saved draft**. The file
contains the current saved draft, not the published version. If the editor has
unsaved changes, **Export** asks you to save them first. If another session saved
the draft after you opened it, reload the editor before exporting.

The file contains a format identifier, a format version and the form definition:
title, description, fields in their order, select options in their order, field
identifiers and keys, webhook keys, validation, conditional visibility, layout,
prefill permission, form language, submit label, success text and the optional
confirmation button. Older templates without a language import in English.
Prefill permission is off in templates that omit it. `formatVersion` describes
the file and `form.schemaVersion` describes the definition. The installation
must support both versions to import the file. A template never contains responses,
respondent drafts, users, roles, intake and privacy settings, publication
history, webhook endpoints or secrets.

To import, open **Forms** in the target workspace and choose **Import**. Select a
template file to see a summary of its definition, then choose **Create draft**.
Choosing another file shows a new summary that you confirm again. Importing
requires the editor or owner role, like creating a form.

Each import creates a separate unpublished draft with its own address and the
default intake settings for new forms. Importing the same file again creates
another draft, and a form with the same name can exist alongside it; existing
forms are never changed. Publish the draft when it is ready: the publish checks,
such as requiring at least one field, apply at that point. The server rejects
files larger than 16 MB, files that are not valid JSON, unsupported versions and
definitions that fail the draft checks, for example conditional visibility that
refers to a missing or later field. A rejected file creates nothing.

## Saving unfinished answers on a device

Visitors to a hosted or embedded form can enable **Save answers on this device**.
Saving is voluntary and off by default. Enabling it saves the current partial
answers, including incomplete fields; it does not submit them. Wait for the
**Saved on this device at** confirmation before leaving. Changes are saved after
a short delay, so the last characters can be lost if the browser crashes before
the write finishes.

On a later visit, the form shows the saved date and asks the visitor to choose
**Resume** or **Discard** before applying any answers. Resume keeps saving active.
Discard or a confirmed successful submission removes that form version's local
answers and retry state. Disabling saving removes its persistent local copy;
an unresolved attempt remains available in the current page, with its key and
payload digest kept in the tab's session state for safe retries. A storage error
is shown on the form; ordinary filling and submission remain available.

Each save belongs to one deployment origin, form and exact immutable published
version. A new published version does not import answers from an older version;
the visitor can delete the incompatible save. Hidden conditional answers are
removed according to the form's existing visibility rules. Local saving does
not reopen paused, closed, full or archived forms.

If another tab changes the same save, automatic saving pauses and the visitor
must choose which answers to keep. Changes are never automatically merged.
Discard or successful submission in another tab invalidates the local save.
Browser storage does not provide strict transactions between tabs.

Before submitting, the form fixes the application payload and idempotency key
for that attempt. If the server may have accepted the response but its reply was
lost, **Retry original attempt** repeats those values and that key. Editing
answers cannot silently change the original attempt. **Start a new attempt**
requires confirmation because the earlier response may already exist. Persistent
retry recovery is available only when saving was enabled and the attempt was
successfully written to browser storage.

The existing tab-scoped submission key remains in `sessionStorage`, together
with a SHA-256 digest that prevents changed answers from reusing that key.
This session state contains no answers. Without local-saving consent, answers
and the complete retry payload stay in memory and cannot be recovered after
closing the tab. An older session key without a payload binding requires an
explicit new-attempt confirmation.

## Sign-in methods and account linking

GitHub sign-in is required. Google and GitLab are optional: enable each by
setting both `AUTH_<PROVIDER>_ID` and `AUTH_<PROVIDER>_SECRET`, with `GOOGLE` or
`GITLAB` as the provider name. Methods that are not configured are shown as
unavailable on the sign-in page. Register these callback paths under your
`NEXTAUTH_URL` origin:

- `/api/auth/callback/github`
- `/api/auth/callback/google`
- `/api/auth/callback/gitlab`

To add another sign-in method to your account, open **Account** from the header
and choose **Link**. The new provider account is attached to your current user,
which keeps the same user ID and workspace memberships.

Accounts are never merged automatically by email address. If an email address is
already registered, sign in with the original method first and link the other
method from **Account**. A provider identity that is already attached to another
user cannot be moved by linking. Linking does not change the account's original
profile or email address.

## Archived forms

Archived forms are listed under **Forms → Archived**. Open one to review its
saved draft, field names and published version history in read-only mode.
Restoring a form that was published before makes its public URL available again.

Workspace owners can permanently delete an archived form after typing its name.
This removes its versions, responses, webhook endpoints, delivery history and
queued outbox events. Audit logs and consumed daily quota remain. Background
processing and in-progress webhook deliveries for the form must finish first.

## Intake controls

Open **Intake and privacy** in the form editor to:

- pause or resume the form;
- schedule opening and closing times in UTC;
- set **Maximum places** for the whole form;
- limit places for each option of one published dropdown;
- customize the message shown when the form is closed.

Leave a time or the maximum empty to omit that limit. The opening time must be
earlier than the closing time when both are set. You can publish and share the
form before intake opens. The public page and iframe show the scheduled time
in UTC. Visitors can refresh the same page to answer once intake opens.

These settings take effect immediately for every published version, including
pages that visitors already have open. A manual pause or exhausted limit takes
priority over scheduling. Archiving a form also takes it offline.

Leave **Closed intake message** empty to use the default message in the
visitor's published version language. New forms start with this default.
Existing forms retain their saved message. Clear the field and save the intake
settings to switch to the localized default.

The database clock determines admission for each new response. Intake includes
the opening instant and excludes the closing instant. To resume after the
closing time, clear it or set a later time. If the form is full, raise the
maximum or [cancel a registration](#cancelling-a-registration).

The editor shows both places taken and responses accepted over the form’s
lifetime. Only places taken count toward the maximum. A transaction locks the
form so two visitors cannot take the same last place. Retrying a successful
submission with the same idempotency key returns the existing response and
does not take another place or consume quota. Deleting a response does not
free a place, lower the accepted count or return quota.

### Places per option

For two shifts with 15 places each, publish a dropdown called **Shift** with
**Morning** and **Evening** options. To avoid receiving answers during setup,
pause responses before publishing. In **Intake and privacy**, choose **Shift**
under **Limit places by option**, enter `15` for each option and save. Resume
responses when ready. Refresh the editor to see the places taken per option.
The form-wide maximum still applies, even if a shift has free places.

Choose the field **before the first accepted response**. After that, you cannot
start tracking or switch fields, even if every registration was cancelled
or every response was deleted. Deleted answers cannot be reconstructed.
Leave a limit blank for unlimited places.
Tracking continues while the limit is off. Deleting a response or
turning the limit back on never frees a place.

All published versions share the counts. Keep the field key and option
`value` unchanged when renaming labels. Use a nonblank value for each option
you want to limit. New values start without a limit.
A response uses no option place if the dropdown is absent, hidden by a rule
or left unanswered. It still counts toward the form-wide maximum.

The public page and iframe mark full options and disable them. If the last
morning place goes to someone else while the form is open, the visitor can
choose evening and submit again with their other answers intact.

## Privacy and source metadata

Each form controls whether it collects source metadata: a visitor ID, the
referrer, UTM parameters and the user agent. Collection is off by default for new
forms. When it is off, the hosted form does not create a persistent visitor ID or
send this context, and the server does not store it even if an API client sends
it. Turning collection off does not erase metadata saved earlier.

Unfinished answers are stored only in the visitor's browser after opt-in, never
as partial responses on the server. Local saves expire after seven days. Each
record is limited to 256 KiB, with at most ten Form Forge draft records per
browser storage area; cleanup touches only Form Forge's own draft keys. The
record includes the form and version identity, timestamps, expiry, answers,
revision, writer identity and any frozen submission attempt needed for retry.
The normal submit workflow is the only path that sends these answers to the
server.

Browser storage is not encrypted by Form Forge and can be read by scripts on
the same origin or other people using that browser profile. Clearing browser
data, private browsing, storage restrictions or eviction can remove saves. An
embedded form uses the browser's storage area for its own origin; browsers may
partition or block it on other sites, so a save in an embed may not be visible
on the hosted page. A storage error never means a draft or retry was safely
saved. Local saving provides no account, cross-device sync or transfer link.

## Responses

The **Submissions** page lists responses one page at a time. Use **Previous
page** and **Next page** to move through the results. You can filter by form,
delivery status, date, processing status (new or processed) and answer text. The
date range uses UTC with an inclusive start and exclusive end.

Answer search is case-insensitive, accepts 2 to 100 characters and matches whole
words in answer values, including numbers and booleans, but not field keys. It
supports PostgreSQL web-search syntax such as quoted phrases and `-word`, and
uses a PostgreSQL GIN index; no separate search service is required.

You can choose which columns to display, including up to 20 answer fields. The
form name always stays visible.

Editors and owners can mark a response as new or processed. This status is
independent of delivery status and never changes the submitted values or the
version the response belongs to.

To mark several responses as processed, select rows from one form on the
current page, then click **Mark as processed**. The button shows how many
responses are selected. **Select this page** is available when all displayed
rows belong to one form. Changing the form, filters or page clears the
selection.

With the **New** filter active, marked responses disappear from the list. If
any selected response is no longer available, Form Forge cancels the entire
batch and refreshes the list so you can review your selection.

### Print a response

Open an individual response in **Submissions** and choose **Print / Save as
PDF**. To keep a PDF, select your browser's PDF destination. The document
includes the answers in their published question order, the published version,
the submission time in UTC and the submission ID.

### CSV export

Both CSV commands include all responses that match the applied filters across
all pages, up to 10,000 responses. Selecting rows does not limit the export.
Form Forge escapes values that a spreadsheet could interpret as formulas.

To share a volunteer roster, select one form, apply the processing status
filter and open **Displayed columns**. Select the name and shift fields, leave
phone and comment unchecked, and hide **Values** and any other columns you
don't need. Choose **Export visible columns**. The file follows the table's
column order and omits the row selection controls.

You can select up to 20 answer fields from loaded pages. Changing the form
filter clears the answer column selection. If an earlier version had no shift
field, its shift cells are blank. If you keep **Values** visible, its CSV
preview includes only the first two selected answers present in each response.

The CSV uses field keys as headers. If a key matches a visible system header,
the answer header keeps the `value:` prefix. For example, `form` is the form
name and `value:form` is the answer to the field with the key `form`.

**Export CSV** always includes all answer fields in the filtered results, even
hidden ones, up to 500 distinct keys. Its columns are `submission_id`, `form`,
`version`, `received_at`, `delivery_status`, one column per answer field, and
`processing_status`.

The export captures the matching responses when it starts, so new responses and
later status changes do not change an export in progress. If a selected response
is deleted before the export reads it, the export fails instead of silently
omitting it.

### Cancelling a registration

Owners and editors can open one response in **Submissions** and choose
**Cancel registration**. Check the original option and the change in total
places taken, then choose **Confirm cancellation**. The action is final.
The list marks the registration as cancelled. Open the response to see who
cancelled it and when. **New** and **Processed** still work independently.

Cancelling a morning registration frees one morning place and one place in
the form total. The original field key and option value identify the place,
even if the label changed, the option was removed or its limit was disabled.
If the field was absent, hidden or unanswered, only the form total changes.
Refresh the public page or iframe to see availability. The schedule, manual
pause and other limits still apply.

To sync an external participant list, open the form's **Webhooks** page as
an owner. Select **Send registration cancellations** on the desired endpoint
and click **Save**. This option is off by default. It applies only to future
cancellations. All active endpoints still receive new responses.

Open **Delivery history** on the response to check `submission.created` and
`submission.cancelled` separately. If the daily delivery quota runs out, the
place is still released. Retry the failed cancellation after 00:00 UTC.
Wait for delivery before deleting the response, which removes queued work.
See [Webhooks](webhooks.md) for a receiver that handles out-of-order events.

Cancellation keeps the answers, delivery history and queued work. It does
not refund daily quota. CSV exports still include the
response with the same columns. Deleting a response never frees a place.
If you need to do both, cancel first. The audit log keeps the cancellation
after deletion.

### Deleting a response

Workspace owners can delete a single response from its detail page after typing
its full ID. Deletion removes the answers, metadata, deliveries, delivery
attempts, events and queued outbox work for that response. The form's webhook
endpoints are kept. If a worker is processing the response at that moment, the
request returns `409` and can be retried shortly; a failed deletion changes
nothing.

The audit log records who deleted which response and when, but not its answers.

For 30 days after deletion, Form Forge keeps the form ID and a keyed hash of the
response's idempotency key. A client that replays the same key during this period
receives `409` instead of recreating the response. The marker contains no answers,
original key or visitor identity. After 30 days, the same key creates a new
response, so API clients must stop retrying after a deletion conflict. Keep
`FINGERPRINT_SECRET` stable: rotating it invalidates these markers and the
abuse-protection identities.

Deletion applies to the live database only. Remove copies in backups and in
systems that already received the data through webhooks separately. Form Forge
does not delete responses or audit records automatically.

## Workspace access

- **Owner:** all actions, including deleting responses and managing webhook
  endpoints and members.
- **Editor:** edit, publish and import forms, change intake and privacy
  settings, restore drafts, view and export responses, cancel registrations,
  mark responses new or processed, and retry failed deliveries.
- **Viewer:** read-only access to forms, versions, responses and deliveries,
  including CSV export and form template export.

The server checks workspace membership and role for every administrative action.
Your first sign-in creates a personal workspace. To add a member by email, that
person must sign in to Form Forge once first; email invitations are not
available.
