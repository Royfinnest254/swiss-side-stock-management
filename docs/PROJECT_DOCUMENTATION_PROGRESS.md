# Project documentation progress

## Objective

Build a maintainable, beginner-friendly technical knowledge base grounded in the implementation and Git history. This tracker records actual progress; it does not claim that the whole repository has been audited.

## Current phase

**Phase 1 — Discovery and inventory (in progress).** The tracked source tree, package manifests, high-level runtime wiring, primary auth flow, migrations, deployment workflow, and existing documentation have received an initial review. Phase 2 has started with four evidence-qualified architecture records. Detailed behavior in every route, page, report, integration, and data table has not yet been documented.

## Completed in this phase

- Created a documentation index at [`docs/README.md`](README.md).
- Mapped the main directories and frontend/backend module pairs in [`03-codebase-reference/repository-map.md`](03-codebase-reference/repository-map.md).
- Recorded the languages, package versions, and verified library uses in [`03-codebase-reference/technology-stack.md`](03-codebase-reference/technology-stack.md).
- Created an initial coverage register in [`03-codebase-reference/documentation-coverage.md`](03-codebase-reference/documentation-coverage.md).
- Added initial architecture records that explicitly distinguish current implementation from unverified historical rationale.
- Added first-pass database/migration notes, report/PDF/email process tracing, and security observations.
- Added a changelog with a small historical reconstruction explicitly labeled as incomplete and source-derived.
- Indexed literal API route paths and documented the Dashboard data/search flow and its current gaps.
- Documented the current authentication/account lifecycle and recorded security assumptions and open verification items.
- Added deployment/maintenance guides, a project-specific beginner learning path and glossary, contributor guidance, and a PR review checklist.
- Added a source-traced Needs and reorder-draft guide covering the exact candidate rules, refresh effects, retained manual decisions, filters, PDF/WhatsApp, and purchase flow.
- Added a small dependency-free local Markdown-link checker and a GitHub Actions workflow to run it for documentation changes.
- Added a documentation-only pointer from the root README to the knowledge-base index.
- Created this progress tracker for later sessions.
- Kept changes documentation-only and on a separate local branch, `docs/technical-knowledge-base`.

## Security and operational finding

`backend/scripts/backup.sh` contains hard-coded fallback database credentials. They are intentionally not reproduced here. Treat them as exposed: rotate the affected database credential, replace the script's defaults with environment-only configuration, and review repository history and access. This documentation task has not modified the script or verified whether the credentials are still valid.

The detailed report-email branch appears to call `sendDetailedReportWithAttachment` without importing it in `backend/src/routes/reports.js`. This likely causes a runtime failure on that branch. It was documented and not changed in this documentation-only phase.

Dashboard search includes General Supplies, but its result click handler derives `/general supplies` from the display label while the registered route is `/general-supplies`. Several dashboard metrics and recent/low-stock queries also omit General Supplies. These source findings were documented and not changed in this documentation-only phase.

## Remaining work

### Phase 1 — Discovery

- Complete a dependency-aware review of every frontend page/shared component, backend route, utility, service, migration, script, workflow, and configuration file. Current review is inventory-level, not line-by-line.
- Build a reliable route inventory, including request/response shapes and authentication/role requirements.
- Map actual SQL tables, columns, indexes, relationships, and migration history; no complete initial schema is checked in.
- Inventory email and PDF call sites, uploaded files, and deployment/runtime assumptions.
- Record uninspected generated bundles and external hosting/database state.

### Phase 2 — Architecture and decisions

- Verify system, module, database, authentication, reporting, and deployment diagrams against implementation.
- Expand or revise ADRs when additional evidence is found; do not invent original rationale.
- Trace architectural changes with Git history and mark reconstructed history as such.

### Phase 3 — Detailed documentation

- Add module guides with business rules, control flow, data movement, dependencies, error cases, security, testing guidance, limitations, and plain-language explanations.
- Document APIs endpoint by endpoint.
- Explain database migration behavior, report generation, email sending, file handling, and integrations from trigger through output.

### Phase 4 — Comments and cleanup review

- Review important code comments for accuracy.
- Investigate possible dead/duplicate files and dependencies. Do not remove any candidate without evidence and a separate reviewable change.

### Phase 5 — Learning resources

- Add a codebase-based beginner learning path and exercises.
- Improve the glossary with terms actually used by this app.

### Phase 6 — Long-term maintenance

- Changelog, contribution guidance, and PR checklist now exist; historical records remain explicitly partial.
- A local Markdown target checker and GitHub Actions job exist. Anchor verification and full Markdown style linting are not implemented.
- Evaluate whether the checker causes any false positives and whether broader Markdown linting is useful.

### Phase 7 — Verification

- Verify source references, links, diagrams, environment-variable names, and commands.
- Execute appropriate repository checks and accurately record outcomes.
- Review the coverage matrix and list remaining human-confirmation gaps before claiming completion.

### Latest verification snapshot

- Local Markdown target checker: passed before the latest Needs guide; rerun after this update.
- `git diff --check`: no whitespace errors; Git reports CRLF conversion warnings for some edited Markdown files.
- `npm run lint --prefix frontend`: could not run because the `eslint` executable was not found in this checkout.
- Database integrity checks and application behavior tests were not run; no `backend/.env` establishes a safe database target, and this documentation pass avoids production data.
- GitHub Actions has not been observed on a remote run. No documentation changes have been committed or pushed.

## Unresolved questions

- What is the authoritative production schema and how can a safe schema-only snapshot be obtained?
- Are all placeholder environment names in the checked-in examples complete and current for production?
- Does hosting install backend dependencies from `backend/package.json`, and what Passenger/Node settings are active?
- Which historical design decisions can be corroborated from client requirements, PR discussions, or external issue history?
- Are checked-in `backend/public/assets/` bundles deployment artifacts only, and what is the release policy for them?

## Next recommended action

Continue Phase 1 by tracing each backend route group and matching it to frontend pages, then document the authenticated API contract and business behavior module by module. After that, inspect migration SQL carefully to build a verified table-level catalog without presenting it as a complete schema. Separately, the repository owner should rotate the exposed DB credential before the backup helper is used again.\n