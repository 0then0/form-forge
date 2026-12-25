# 0.11.0

Select one form on **Submissions** and choose **Export visible columns** to
download a CSV in table order. The export includes all pages matching the
filters and up to 20 selected answer fields. Fields missing from an older
version produce blank cells. **Export CSV** still includes all answer fields.

## Upgrade from 0.10.0

Back up the database and application keys. Follow the
[installation guide](README.md) to update the source and rebuild the images.
This release adds no migrations or environment variables. Installations
upgrading from an earlier version must apply all pending migrations before
starting the updated application.

You can roll back to 0.10.0 without a database change. Stop using saved
visible-column export URLs before rolling back. The older server ignores the
column selection and exports all matching fields.

## Verification

Follow the [verification guide](VERIFICATION.md) after upgrading. The release
includes a source archive with provenance and SHA-256 checksums.
