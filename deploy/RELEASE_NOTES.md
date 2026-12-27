# 0.13.0

Owners and editors can cancel a registration from its submission page.
Confirmation shows the original option and the change in occupied places.
The list marks cancelled registrations. The detail shows who cancelled and
when. Cancellation preserves answers, processing status, webhook history and
daily quota usage. Deleting a response still releases no places.

## Upgrade from 0.12.0

Back up the database, scheduler state and application keys. Stop writes and
workers. Follow the [installation guide](README.md) to apply migration
`0010_registration_cancellation` before starting the updated application.
It initializes occupied places from saved form and option counts, including
previously deleted responses. No new environment variables are required.

Keep older writers offline after migration. They cannot maintain occupancy
and would ignore cancellations. If you need to roll back, keep intake paused
until you can run a compatible version or restore a consistent backup.
Preserve migration history.

## Verification

Follow the [verification guide](VERIFICATION.md) after upgrading. The release
includes a source archive with provenance and SHA-256 checksums.
