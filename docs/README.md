# Swiss Side technical knowledge base

This documentation describes the repository as it is implemented. It separates verified behavior from unknown historical reasoning and keeps a record of areas still awaiting inspection.

## Start here

- [Plain-language guide](guide.md) — what the product does, its languages and libraries.
- [Local development](development.md) — install, configure, and run the app.
- [Architecture overview](architecture.md) — how the browser, API, database, and deployment fit together.
- [Feature and report notes](features-and-reports.md) — inventory, reorder drafts, usage tracking, and reports.

## Codebase reference

- [Repository map](03-codebase-reference/repository-map.md) — source tree, modules, and runtime entry points.
- [Technology stack](03-codebase-reference/technology-stack.md) — languages, libraries, and their verified uses.
- [Initial documentation coverage](03-codebase-reference/documentation-coverage.md) — what has been inspected and what remains.
- [API route inventory](02-architecture/api-route-inventory.md) — collected route paths; request and response contracts still need detailed review.
- [Dashboard module](04-modules/dashboard.md) — overview metrics, department search, data flow, and known scope gaps.
- [Needs and reorder drafts](04-modules/needs-and-reorder-drafts.md) — eligibility, sync, manual review, filtering, sharing, and purchase flow.
- [Authentication and accounts](04-modules/authentication-and-accounts.md) — login, token, roles, reset, invitation, profile, and known security gaps.
- [Database architecture notes](05-data-and-database/database-architecture.md) — known data families and migration boundaries; not a full schema.
- [Report, PDF, and email flow](08-technical-processes/reports-pdf-and-email.md) — current source paths and known failure/security concerns.
- [Security observations](09-security/security-observations.md) — implementation findings and review gaps; not a penetration test.
- [Deployment and operations](11-deployment-and-operations/deployment-and-operations.md) — production workflow, environment settings, and operational gaps.
- [Maintenance guide](12-maintenance/development-maintenance.md) — impact review and safe change habits.
- [Learning path](13-learning/learning-path.md) — beginner progression through actual app files.
- [Glossary](14-reference/glossary.md) — technical terms explained in project context.
- [Architecture history](15-project-history/architecture-history.md) — selected Git evidence, with uncertainty called out.
- [Contribution guide](../CONTRIBUTING.md) — review expectations and safe contributions.
- [Project documentation progress](PROJECT_DOCUMENTATION_PROGRESS.md) — phase-by-phase work log and next steps.
- [Changelog](../CHANGELOG.md) — new documentation changes and clearly labeled history reconstructed from Git.

## Architecture decisions

The [decision record directory](architecture/decisions/) preserves current architecture descriptions and flags when the original decision rationale could not be established from repository evidence.

## Documentation rules

1. Cite source files and distinguish implementation facts from inference.
2. Do not place real credentials, tokens, private customer data, or production database contents in documentation.
3. Do not treat migrations as a complete database schema or production backup.
4. Update the relevant module notes and the changelog when code changes alter documented behavior.
5. Mark unknown behavior as unknown and add it to the coverage matrix rather than guessing.\n