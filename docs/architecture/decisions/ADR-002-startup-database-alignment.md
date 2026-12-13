# ADR-002: Startup database alignment

- **Status:** Current behavior documented; original decision rationale not established.
- **Decision date:** Unknown. Reconstructed from the current source tree, not a historical meeting record.
- **Evidence:** `backend/app.js`, `backend/src/db-migrations.js`, `backend/src/db.js`, `backend/scripts/migrate_v18.js`, `migrate_v20.js`, `migrate_v21.js`, `migrate_v34.js`.

## Decision

The server schedules `runAutoMigrations()` shortly after startup. The migration module checks for tables and columns, creates selected feature tables, changes selected column types/defaults, and backfills some existing records.

## Context

The code has to run against an existing MySQL database whose structure has evolved as features were added. No complete initial schema dump is checked into this repository.

## Reasoning and alternatives

The mechanism and purpose are inferred from the implementation and its comments. The original reason for applying schema changes automatically at application startup, instead of a separately approved deployment migration, is not established. No original alternative is claimed.

## Consequences

- Starting the backend may mutate its configured database after a short delay.
- Missing tables are not all created; the module aligns selected existing tables and creates some feature-specific tables.
- Many helper failures are logged and swallowed, so startup can continue after some schema operations fail.
- There is no comprehensive built-in down-migration/rollback process visible in this module.
- A development run must point to an isolated development database, not production.

## Dependencies and modification risks

Every backend route assumes some database columns and tables exist. Changing a migration or its startup timing can cause an API to fail or cause an unexpected production schema change. Back up the database and review the exact SQL before altering this behavior.

## Outstanding evidence

Obtain a sanitized schema-only snapshot and reconstruct the migration history before claiming this is the complete database design. Confirm how production backups and rollbacks are actually performed.\n