# Changelog

All notable user-visible changes are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions match
[GitHub releases](https://github.com/0then0/form-forge/releases), where each
release also includes detailed upgrade instructions.

## [Unreleased]

## [0.14.0] - 2026-12-29

### Added

- Owners can enable signed `submission.cancelled` webhooks per endpoint.
  Delivery history identifies each event and attempt. Cancellation releases
  the place even when delivery fails or the daily webhook quota is exhausted.
  Migration `0011_cancellation_webhooks` preserves previous deliveries as
  `submission.created` and leaves cancellation notifications off by default.

### Changed

- Updated Next.js, React types, Sentry, Radix UI, TanStack and Vite.

## [0.13.0] - 2026-12-27

### Added

- Owners and editors can cancel one registration from its submission page.
  Cancellation frees the form place and any selected option place across
  published versions. The response, processing status and delivery history
  stay available. The list marks cancelled registrations.

## [0.12.0] - 2026-12-26

### Added

- Set separate place limits for the options of one published dropdown before
  the first response. Counts span all versions. Visitors can choose another
  option if the last place is taken while they fill out the form.

## [0.11.0] - 2026-12-25

### Added

- Choose **Export visible columns** on **Submissions** to download a CSV for
  one form in table order. It includes all pages that match the filters and
  leaves out hidden answers. **Export CSV** still includes all fields.

## [0.10.0] - 2026-12-05

### Added

- Add an optional HTTPS button to the confirmation shown after a response is
  accepted. Published versions and form templates keep the button settings.

## [0.9.0] - 2026-12-04

### Added

- Schedule when a published form starts accepting responses. Its public link
  and embed show the opening time in UTC until intake opens.
- Russian, Spanish, German, French, Japanese and Brazilian Portuguese in the
  application interface. Published forms support the same language choices.

### Changed

- A more compact home page with direct links to the workspace and GitHub.
- CI covers Node.js 22, 24 and 26 and PostgreSQL 15 through 19. The Node.js 26
  engine range ends at the next major version.

## [0.8.0] - 2026-12-01

### Added

- Print or save an individual response as a PDF using the title, question order
  and option labels from the published version the respondent answered.

## [0.7.0] - 2026-11-24

### Added

- Share links with a preselected option for an enabled select field in the
  published form or iframe. Respondents can change the selection, and resumed
  drafts restore their own answers. Form templates carry the field permission.

## [0.6.0] - 2026-11-23

### Added

- Choose English or Russian for each published form's system messages on the
  public page and in embeds. Form templates carry the language setting.
- Public submission errors include stable field codes and parameters for
  localization alongside the existing English validation messages.

## [0.5.0] - 2026-11-22

### Added

- Editors and owners can mark selected responses from one form on the current
  Submissions page as processed in a single action.

## [0.4.0] - 2026-11-18

### Added

- Portable form templates: export a form's saved draft as a versioned JSON file
  and import it as a new unpublished draft in another workspace or installation,
  after a preview and confirmation. Templates contain only the form definition,
  never responses, settings, members, webhooks or secrets.

### Changed

- A simpler project icon that shows a form.
- Dependencies updated, including Next.js 16.4.6.
- Clearer installation checklist and deployment documentation.

## [0.3.0] - 2026-11-13

### Added

- Visitor opt-in local saving for hosted and embedded forms, with seven-day
  expiry, exact-version Resume/Discard, visible storage errors and tab conflicts,
  and recovery of a frozen submission attempt after a lost server response.
- Manually started GitHub Actions workflows for Neon database migrations and
  Netlify production deploys.
- Contribution guide, security policy, code of conduct, issue and pull request
  templates, and a releasing guide for maintainers.

### Changed

- Docker images and the Netlify build use Node.js 24.22.0. The pinned pnpm
  version is 12.17.0.
- Dependencies updated, including Next.js 16.4.5 and the Sentry SDK.
- Documentation rewritten for new users and operators.

### Fixed

- `pnpm db:migrate` closes its connection on network errors, limits connection,
  lock and statement waits, and reports failures without printing SQL or
  credentials. It does not retry automatically and keeps the existing migration
  history.

### Security

- Removed vulnerable transitive versions of glob, minimatch and esbuild
  ([GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4),
  [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249),
  [GHSA-67mh-4wv8-2f99](https://github.com/advisories/GHSA-67mh-4wv8-2f99)).
  None of the affected code paths were reachable in production.

## [0.2.0] - 2026-10-18

### Added

- Immediate outbox dispatch after commit, retaining leases, atomic persistence
  and five-minute recovery scheduling.
- Live intake controls: pause, closing time, lifetime acceptance limit and closed
  message across all published versions.
- Optional source metadata, disabled by default for new forms; owner-confirmed
  response deletion with concurrency protection and limited idempotency markers.
- Server-side response filters, matching CSV export, selectable columns and
  independent new/processed status.
- Automatic iframe height and ready/submitted events; OpenAPI and read-only MCP.
- Dependabot configuration, monthly dependency review and focused documentation.

### Compatibility

Migration `0006_product_controls` preserves metadata collection on existing forms
and initializes acceptance counts. Deletion does not restore quota or form places.
Once the new policies are used, a code-only downgrade is unsupported. See the
[0.2.0 release notes](https://github.com/0then0/form-forge/releases/tag/v0.2.0)
for maintenance and rollback requirements.

## [0.1.0] - 2026-10-18

### Added

- First stable release with versioned schemas, hosted forms, workspace roles,
  signed webhooks, transactional outbox, retry diagnostics and recovery.
- GitHub, Google and GitLab sign-in with explicit account linking.
- Archive inspection, restoration and confirmed permanent form deletion.
- Shared validation, conditional fields, editor improvements and checkbox links.
- Source-built Docker Compose deployment and Netlify/Neon/Inngest Cloud guidance.

See the [0.1.0 release notes](https://github.com/0then0/form-forge/releases/tag/v0.1.0)
for upgrade limitations and the earlier release candidates.

[Unreleased]: https://github.com/0then0/form-forge/compare/v0.14.0...HEAD
[0.14.0]: https://github.com/0then0/form-forge/compare/v0.13.0...v0.14.0
[0.13.0]: https://github.com/0then0/form-forge/compare/v0.12.0...v0.13.0
[0.12.0]: https://github.com/0then0/form-forge/compare/v0.11.0...v0.12.0
[0.11.0]: https://github.com/0then0/form-forge/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/0then0/form-forge/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/0then0/form-forge/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/0then0/form-forge/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/0then0/form-forge/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/0then0/form-forge/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/0then0/form-forge/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/0then0/form-forge/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/0then0/form-forge/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/0then0/form-forge/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/0then0/form-forge/releases/tag/v0.1.0
