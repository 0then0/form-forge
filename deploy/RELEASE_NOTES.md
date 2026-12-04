# 0.9.0

Organizers can publish and share a form before intake opens. The hosted form
and its embed show the opening time in UTC in the published form's language.
The release also refreshes the homepage and adds Russian, Spanish, German,
French, Japanese and Brazilian Portuguese across the interface.

## Upgrade from 0.8.0

Back up the database and application keys. Follow the
[installation guide](README.md) to update the source and rebuild the images.
Apply migration `0008_scheduled_intake` before starting the updated web
application. It adds a nullable opening time and an intake window constraint.
Existing forms retain their intake behavior. No new environment variables
are required.

For an application rollback, rebuild from the 0.8.0 source and keep the
applied migration. The old application does not enforce scheduled opening,
so pause affected forms before rolling back if their opening time is in the
future.

## Verification

Follow the [verification guide](VERIFICATION.md) after upgrading. The release
includes a source archive with provenance and SHA-256 checksums.
