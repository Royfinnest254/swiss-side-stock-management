# Changelog

This file records documentation updates made going forward. Historical entries below are a **reconstruction from Git commit subjects and checked-in implementation**, not a complete release log or a substitute for the missing discussions behind those changes.

## Unreleased

### Added

- Started a source-grounded technical knowledge base with a documentation index, repository map, technology inventory, initial coverage matrix, architecture records, database notes, report/PDF/email process notes, and security observations.
- Added a progress tracker so later work can resume with known gaps and without claiming an incomplete audit is complete.
- Added a 178-path API route inventory and a detailed Dashboard module guide, including source-verified scope and navigation gaps.
- Added an authentication/account lifecycle guide covering login, JWT, roles, password reset, invitations, and profile uploads.
- Added deployment and maintenance guides, a beginner learning path and glossary, contribution/PR checklists, and a local-link check workflow.
- Added the Needs/reorder-draft module guide, including source-verified eligibility rules, refresh behavior, editing/exclusion, and sharing/receipt flow.
- Added a selected architecture timeline based on Git evidence; it labels commit-subject reconstruction as incomplete.

### Changed

- No application code, database schema, API behavior, dependencies, or deployment workflow changed in this documentation-only update.

### Security

- Recorded an existing hard-coded credential exposure in `backend/scripts/backup.sh` without reproducing its value. Rotation/remediation is outstanding and is not performed by this documentation change.

## Historical reconstruction (not exhaustive)

The dates and descriptions in this section come from Git history available in this checkout. Some commits show a sequence of hosting/framework changes; only the current source tree should be treated as the active implementation.

### 2026-04-18 — Initial production release

- **Added:** Initial application release (`536ca8d`).
- **Reason:** Not established by commit data alone.
- **Areas:** Project-wide.
- **Database/API/dependencies/security:** The commit subject alone does not establish a complete schema/API inventory or security state.

### 2026-04-20 to 2026-04-26 — Hosting and platform transitions

- **Changed:** Commit subjects record a move from Vercel/Supabase to Railway/Convex, then Render; later commits mention Convex build/configuration and deployment hardening.
- **Reason:** Individual commit titles mention compatibility and deployment issues, but the complete rationale is not established.
- **Areas:** Hosting/build/configuration and app data integration.
- **Database/API/dependencies/security:** Historical system used different components from the current Express/MySQL source; detailed transition points require commit diff review.

### 2026-06 to 2026-07 — Operational modules and quantity workflows

- **Added/changed:** Accommodation features and General Supplies integration; custom stock transaction dates; decimal quantity support; changes to reports and shopping-list behavior.
- **Reason:** Commit subjects describe feature requests and bug fixes; full customer rationale is not preserved here.
- **Areas:** Frontend modules, Express routes, SQL/migrations, reports.
- **Database/API/dependencies/security:** Several DB columns and transaction flows changed; no single complete baseline schema is present.

### 2026-09 — Account recovery, reporting, and responsive inventory

- **Added/changed/fixed:** Account recovery and report-PDF work, mobile price display, inventory cost fields, and audit/security adjustments appear in commit history.
- **Reason:** Reconstructed from commit subjects; not exhaustive.
- **Areas:** Authentication, email, reports, inventory pages.
- **Database/API/dependencies/security:** Changes span profile and transaction/report data; exact contracts need endpoint-level documentation.

### 2026-10 — Folder navigation and precise stock quantities

- **Added/changed:** Responsive inventory folder navigation, explicit add-item-in-folder action, precise editable quantities, stock action history and staff attribution.
- **Reason:** Commit messages identify navigation and quantity/history improvements; original decision discussions are not established.
- **Areas:** Inventory UIs, routes, quantity utilities, database alignment.
- **Database/API/dependencies/security:** Quantity columns and transaction attribution were affected; migration details are being catalogued.

### 2026-11 — Dashboard search, reorder drafts, and report sharing

- **Added/changed/removed:** Dashboard inventory search and collation fixes, item reorder behavior and reorder drafts, WhatsApp/PDF sharing, and removal of Excel report export.
- **Reason:** Commit subjects indicate feature changes and fixes; further intent needs PR discussion review.
- **Areas:** Dashboard, Needs, Reports, inventory settings, shopping-list endpoints.
- **Database/API/dependencies/security:** Reorder/list fields and report behavior changed; verify against exact migration history and API contracts.

### 2026-12 — Usage tracking and department navigation

- **Added/changed:** Usage tracking and deletion/filter behavior, account settings/user management work, Kitchen folder navigation, reorder draft refinements, kg reference values, and report collation fixes appear on `main` through PR #25 in the inspected checkout.
- **Reason:** Commit subjects and merged PR titles only; original client discussions are not fully available in the source tree.
- **Areas:** Usage Tracking, Settings, Kitchen, Needs, Reports.
- **Database/API/dependencies/security:** Usage tables and list/report fields are involved; detailed relationships and API changes remain under audit.\n