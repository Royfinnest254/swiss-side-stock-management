# Repository map

This is an initial source-tree map, not a line-by-line audit. It lists the checked-in application areas and describes their currently observable role. Generated bundles and externally managed production state are called out separately.

## Top-level layout

```text
.
├── README.md                         project entry point
├── .github/workflows/deploy.yml      production build and FTP deployment
├── backend/
│   ├── app.js                        Express startup and route registration
│   ├── package.json                  server dependencies and commands
│   ├── src/
│   │   ├── db.js                     MySQL pool
│   │   ├── db-migrations.js          delayed startup schema alignment
│   │   ├── middleware/auth.js        JWT and role checks
│   │   ├── routes/                   HTTP API by domain
│   │   ├── services/                 email and PDF creation
│   │   └── utils/                    stock quantity and staff-name helpers
│   ├── scripts/                      migration, integrity, and backup helpers
│   ├── public/                       static production site and checked-in assets
│   └── tmp/restart.txt               Passenger restart marker
├── frontend/
│   ├── package.json                  browser dependencies and Vite commands
│   └── src/
│       ├── App.jsx                   routes, lazy pages, protected route checks
│       ├── pages/                    department and administration screens
│       ├── components/               shared UI
│       ├── hooks/                    reusable React behavior
│       └── lib/api.js                Axios API client and token handling
└── docs/                             project and feature documentation
```

## Runtime entry points and request path

1. `frontend/src/main.jsx` mounts React and `BrowserRouter` into the HTML root.
2. `frontend/src/App.jsx` declares routes, lazily loads screens, checks a stored session against `/api/auth/me`, and redirects invalid sessions to login.
3. `frontend/src/lib/api.js` sends requests to the relative `/api` base path and attaches the stored bearer token.
4. `backend/app.js` loads environment settings, checks required DB/JWT configuration, configures Express middleware, mounts route modules, serves `backend/public`, and starts the HTTP server.
5. `backend/src/db.js` creates a `mysql2/promise` connection pool from environment variables.
6. Route modules call the pool and return JSON or PDF responses. `backend/src/services/` contains reusable email and report-PDF code.

The backend schedules `runAutoMigrations()` five seconds after startup. This changes the configured database when columns/tables are missing; it is not merely a read-only health check. See [database migration notes](../architecture/decisions/ADR-002-startup-database-alignment.md).

## Frontend page inventory

| Page | User-facing responsibility | Main API family (initial mapping) |
| --- | --- | --- |
| `Dashboard.jsx` | Overview, operational metrics, inventory search | `/api/dashboard` |
| `Kitchen.jsx` | Kitchen inventory, stock changes, maintenance/history | `/api/kitchen` |
| `Spa.jsx` | Spa inventory and maintenance/history | `/api/spa` |
| `Shop.jsx` | Shop inventory and maintenance/history | `/api/shop` |
| `Gym.jsx` | Gym inventory and maintenance/history | `/api/gym` |
| `Supplies.jsx` | Supplies inventory and maintenance/history | `/api/supplies` |
| `Laundry.jsx` | Laundry inventory and stock activity | `/api/laundry` |
| `GeneralSupplies.jsx` | General supplies inventory and stock activity | `/api/general-supplies` |
| `Needs.jsx` | Operational requests and shopping/reorder lists | `/api/needs`, `/api/reports` |
| `Reports.jsx` | Reports, activity statements, operational metrics | `/api/reports`, `/api/usage-tracking` |
| `UsageTracking.jsx` | Configurable meter or period measurements | `/api/usage-tracking` |
| `Accommodation.jsx` | Properties, houses, rooms, room items and notes | `/api/accommodation`, `/api/rooms`, `/api/room-items`, `/api/room-templates` |
| `Settings.jsx` | Signed-in user's profile and credential settings | `/api/auth` |
| `Initialize.jsx`, `Login.jsx`, `ResetPassword.jsx` | First admin, sign-in, password recovery | `/api/auth` |
| `admin/UserManagement.jsx` | Staff directory, roles and invitations | `/api/users` |
| `admin/RecycleBin.jsx` | Restore or inspect soft-deleted records | `/api/recycle-bin` |
| `admin/AuditLogs.jsx` | Administrative audit history | `/api/users` |

The table is a navigation aid. Exact endpoints, authentication, input validation and data behavior must be documented from each route before treating this mapping as a complete API reference.

## Backend route inventory

`backend/app.js` mounts these routers. The mount path plus a route's local path form the full URL. For example, `/api/kitchen` + `/items` becomes `/api/kitchen/items`.

