# 0.14.0

Owners can enable signed `submission.cancelled` events separately for each
webhook endpoint. Existing endpoints continue to receive creation events
only until opted in. Delivery history shows the event, attempts and quota
failures. A failed delivery does not prevent a cancellation.

Receivers should remember cancelled submission IDs even when the cancellation
arrives before creation. A replacement registration has a different ID.
See the [webhook guide](https://github.com/0then0/form-forge/blob/v0.14.0/docs/webhooks.md)
for an example. This release also updates Next.js, React types, Sentry,
Radix UI, TanStack and Vite.

## Upgrade from 0.13.0

Back up the database, scheduler state and application keys. Stop writes and
workers. Follow the [installation guide](README.md) to apply migration
`0011_cancellation_webhooks` before starting the updated application.
It preserves delivery IDs and attempts, marks existing deliveries as
`submission.created` and makes uniqueness depend on the event type as well
as the submission and endpoint. No new environment variables are required.

Keep older workers offline. They cannot distinguish cancellation deliveries
from creation deliveries. The previous unique index cannot represent both
events for one submission and endpoint. To roll back, pause intake and
restore a consistent pre-upgrade backup or deploy a compatible fix.

## Verification

Follow the [verification guide](VERIFICATION.md) after upgrading. The release
includes a source archive with provenance and SHA-256 checksums.
