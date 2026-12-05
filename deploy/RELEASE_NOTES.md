# 0.10.0

Form editors can add a confirmation button with a label and a fixed HTTPS
address. The button appears after an accepted response on the hosted form and
in its iframe. Each published version keeps its own button, and templates
carry the setting.

## Upgrade from 0.9.0

Back up the database and application keys. Follow the
[installation guide](README.md) to update the source and rebuild the images.
This release adds no migrations or environment variables. Installations
upgrading from an earlier version must apply all pending migrations before
starting the updated application.

Keep the 0.10.0 application running for any forms with a saved confirmation
button. The 0.9.0 schema rejects definitions containing that setting.

## Verification

Follow the [verification guide](VERIFICATION.md) after upgrading. The release
includes a source archive with provenance and SHA-256 checksums.
