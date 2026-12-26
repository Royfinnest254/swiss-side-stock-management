# Safe maintenance and change impact

## Before changing a feature

Write down:

1. The user workflow and business rule being changed.
2. Frontend page/component and any shared hook/component it uses.
3. API route(s), middleware, validation, SQL tables and transaction behavior.
4. Dashboard/report/PDF/email/export consumers of the same data.
5. Database migration or environment-variable impact.
6. Permissions, deletion/restore paths, and error messages.
7. Documentation and changelog sections that must change.
8. Regression checks to run in a safe environment.

For example, adding a new inventory department requires checking not only its new page and route but also dashboard inventory search, total counts, low-stock reports, recent movement statements, shopping-list/reorder unions, maintenance reports, and exports. The code currently repeats some cross-department SQL, so new tables are not automatically included everywhere.

## Common safe workflow

1. Start from an up-to-date base branch and use a task branch.
2. Read the relevant frontend notes in `frontend/AGENTS.md` before changing frontend code.
3. Trace the existing implementation and its caller/callee before refactoring.
4. Keep a review focused; separate app behavior, database, and broad cleanup changes.
5. Prefer parameterized SQL values. Dynamic identifiers must come from a fixed allowlist.
6. Use a development DB. Startup automatically schedules schema changes.
7. Run appropriate lint/build/manual checks and record exactly which were run.
8. Update source references in documentation and the changelog in the same change.
9. Ask for review before merging/deploying.

## Database precautions

- No complete initial schema is checked in.
- Startup runs `runAutoMigrations()` against the configured database after a short delay.
- Review every `ALTER`, `CREATE`, `UPDATE`, `TRUNCATE`, and foreign-key operation before running a script.
- Do not treat `npm run migrate` as schema migration: it runs a CSV transaction import script.
- The backup script no longer contains a credential fallback. Before using it, rotate the historically exposed database credential and update both the app's `DB_PASSWORD` and the cPanel `$HOME/.my.cnf` file.
- Never include production row data or secrets in a bug report or documentation file.

## Documentation maintenance

When behavior changes, review:

- root README and the documentation index;
- module guide(s) and API route contract;
- database relationship/migration notes;
- security observations and architecture decision records when relevant;
- deployment/configuration docs;
- changelog and coverage matrix.

Change the progress matrix to say `Verified` only after checking the updated explanation against implementation and completing the stated verification. Record unknown reasons as unknown; do not convert a likely rationale into a historical fact.\n
