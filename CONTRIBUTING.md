# Contributing to Swiss Side

This guide is for people making changes to the application or its documentation.

## Local setup

Follow [the development guide](docs/development.md). Use a development database and private local environment variables. Do not copy production credentials or live data into a branch.

## Change expectations

- Follow the current architecture rather than replacing working subsystems for preference.
- Trace a change across frontend, API, database, reports/exports, and permissions before coding.
- Never add secrets, database dumps, customer data, generated test PDFs, or personal files to Git.
- Treat startup migrations as database writes; review them before testing.
- Keep unrelated cleanup in a separate change.
- Update relevant documentation and `CHANGELOG.md` when behavior changes.
- Mark unknown behavior and historical rationale as unknown until evidence is available.

## Pull request checklist

Use the repository PR template. Include the user-visible reason, affected modules/files, database/API/dependency/security impact, verification performed, known limitations, and documentation updates. Do not say tests pass unless they were executed.

## Reporting a security issue

Do not add credentials or exploit details to a public issue. Contact the system owner through the organization's private security process; no private security contact is currently documented in this repository.\n