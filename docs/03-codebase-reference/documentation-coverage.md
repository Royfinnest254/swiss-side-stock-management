# Initial documentation coverage

This matrix is the starting point for the audit, not a sign-off. “Inspected” means source was read at a high level; “Documented” means a focused explanation exists; “Verified” means claims and references were checked against implementation. The coverage status should be revised as module work progresses.

| Area | Discovered | Explained | Source references | Verified | Outstanding gaps |
| --- | --- | --- | --- | --- | --- |
| Repository structure | Yes | Initial map | Yes | Partial | Not every source file has been assessed for dependencies or change risk. |
| Languages and libraries | Yes | Initial stack page | Yes | Partial | Confirm runtime versions on hosting and review all declared dependency usage. |
| Frontend entry and routing | Yes | Existing architecture + repo map | Yes | Partial | Protected-route edge cases, state lifecycle and per-page flows. |
| Dashboard module | Yes | [`04-modules/dashboard.md`](../04-modules/dashboard.md) | Yes | Partial | Manual behavior checks not run; dashboard metrics/search coverage gaps require product decision. |
| Frontend department modules | Yes | Existing feature summary only | Yes | No | Detailed rules, API calls, forms, permissions, error paths, and cross-module dependencies. |
| Backend route paths | Yes | [`02-architecture/api-route-inventory.md`](../02-architecture/api-route-inventory.md) | Yes | Partial | Mechanically collected; request/response/error/side-effect contracts outstanding. |
| Backend route groups | Yes | Initial route map | Yes | Partial | Full endpoint contracts, validation, transactions, response shapes and permissions. |
| Authentication and roles | Yes | [`04-modules/authentication-and-accounts.md`](../04-modules/authentication-and-accounts.md) | Yes | Partial | Manual flow checks not run; multi-process cache and token revocation behavior needs owner/security review. |
| Database tables and relationships | Partial | [`05-data-and-database/database-architecture.md`](../05-data-and-database/database-architecture.md) | Yes | Partial | Complete safe schema snapshot, indexes/constraints, ownership/retention, and migration history. |
| Startup migrations | Yes | Initial note | Yes | Partial | Per-migration impact, failure behavior, runbook and rollback limitations. |
| Shopping/reorder drafts | Yes | [`04-modules/needs-and-reorder-drafts.md`](../04-modules/needs-and-reorder-drafts.md) | Yes | Partial | Concurrency/live-database behavior and purchase-side effects need safe verification; API contract inventory is not exhaustive. |
| Reports and operational metrics | Yes | Existing feature document | Yes | Partial | Per-report SQL scope, filters, date boundaries, module coverage, and synchronization failures. |
| PDF generation | Yes | [`08-technical-processes/reports-pdf-and-email.md`](../08-technical-processes/reports-pdf-and-email.md) | Yes | Partial | Per-route layout, response headers and safe failure tests remain. |
| Email | Yes | [`08-technical-processes/reports-pdf-and-email.md`](../08-technical-processes/reports-pdf-and-email.md) | Yes | Partial | Provider acceptance vs delivery, full trigger/recipient map and safe provider tests remain. |
| File uploads | Yes | [`04-modules/authentication-and-accounts.md`](../04-modules/authentication-and-accounts.md) | Yes | Partial | Content-signature validation, hosting access rules and failure behavior need deeper review. |
| Usage tracking | Yes | Existing feature doc | Yes | Partial | Entry edge cases, deletion behavior, report calculation and permission map. |
| Accommodation | Yes | Existing feature overview | Yes | Partial | Property/house/room lifecycle, joins, assignment/checkout and role rules. |
| Deployment | Yes | [`11-deployment-and-operations/deployment-and-operations.md`](../11-deployment-and-operations/deployment-and-operations.md) | Yes | Partial | Hosting config, FTP target behavior, backend dependency installation, rollback and actual Passenger state. |
| Tests and data-quality scripts | Yes | Initial stack page | Yes | Partial | Safe fixtures, DB target isolation, expected outcomes and coverage gaps. |
| Security | Partial | [`09-security/security-observations.md`](../09-security/security-observations.md) | Some | Partial | Threat review, credential rotation verification, auth coverage, SMTP/TLS and incident remediation. |
| Logs/monitoring/operations | Partial | [`11-deployment-and-operations/deployment-and-operations.md`](../11-deployment-and-operations/deployment-and-operations.md) | Some | Partial | Production log access, monitoring, alerts, backup restoration and incident steps. |
| Project history and rationale | Yes | ADRs and root changelog | Git | Partial | Reconstruct major architecture eras; original rationale is often absent from commit messages. |
| Cleanup candidates | Partial | Not yet | Some | No | Verify old docs, legacy route families, generated bundles, dependencies, and migration scripts before recommending changes. |
| Beginner learning resources | Yes | [`13-learning/learning-path.md`](../13-learning/learning-path.md) and [`14-reference/glossary.md`](../14-reference/glossary.md) | Yes | Partial | Exercises are not yet trialled by a new developer. |
| Documentation maintenance automation | Yes | PR template and local link checker | Yes | Partial | Markdown anchor/style checking is not implemented; workflow has not yet run on GitHub. |

## Evidence and boundaries

- Repository paths are based on the tracked working tree at the time this file was created.
- Route names and mount paths come from `backend/app.js` and route module declarations.
- Package versions come from the two checked-in package manifests; lockfile exact installations and hosting state are different evidence.
- The table catalog is deliberately incomplete because there is no complete checked-in schema and the production database has not been queried.
- Production hosting, SMTP provider state, secret values, customer records, and remote database contents are not accessible from this repository review.
- The checked-in backup helper contains a credential exposure finding. Its values are not included in documentation; remediation and verification remain outstanding.\n