| Router file | Mount path | Main area |
| --- | --- | --- |
| `auth.js` | `/api/auth` | Initialization, login, account, password, profile photo and invitations |
| `users.js` | `/api/users` | User management, integrity diagnostics, logs and metrics |
| `kitchen.js` | `/api/kitchen` | Kitchen stock, movements, maintenance and history |
| `spa.js` | `/api/spa` | Spa stock, movements, maintenance and history |
| `shop.js` | `/api/shop` | Shop stock, movements, maintenance and history |
| `gym.js` | `/api/gym` | Gym stock, movements and maintenance |
| `supplies.js` | `/api/supplies` | Supplies stock and movements |
| `laundry.js` | `/api/laundry` | Laundry stock and movements |
| `generalSupplies.js` | `/api/general-supplies` | General supplies and shared transactions |
| `needs.js` | `/api/needs` | Operational requests |
| `reports.js` | `/api/reports` | Metrics, statements, email, reorder drafts and shopping lists |
| `dashboard.js` | `/api/dashboard` | Dashboard metrics and inventory-wide search |
| `usageTracking.js` | `/api/usage-tracking` | Tracker definitions, entries and usage reports |
| `accommodation.js` | `/api/accommodation` | Property and house records, house items and notes |
| `rooms.js` | `/api/rooms` | Room assignment and occupancy endpoints |
| `roomItems.js` | `/api/room-items` | Room-template item records |
| `roomTemplates.js` | `/api/room-templates` | Room templates |
| `items.js` | `/api/items` | Legacy/general item API; usage must be confirmed before changes |
| `gymItems.js` | `/api/gym-items` | Legacy/separate gym item API; usage must be confirmed before changes |
| `transactions.js` | `/api/transactions` | Shared transaction listing, export, withdrawal and restock |
| `recycleBin.js` | `/api/recycle-bin` | Administrative soft-delete recovery |

Authentication is applied at router level in most domain routers, with more specific role checks on selected endpoints. `auth.js` includes public recovery/invitation flows and protected account routes. A complete per-endpoint permission table remains outstanding.

## Shared frontend components and helpers

| Path | Role |
| --- | --- |
| `components/Layout.jsx`, `Sidebar.jsx`, `TopBar.jsx` | Application shell and navigation |
| `components/Modal.jsx`, `SlidePanel.jsx`, `ConfirmModal.jsx`, `DeleteConfirmModal.jsx` | Reusable interaction containers and confirmations |
| `components/InventoryQuantityFields.jsx`, `InventoryBehaviorFields.jsx`, `InformationalKgField.jsx` | Inventory entry and reorder/quantity UI |
| `components/FolderBreadcrumb.jsx`, `hooks/useFolderNavigation.js` | Nested inventory-folder location and navigation |
| `components/StockHistoryModal.jsx` | Stock transaction history display |
| `components/Badges.jsx`, `StaffMemberInput.jsx`, `ErrorBoundary.jsx` | Shared display, attribution and error fallback |
| `hooks/useApi.js`, `lib/api.js` | API access and request/response handling |

The current route `App.jsx` wraps most operational pages in `ErrorBoundary`; the boundary behavior and errors it catches should be documented alongside troubleshooting.

## Database and data artifacts

- `backend/src/db-migrations.js` is the startup migration/alignment mechanism currently wired into `app.js`.
- `backend/scripts/migrate_v18.js`, `migrate_v20.js`, `migrate_v21.js`, and `migrate_v34.js` are versioned migration utilities and need review for execution safety and historical context.
- `backend/scripts/migrate.js` is a CSV transaction-history import script, despite its generic filename. Its usage and source CSV assumptions need validation before anyone runs it.
- No complete initial schema dump is present in the tracked source inventory. Production structure must not be inferred solely from incremental migrations.
- `backend/scripts/database_integrity_test.js` is a manually executed DB integrity/data-quality script. It connects to whichever DB its environment points at; do not run it against production without an explicit safe procedure.

## Generated, external, and operational areas

- `backend/public/assets/` contains 47 tracked hashed JavaScript/CSS production assets at this revision. The GitHub deploy workflow deletes and recreates `backend/public` from `frontend/dist`, so these appear to be generated deployment output; preserve them until release/build ownership is confirmed.
- `backend/public/index.html`, icons, and favicons are also served statically. Verify whether they are overwritten by the frontend build before editing.
- `.github/workflows/deploy.yml` builds the frontend on `main`, copies build output into `backend/public`, creates a Passenger restart marker, and transfers the backend directory to cPanel by FTP.
- Namecheap/cPanel account settings, Passenger configuration, installed backend dependencies, production DB contents, SMTP state, and GitHub secret values are external to this repository and have not been inspected.
- `backend/tmp/restart.txt` is an operational restart marker, not source code.

## Repository files awaiting disposition

No file is being deleted in this documentation phase. The root `.env.example`, backend `.env.example`, `frontend/README.md`, `frontend/CLAUDE.md`, and `docs/superpowers/specs/2026-07-14-general-supplies-design.md` should each be reviewed for freshness and purpose. The backup helper in `backend/scripts/backup.sh` contains hard-coded fallback credentials and must be treated as a security incident until rotated and corrected; values are intentionally omitted from this knowledge base.\n