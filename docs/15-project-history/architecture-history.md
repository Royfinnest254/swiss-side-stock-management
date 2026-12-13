# Architecture history reconstructed from Git

This is a selected history, not a complete changelog. Dates and descriptions below come from commit metadata and subjects in the available Git history. A subject line does not prove the entire implementation or the original discussion behind a change.

## System shape and hosting

| Date | Evidence | What the commit subject says | Confidence and limits |
| --- | --- | --- | --- |
| 2026-04-18 | `536ca8d` — “Initial production release for Swiss Side stock management” | Initial production release. | Verified subject; exact initial architecture not described here. |
| 2026-04-20 | `0790762` — “migrate from Vercel/Supabase to Railway/Convex and clean up project” | Records a deployment/data-platform change. | Subject-level evidence only; inspect the full diff to understand code and migration completeness. |
| 2026-04-20 | `33acd4b` — “migrate from Railway to Render hosting” | Records another hosting change. | Subject-level evidence only. |
| 2026-04-22 to 2026-04-26 | `7860667`, `2a68b6c`, `edc8153` | Subjects mention authentication changes, Convex project linkage, and Render/Convex build configuration. | The repository has since changed; these commits do not establish the active production platform. |
| Current checked-out base | `origin/main` at `a26da90` | The checked-in source is Express/CommonJS, a React/Vite frontend, MySQL access through `mysql2`, and a cPanel FTP deployment workflow. | Verified from current source files, not external hosting state. |

## Feature and data-model eras

| Date | Evidence | Subject-level change | Areas named or evident |
| --- | --- | --- | --- |
| 2026-07-14 | `c4c7f36`, `e7f9d49` | General Supplies integration and an accompanying design specification. | General Supplies page/API, transaction dates and decimal quantities. The design spec is not an authoritative current schema. |
| 2026-10-24 to 2026-10-26 | `4f68e2c`, `620ed3e`, `38410de`, `7231075` | Folder navigation, explicit in-folder item creation, precise quantities, and stock-action history. | Inventory UI, quantity handling, transaction attribution. |
| 2026-11-18 to 2026-11-28 | `6d11ccb`, `1c14a65`, `778ee31`, `501a54c` | Dashboard inventory search, collation fixes, reorder behavior/drafts, and reorder union collation normalization. | Dashboard, reports, item settings, shopping/reorder data. |
| 2026-11-29 | `efa2e1b`, `cd67935` | Reorder sharing/report exports added, followed by Excel report export removal. | Needs and Reports; the current user-facing export set must be checked in code. |
| 2026-12-01 | `55de7ee`, `67377ba`, `1ab8811`, `2482666` | Usage Tracking filters, settings/user management, profile-photo removal, and tracker deletion. | Usage tables/API, Settings/admin UI, account profile endpoints. |
| 2026-12-08 to 2026-12-13 | `2d6ea29`, `cc8f1ee`, `a910b6b`, `98fa707` | Kitchen navigation, reorder-draft changes/kg reference, and report collation fixes. | Kitchen, Needs/Reports, inventory schema alignment. |

## What the history cannot establish

- Why a framework, host, database design, or library was selected.
- Whether every platform migration completed successfully in production.
- Whether historical code/data was fully migrated, removed, or retained externally.
- Client conversations or product acceptance unless they exist in commit/PR history.
- Current Namecheap/cPanel/Passenger configuration, production DB structure, or deployment target.

Architecture records under [`docs/architecture/decisions/`](../architecture/decisions/) describe current verified implementation and explicitly mark missing historical reasoning. Add a new ADR when a significant architecture choice changes; do not edit an old ADR into a different decision.\n