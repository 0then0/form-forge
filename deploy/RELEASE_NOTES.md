# 0.12.0

Set place limits for individual options of one published dropdown. Choose the
field before the first response. Counts are shared across versions by field
key and option value, even after a label changes. Clearing a limit keeps
counting places. Deleting a response does not return a place.

Public pages and embeds disable full options. If the last place is taken
during submission, visitors can change their choice and keep their other
answers. API clients can handle HTTP `409 OPTION_FULL` using
`error.fullOptions.fieldKey` and `error.fullOptions.values`.

## Upgrade from 0.11.0

Back up the database, scheduler state and application keys. Stop writes and
workers. Follow the [installation guide](README.md) to apply migration
`0009_option_seats` before starting the updated application. It adds the nullable
`forms.option_seats` JSONB column. Existing forms keep their current intake
settings. No new environment variables are required.

Before rolling back to 0.11.0, pause forms with option tracking and keep them
paused until you upgrade again. Older versions ignore option limits and cannot
count new selections, so accepting responses during rollback would leave gaps.
Keep the added column and migration history intact.

## Verification

Follow the [verification guide](VERIFICATION.md) after upgrading. The release
includes a source archive with provenance and SHA-256 checksums.
